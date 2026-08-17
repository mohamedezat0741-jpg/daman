"""GMC Global Collector V5 — Apple discovery-first orchestrator (LIVE, official Apple only).

Flow: discover the current iPhone lineup from apple.com/iphone/ (+ Compare page for discovery only) -> confirm each
model's identity from its model-specific canonical page -> attempt EXACT media binding (part number / product config /
media manifest / canonical-model asset served by the model page) -> build the integrity aggregate + master
reconciliation + all V5 outputs. Compare assets and family/shared assets are never accepted. No cart, no purchase,
no CAPTCHA bypass, no stealth, no proxy, no automated login. USER_SUPERVISED_APPLE_STORE = headed browser the human
drives; the collector only reads official assets afterwards.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "brands"))

from collector_core import sha256_hex, CurrentCatalogStatus, IdentityMatchStrength
from global_collector import BrowserSession, read_catalog
from apple_catalog import (parse_apple_lineup, group_apple_canonical, extract_part_numbers, extract_finishes,
                           extract_storages, apple_generation, apple_variant)
from apple_media import apple_image_binding
from aggregate_apple import build_apple_aggregate
from apple_master_reconcile import reconcile_apple, write_apple_reconciliation
from brands.apple import ADAPTER as APPLE

OVERVIEW = "https://www.apple.com/{region}/iphone/"
COMPARE = "https://www.apple.com/{region}/iphone/compare/"
_IMG_EXT = (".jpg", ".jpeg", ".png", ".webp")


def _region_path(region: str) -> str:
    return "" if region in ("us", "", None) else region + "/"


def discover(bs: BrowserSession, region: str) -> tuple:
    """Return (canonical_models, source_status). Compare page is discovery-only."""
    rp = _region_path(region)
    source_status = []
    models = []
    for label, tmpl, method in (("iphone-overview", OVERVIEW, "apple_overview"), ("iphone-compare", COMPARE, "apple_compare")):
        url = tmpl.format(region=rp).replace("//iphone", "/iphone")
        br = bs.browse(url)
        found = parse_apple_lineup(br.html, region=region, source_url=url, discovery_method=method) if br.ok else []
        status = (CurrentCatalogStatus.APPLE_SOURCE_BLOCKED.value if br.blocked else
                  (CurrentCatalogStatus.APPLE_SOURCE_EMPTY.value if not found else "OK"))
        source_status.append({"source": label, "url": url, "response_ok": br.ok, "blocked": br.blocked,
                              "content_hash": sha256_hex(br.html or ""), "discovered": len(found), "status": status})
        models.extend(found)
    canonical = group_apple_canonical(models, region)
    return canonical, source_status


def confirm_and_collect(bs: BrowserSession, canonical: list[dict], region: str, max_proof: int) -> tuple:
    """Confirm identity from each model-specific page and attempt EXACT media binding. Returns
    (updated_canonical, primary_images, asset_provenance, identity_evidence, part_number_variants, errors)."""
    primary_images, provenance, identity_evidence, part_variants, errors = [], [], [], [], []
    seen_sha = {}
    for c in canonical[:max_proof]:
        name = c["canonical_name"]; gen = c.get("generation", ""); variant = c.get("variant", "")
        url = c.get("canonical_url", "")
        try:
            br = bs.browse(url)
        except Exception as e:
            errors.append({"commercial_model": name, "stage": "browse", "error": str(e)[:160]})
            continue
        if not br.ok:
            c["status"] = (CurrentCatalogStatus.APPLE_SOURCE_BLOCKED.value if br.blocked else CurrentCatalogStatus.APPLE_SOURCE_EMPTY.value)
            errors.append({"commercial_model": name, "stage": "browse", "error": "blocked" if br.blocked else "empty"})
            continue
        # identity confirmation from the model-specific page (canonical/og:url must exact-bind)
        from collector_core import DeviceInput
        dev = DeviceInput(catalog_row_id="disc", brand="Apple", series="iphone", commercial_model=name,
                          normalized_model=name.lower(), official_source_url=url, priority="P1")
        info = APPLE.extract_identity(br.html, url, dev)
        model_specific = bool(info.get("official_name"))
        parts = extract_part_numbers(br.html)
        finishes = extract_finishes(br.html)
        storages = extract_storages(br.html)
        c["part_number"] = parts[0] if parts else ""
        c["finishes"] = finishes
        c["storages"] = storages
        c["status"] = (CurrentCatalogStatus.CURRENT_APPLE_MODEL_CONFIRMED.value if model_specific
                       else CurrentCatalogStatus.APPLE_IDENTITY_AMBIGUOUS.value)
        identity_evidence.append({"commercial_model": name, "identity_status": c["status"],
                                  "resolved_pdp_url": info.get("product_url", url), "part_number": c["part_number"],
                                  "evidence_text": info.get("evidence_text", ""),
                                  "identity_evidence_hash": sha256_hex(info.get("evidence_text", "") or url)})
        for p in parts:
            part_variants.append({"commercial_model": name, "part_number": p, "region": region, "pdp_url": url})
        if not model_specific:
            continue
        # EXACT media binding: only assets served by THIS model page with exact provenance
        best = None
        for asset in dict.fromkeys(br.image_urls):
            if not (asset or "").lower().endswith(_IMG_EXT):
                continue
            strength, ev = apple_image_binding(asset, name, gen, variant, part_number=c["part_number"],
                                               page_model_specific=True, served_by_model_page=True)
            if strength == IdentityMatchStrength.NO_MATCH:
                continue
            data, ctype = bs.browser_request(asset)
            if not data or not (ctype or "").startswith("image/"):
                continue
            sha = sha256_hex(data)
            try:
                from PIL import Image
                import io
                im = Image.open(io.BytesIO(data)); w, h = im.size
            except Exception:
                continue
            if w < 200 or h < 200:
                continue
            if sha in seen_sha and seen_sha[sha] != name:
                provenance.append({"commercial_model": name, "image_sha256": sha, "assetUrl": asset,
                                   "match_strength": strength.value, "duplicateState": "cross_model_duplicate_review"})
                continue
            seen_sha.setdefault(sha, name)
            cand = {"commercial_model": name, "image_sha256": sha, "match_strength": strength.value,
                    "source_url": asset, "width": w, "height": h, "evidence": ev, "content_type": ctype}
            provenance.append({"commercial_model": name, "image_sha256": sha, "assetUrl": asset,
                               "match_strength": strength.value, "dimensions": f"{w}x{h}", "duplicateState": "unique"})
            if best is None or (w * h) > (best["width"] * best["height"]):
                best = cand
        if best:
            primary_images.append(best)   # exactly one primary per model (largest exact asset)
    return canonical, primary_images, provenance, identity_evidence, part_variants, errors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--region", default="us")
    ap.add_argument("--out", default=os.path.join("data", "mobile-catalog-research", "global-collector-v5-apple"))
    ap.add_argument("--input", default=os.path.join("data", "mobile-catalog-research", "inputs", "DAMAN_Master_Mobile_Catalog_Professional_V2.xlsx"))
    ap.add_argument("--max-proof", type=int, default=12)
    ap.add_argument("--headed", action="store_true", help="USER_SUPERVISED_APPLE_STORE (headed browser)")
    ap.add_argument("--discover-only", action="store_true")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    with BrowserSession(headless=not args.headed, supervised=args.headed) as bs:
        canonical, source_status = discover(bs, args.region)
        print(f"[apple] discovered canonical models: {len(canonical)}", flush=True)
        primary, prov, ident, parts, errors = ([], [], [], [], [])
        if not args.discover_only:
            canonical, primary, prov, ident, parts, errors = confirm_and_collect(bs, canonical, args.region, args.max_proof)
        print(f"[apple] identity-confirmed pages + exact primaries: {len(primary)}", flush=True)

    rep = build_apple_aggregate(canonical, primary, args.out, sku_variants=parts,
                                source_status=source_status, asset_provenance=prov)
    # extra evidence files
    with open(os.path.join(args.out, "identity_evidence.jsonl"), "w", encoding="utf-8") as f:
        for r in ident:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with open(os.path.join(args.out, "asset_provenance.jsonl"), "w", encoding="utf-8") as f:
        for r in prov:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with open(os.path.join(args.out, "collection_errors.jsonl"), "w", encoding="utf-8") as f:
        for r in errors:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    with open(os.path.join(args.out, "additional_gallery_images.jsonl"), "w", encoding="utf-8") as f:
        pass
    # product configurations = candidate part-number/finish/storage configs per model (require human review; not identity proof)
    with open(os.path.join(args.out, "product_configurations.jsonl"), "w", encoding="utf-8") as f:
        for c in canonical:
            f.write(json.dumps({"commercial_model": c["canonical_name"], "variant": c.get("variant"),
                                "part_number_candidate": c.get("part_number", ""), "finishes": c.get("finishes", []),
                                "storages": c.get("storages", []), "config_status": "CANDIDATE_REQUIRES_HUMAN_REVIEW"},
                               ensure_ascii=False) + "\n")
    with open(os.path.join(args.out, "apple_historical_pending.jsonl"), "w", encoding="utf-8") as f:
        pass

    # master reconciliation (Apple seed rows)
    seed_rows = []
    if args.input and os.path.exists(args.input):
        for d in read_catalog(args.input):
            if d.brand.strip().lower() == "apple":
                seed_rows.append((d.catalog_row_id, d.commercial_model))
    recon = reconcile_apple(seed_rows, canonical)
    write_apple_reconciliation(recon, os.path.join(args.out, "apple_master_reconciliation.csv"))
    hist = [{"catalog_row_id": r.catalog_row_id, "commercial_model": r.seed_model,
             "historical_status": "APPLE_HISTORICAL_EVIDENCE_NOT_YET_CHECKED"}
            for r in recon if r.match_type == "APPLE_HISTORICAL_EVIDENCE_NOT_YET_CHECKED"]
    with open(os.path.join(args.out, "apple_historical_pending.jsonl"), "w", encoding="utf-8") as f:
        for r in hist:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(json.dumps({k: v for k, v in rep.items() if k != "invariant_report"}, ensure_ascii=False, indent=2))
    print(f"[apple] seed rows={len(seed_rows)} exact_match={sum(1 for r in recon if r.match_type=='CURRENT_EXACT_MATCH')} "
          f"not_yet_checked={len(hist)}")


if __name__ == "__main__":
    main()
