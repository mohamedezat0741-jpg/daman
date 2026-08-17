"""GMC Global Collector V4 — discovery-first orchestrator (Samsung current catalog + Master reconciliation).

Lane 1: DISCOVER the current official Samsung catalog from series listings, group SKUs into canonical devices, then
collect ONE exact primary packshot per canonical model (EXACT_SKU, verified bytes/hash, download-once, provenance).
Lane 2 (audit): Master rows not discovered are classified as historical evidence (identity-only unless an exact
official image binds). Then reconcile discovery vs the 698-row Master seed. NO Dev DB, NO import, research candidates
only. Outputs are gitignored.

  python run_v4.py --series a,s --region eg --input <xlsx> --out <dir> [--max-collect N] [--headless]
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collector_core import DeviceInput, CollectContext, CollectionStatus, CurrentCatalogStatus
from catalog_discovery import parse_samsung_listing, group_canonical
from master_reconcile import reconcile_master
from collection_engine import collect_device
from persistent_index import load_persistent_image_index
from reconciliation import append_attempt, reconcile_all, current_records
from image_store import save_accepted_image
from download import make_downloader
from global_collector import BrowserSession, http_get, read_catalog
from brands.samsung import ADAPTER as SAMSUNG

FIXED_ISO = "2026-07-23T00:00:00.000Z"
SERIES_SLUG = {"a": "galaxy-a", "s": "galaxy-s", "z": "galaxy-z", "m": "galaxy-m", "f": "galaxy-f"}


def discover_samsung(bs: BrowserSession, region: str, series_keys: list[str]) -> tuple:
    """Returns (canonical_devices, source_status list). Per-series source status is recorded so empty/blocked series
    are NOT counted in the success denominator."""
    from collector_core import sha256_hex, CurrentCatalogStatus
    entries = []
    source_status = []
    for key in series_keys:
        slug = SERIES_SLUG.get(key)
        if not slug:
            continue
        url = f"https://www.samsung.com/{region}/smartphones/{slug}/"
        br = bs.browse(url)
        found = parse_samsung_listing(br.html, region=region, listing_url=url, series_slug=slug) if br.ok else []
        status = (CurrentCatalogStatus.CURRENT_SOURCE_BLOCKED.value if br.blocked else
                  (CurrentCatalogStatus.CURRENT_SOURCE_EMPTY.value if not found else "OK"))
        canon_here = group_canonical(found)
        source_status.append({"series": slug, "listing_url": url, "response_ok": br.ok, "blocked": br.blocked,
                              "content_hash": sha256_hex(br.html or ""), "sku_count": len(found),
                              "canonical_count": len(canon_here), "status": status})
        entries.extend(found)
        print(f"[discover] {slug}: {status} skus={len(found)} canonical={len(canon_here)}")
    return group_canonical(entries), source_status


def main(args) -> int:
    out = args.out
    os.makedirs(out, exist_ok=True)
    for sub in ("samsung-current", "samsung-historical-audit", "apple-resolver", "official_images/samsung"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    idx = load_persistent_image_index(out)
    seen_sha, seen_phash = dict(idx["sha"]), dict(idx["phash"])
    series_keys = [s.strip().lower() for s in args.series.split(",") if s.strip()]

    with BrowserSession(headless=args.headless) as bs:
        download = make_downloader(browser_request=bs.browser_request)
        ctx = CollectContext(http_get=http_get, browse=bs.browse, download=download)

        # ── Lane 1: discovery (all requested series) ──
        canon, source_status = discover_samsung(bs, args.region, series_keys)
        with open(os.path.join(out, "source_status.json"), "w", encoding="utf-8") as f:
            json.dump(source_status, f, ensure_ascii=False, indent=2)
        with open(os.path.join(out, "listing_discovery.jsonl"), "w", encoding="utf-8") as f:
            for s in source_status:
                f.write(json.dumps(s, ensure_ascii=False) + "\n")
        print(f"[discover] canonical current devices: {len(canon)}")
        with open(os.path.join(out, "canonical_devices.jsonl"), "w", encoding="utf-8") as f:
            for c in canon:
                f.write(json.dumps(c.to_json(), ensure_ascii=False) + "\n")
        with open(os.path.join(out, "sku_variants.jsonl"), "w", encoding="utf-8") as f:
            for c in canon:
                for v in c.variants:
                    f.write(json.dumps({"canonical": c.canonical_name, "model_code_stem": c.model_code_stem, **v}, ensure_ascii=False) + "\n")
        with open(os.path.join(out, "catalog_discovery.jsonl"), "w", encoding="utf-8") as f:
            for c in canon:
                f.write(json.dumps({"canonical_name": c.canonical_name, "series": c.series, "status": c.status, "primary_sku": c.primary_sku, "primary_pdp_url": c.primary_pdp_url, "sku_count": len(c.variants)}, ensure_ascii=False) + "\n")

        # ── Lane 1: collect one exact primary packshot per canonical model ──
        to_collect = [c for c in canon if c.status in (CurrentCatalogStatus.CURRENT_OFFICIAL_MODEL.value, CurrentCatalogStatus.CURRENT_OFFICIAL_VARIANT.value)]
        if args.max_collect:
            to_collect = to_collect[: args.max_collect]
        for c in to_collect:
            # unique deterministic id: dedicated PDPs have an empty SKU, so keying by SKU alone collapses them all to
            # "disc:" and their records overwrite each other. Key by canonical_key_v2 (series+region+identity+PDP path).
            from catalog_discovery import canonical_key_v2
            import hashlib as _hl
            _key = canonical_key_v2(c.canonical_name, c.series, c.region, c.model_code_stem, c.primary_pdp_url)
            _rid = "disc:" + (c.primary_sku or _hl.sha256(json.dumps(_key, ensure_ascii=False).encode("utf-8")).hexdigest()[:16])
            dev = DeviceInput(catalog_row_id=_rid, brand="Samsung", series=c.series, commercial_model=c.canonical_name,
                              normalized_model=c.canonical_name.lower(), official_source_url=c.primary_pdp_url, priority="P1", model_family_code=c.model_code_stem)
            img_dir = os.path.join(out, "official_images", "samsung")
            saver = (lambda rid, ev, data, _d=img_dir: save_accepted_image(_d, rid, ev, data))
            try:
                rec = collect_device(SAMSUNG, dev, ctx, seen_sha, seen_phash, image_dir=img_dir, image_saver=saver)
            except Exception as e:
                append_attempt(out, {"catalog_row_id": dev.catalog_row_id, "brand": "Samsung", "commercial_model": c.canonical_name, "collection_status": "blocked", "reasons": [str(e)], "images": [], "fields": []}, FIXED_ISO)
                continue
            append_attempt(out, rec.to_json(), FIXED_ISO)
            print(f"  {rec.collection_status.value:16} {c.canonical_name} (imgs={len(rec.accepted_images())})")

    recon_run = reconcile_all(out)
    recs = current_records(out)

    # Phase 4: identity evidence + asset provenance chain from the reconciled records (accepted images only)
    with open(os.path.join(out, "identity_evidence.jsonl"), "w", encoding="utf-8") as fi, open(os.path.join(out, "asset_provenance.jsonl"), "w", encoding="utf-8") as fa:
        for r in recs:
            idr = r.get("identity") or {}
            if idr:
                fi.write(json.dumps({"requested_commercial_model": idr.get("requested_commercial_model", r.get("commercial_model")), "identity_status": r.get("identity_status"), "resolved_sku": idr.get("resolved_sku"), "resolved_model_code": idr.get("resolved_model_code"), "resolved_product_url": idr.get("resolved_product_url"), "identity_evidence_hash": idr.get("identity_evidence_hash")}, ensure_ascii=False) + "\n")
            for im in r.get("images", []):
                if im.get("image_status") not in ("EXACT_OFFICIAL_PACKSHOT", "OFFICIAL_PRODUCT_GALLERY"):
                    continue
                fa.write(json.dumps({"catalogRowId": r.get("catalog_row_id"), "brand": r.get("brand"), "requestedModel": r.get("commercial_model"),
                                     "resolvedOfficialName": idr.get("resolved_official_name", ""), "resolvedPdpUrl": im.get("resolved_pdp_url") or idr.get("resolved_product_url", ""),
                                     "resolvedModelCode": idr.get("resolved_model_code", ""), "resolvedSku": idr.get("resolved_sku", ""), "identityEvidenceHash": idr.get("identity_evidence_hash", ""),
                                     "assetUrl": im.get("source_url"), "assetDiscoveryMethod": im.get("asset_discovery_method"), "assetManifestRef": im.get("asset_manifest_ref"),
                                     "assetResponseContentType": im.get("content_type"), "imageSha256": im.get("image_sha256"), "perceptualHash": im.get("perceptual_hash"),
                                     "dimensions": f"{im.get('width')}x{im.get('height')}", "originalPath": im.get("local_path"), "excelDerivativePath": im.get("excel_path"),
                                     "exactBindingType": im.get("match_strength"), "duplicateState": im.get("duplicate_cluster") or "unique", "collectedAtIso": FIXED_ISO}, ensure_ascii=False) + "\n")

    # ── primary vs additional gallery split (<=1 primary per canonical) ──
    from primary_selection import select_primary, assert_single_primary
    primary_counts = []
    with open(os.path.join(out, "primary_images.jsonl"), "w", encoding="utf-8") as fp, open(os.path.join(out, "additional_gallery_images.jsonl"), "w", encoding="utf-8") as fg:
        for r in recs:
            sel = select_primary(r.get("images", []))
            primary_counts.append(sel["primary_count"])
            if sel["primary"]:
                p = sel["primary"]
                fp.write(json.dumps({"commercial_model": r.get("commercial_model"), "sku": (r.get("identity") or {}).get("resolved_sku"), "source_url": p.get("source_url"), "image_sha256": p.get("image_sha256"), "dimensions": f"{p.get('width')}x{p.get('height')}", "match_strength": p.get("match_strength"), "original_path": p.get("local_path")}, ensure_ascii=False) + "\n")
            for g in sel["additional"]:
                fg.write(json.dumps({"commercial_model": r.get("commercial_model"), "source_url": g.get("source_url"), "image_sha256": g.get("image_sha256")}, ensure_ascii=False) + "\n")
    assert assert_single_primary(primary_counts), "governance violation: a canonical device has more than one primary image"

    # ── Master reconciliation (Lane 1 + Lane 2 audit) ──
    seed_rows = []
    if args.input and os.path.exists(args.input):
        for d in read_catalog(args.input):
            if d.brand.strip().lower() == "samsung":
                seed_rows.append({"catalog_row_id": d.catalog_row_id, "commercial_model": d.commercial_model, "brand": d.brand})
    canon_dicts = [c.to_json() for c in canon]
    recon = reconcile_master(seed_rows, [{"canonical_name": c["canonical_name"], "model_code_stem": c["model_code_stem"]} for c in canon_dicts])
    import csv as _csv
    with open(os.path.join(out, "master_reconciliation.csv"), "w", newline="", encoding="utf-8") as f:
        w = _csv.writer(f); w.writerow(["catalog_row_id", "seed_model", "match_type", "matched_canonical", "matched_model_code", "recommendation"])
        for r in recon:
            w.writerow([r.catalog_row_id, r.seed_model, r.match_type, r.matched_canonical, r.matched_model_code, r.recommendation])

    # Lane 2: rows not current-matched are HISTORICAL_EVIDENCE_NOT_YET_CHECKED (semantics fix — name in Master is NOT
    # a historical identity; deep official historical lookup per device is a separate, not-yet-run pass).
    matched_current = {r.catalog_row_id for r in recon if r.match_type == "CURRENT_EXACT_MATCH"}
    pending = [{"catalog_row_id": r["catalog_row_id"], "commercial_model": r["commercial_model"], "historical_status": "HISTORICAL_EVIDENCE_NOT_YET_CHECKED", "official_evidence_url": "", "official_evidence_type": "", "evidence_hash": "", "image_complete": False}
               for r in seed_rows if r["catalog_row_id"] not in matched_current]
    with open(os.path.join(out, "historical_pending.jsonl"), "w", encoding="utf-8") as f:
        for h in pending:
            f.write(json.dumps(h, ensure_ascii=False) + "\n")

    # ── gate: >=90% of DISCOVERED current canonical (from OK sources only) have one exact primary packshot ──
    ready = sum(1 for c in primary_counts if c == 1)
    discovered = len(to_collect)
    rate = (ready / discovered) if discovered else 0.0
    gate = rate >= 0.90 and discovered > 0
    id_confirmed = sum(1 for r in recs if r.get("identity_status") in ("OFFICIAL_MODEL_AND_SKU_CONFIRMED", "OFFICIAL_MODEL_CONFIRMED"))
    ok_series = [s for s in source_status if s["status"] == "OK"]
    report = {
        "region": args.region, "series": series_keys, "source_status": source_status,
        "discovered_current_canonical": len(canon), "collected_attempted": discovered,
        "current_with_primary_packshot": ready, "exact_identity_confirmed": id_confirmed, "missing_primary_packshot": discovered - ready,
        "packshot_rate": round(rate, 3), "gate_pass_90pct": gate, "single_primary_ok": assert_single_primary(primary_counts),
        "sku_variants": sum(len(c.variants) for c in canon),
        "master_seed_samsung_rows": len(seed_rows), "reconciled_current_exact": len(matched_current),
        "historical_evidence_not_yet_checked": len(pending),
        "series_ok_count": len(ok_series),
        "human_approvals": 0, "actual_imports": 0, "governance": "research candidates only; no Dev DB writes",
    }
    with open(os.path.join(out, "collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    try:
        from v4_excel import build as build_excel
        build_excel(out)
    except Exception as e:
        sys.stderr.write(f"[excel] V4 export skipped: {e}\n")
    print("\n=== V4 SAMSUNG CURRENT-CATALOG REPORT ===")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print("GATE:", "PASS" if gate else "FAIL", f"({ready}/{discovered} = {rate:.0%})")
    return 0


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--series", default="a")
    p.add_argument("--region", default="eg")
    p.add_argument("--input", default="data/mobile-catalog-research/inputs/DAMAN_Master_Mobile_Catalog_Professional_V2.xlsx")
    p.add_argument("--out", default="data/mobile-catalog-research/global-collector-v4")
    p.add_argument("--max-collect", dest="max_collect", type=int, default=0)
    p.add_argument("--headed", dest="headless", action="store_false")
    p.add_argument("--headless", dest="headless", action="store_true")
    p.set_defaults(headless=True)
    raise SystemExit(main(p.parse_args()))
