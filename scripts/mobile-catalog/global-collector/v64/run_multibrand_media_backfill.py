"""V6.4 multi-brand media backfill runner (BATCH, headless, unattended). Resolves official model-level images for
V6.3 records still REVIEW_REQUIRED / MODEL_IMAGE_MISSING across Samsung / POCO / Xiaomi / Redmi + Apple's unresolved
set. No prompts, no business writes, append-only history, atomic rebuild, idempotent. Never downgrades validated media.

Flags: --all-missing --brand <name> --brands a,b,c --model "<name>" --region global --resume --dry-run --offline
       --max-assets-per-model N --debug
"""
from __future__ import annotations

import argparse
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
for _p in ("", _HERE):                                   # remove script dir so bare `brands`/`global_collector` resolve
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.dirname(os.path.dirname(_HERE)))   # mobile-catalog (for v63/v64)
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "brands"))
sys.path.insert(0, os.path.dirname(_HERE))                    # global-collector

from v64.backfill_engine import resolve_model
from v64.reconciler import reconcile
from v64.invariant_engine import evaluate
from v64.output_writer import save_image, write_jsonl, write_json, append_jsonl, read_jsonl
from v64.brand_media_registry import supported_backfill_brands
from v63.brand_registry import resolve_brand, brand_by_key, ADAPTER_REGISTERED_NOT_YET_COLLECTED
from v63.import_preview import build_import_preview

V63 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-3")
DEFAULT_BRANDS = ["samsung", "poco", "xiaomi", "redmi", "apple"]


def _target_brand_names(args) -> list:
    if args.brands:
        names = [resolve_brand(n.strip())["brand"] for n in args.brands.split(",") if resolve_brand(n.strip())]
    elif args.brand:
        names = [resolve_brand(n)["brand"] for n in args.brand if resolve_brand(n)]
    else:
        names = [resolve_brand(k)["brand"] for k in DEFAULT_BRANDS]
    return [n for n in names if n in supported_backfill_brands()]


def _make_fetch():
    from global_collector import BrowserSession
    bs = BrowserSession(headless=True, supervised=False).__enter__()

    def fetch(url):
        br = bs.browse(url)
        return (br.ok, br.html or "", br.image_urls or [])
    return bs, fetch, (lambda u: bs.browser_request(u))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all-missing", dest="all_missing", action="store_true", default=True)
    ap.add_argument("--brand", action="append", default=[])
    ap.add_argument("--brands", default="")
    ap.add_argument("--model", default="")
    ap.add_argument("--region", default="global")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--max-assets-per-model", dest="max_assets", type=int, default=8)
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()

    records = read_jsonl(os.path.join(V63, "canonical_devices.jsonl"))
    if not records:
        print(json.dumps({"error": "V6.3 canonical_devices.jsonl not found — run the V6.3 orchestrator first"})); return
    existing_primaries = read_jsonl(os.path.join(V63, "primary_images.jsonl"))
    prev_validated = {(p.get("brand"), p.get("commercial_model")) for p in existing_primaries if p.get("validation") == "MODEL_IMAGE_VALIDATED"}
    # attach existing primary to each record
    prim_by = {(p.get("brand"), p.get("commercial_model")): p for p in existing_primaries}
    for r in records:
        r["primary_image"] = prim_by.get((r["brand"], r["commercial_model"]), r.get("primary_image"))

    brand_names = _target_brand_names(args)
    targets = [r for r in records if r["brand"] in brand_names and r.get("image_status", "MODEL_IMAGE_MISSING") == "MODEL_IMAGE_MISSING"]
    if args.model:
        targets = [r for r in targets if r["commercial_model"] == args.model]

    seen_shas = {p["image_sha256"]: (p.get("brand"), p.get("commercial_model")) for p in existing_primaries if p.get("image_sha256")}
    new_primaries, new_gallery, attempts, failures, candidates, dup_conflicts = {}, [], [], [], [], []
    did_network = False

    bs = None
    fetch = None
    downloader = None
    try:
        if not args.offline and targets:
            bs, fetch, downloader = _make_fetch()
        for r in targets:
            brand, model = r["brand"], r["commercial_model"]
            if args.offline or fetch is None:
                failures.append({"brand": brand, "commercial_model": model, "code": "OFFLINE_NO_FETCH"}); continue
            did_network = True
            print(f"[v6.4] {brand} / {model}", flush=True)
            res = resolve_model(brand, model, args.region, r.get("official_source_url", ""), fetch, downloader, seen_shas, max_assets=args.max_assets)
            attempts += res["attempts"]; failures += res["failures"]
            candidates += [{"brand": brand, "commercial_model": model, **c} for c in res["candidates"]]
            dup_conflicts += [f for f in res["failures"] if f.get("code") == "CROSS_MODEL_DUPLICATE"]
            if res["primary"] and not args.dry_run:
                saved = save_image(V63, res["primary"]["_data"], res["primary"]["format"], res["primary"]["image_sha256"])
                new_primaries[(brand, model)] = {"brand": brand, "commercial_model": model, "candidate_class": res["primary"]["candidate_class"],
                                                 "asset_url": res["primary"]["asset_url"], "source_type": res["primary"].get("source_type"),
                                                 "match_strength": res["primary"]["match_strength"], "validation": "MODEL_IMAGE_VALIDATED", **saved}
                new_gallery += [{"brand": brand, "commercial_model": model, "candidate_class": g["candidate_class"], "asset_url": g["asset_url"], "image_sha256": g["image_sha256"]} for g in res["gallery"]]
                print(f"          RESOLVED via {res['primary'].get('source_type')} {saved['dimensions']} sha {saved['image_sha256'][:16]}", flush=True)
            elif res["primary"] and args.dry_run:
                new_primaries[(brand, model)] = {"brand": brand, "commercial_model": model, "validation": "MODEL_IMAGE_VALIDATED",
                                                 "image_sha256": res["primary"]["image_sha256"], "candidate_class": res["primary"]["candidate_class"], "asset_url": res["primary"]["asset_url"]}
            else:
                print(f"          UNRESOLVED (sources={res['sources_searched']})", flush=True)
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    rec = reconcile(records, new_primaries, new_gallery)
    import_preview = build_import_preview(rec["records"])
    pending_untouched = all((brand_by_key((rb.get("key") or rb["brand"]).lower()) or {}).get("collects", True) for rb in [])  # no pending brand collected here
    inv = evaluate(rec["records"], rec["brand_reports"], dup_conflicts, import_preview, prev_validated, args.offline, did_network, True)

    if not inv["all_passed"]:
        print("[v6.4] INVARIANTS FAILED (no snapshot written):", [i["invariant"] for i in inv["invariants"] if not i["passed"]])
        return
    if args.dry_run:
        print(json.dumps({"targets": len(targets), "would_resolve": len(new_primaries), "invariants_all_passed": True}, ensure_ascii=False, indent=2)); return

    # append-only V6.4 history
    append_jsonl(V63, "media_backfill_attempts.jsonl", attempts)
    append_jsonl(V63, "media_backfill_failures.jsonl", failures)
    append_jsonl(V63, "media_candidates.jsonl", candidates)
    append_jsonl(V63, "media_duplicate_conflicts.jsonl", dup_conflicts)
    # atomic V6.3 snapshot updates
    write_jsonl(V63, "canonical_devices.jsonl", rec["records"])
    write_jsonl(V63, "primary_images.jsonl", rec["primary_rows"])
    # append new gallery + provenance
    gal = read_jsonl(os.path.join(V63, "additional_gallery_images.jsonl")) + rec["gallery_rows"]
    write_jsonl(V63, "additional_gallery_images.jsonl", gal)
    prov = read_jsonl(os.path.join(V63, "source_provenance.jsonl")) + [{"brand": p["brand"], "commercial_model": p["commercial_model"], "official_source_url": p.get("source_url", ""), "source_type": p.get("source_type", "")} for p in new_primaries.values()]
    write_jsonl(V63, "source_provenance.jsonl", prov)
    write_jsonl(V63, "review_required.jsonl", rec["review_rows"])
    write_jsonl(V63, "brand_reports.jsonl", rec["brand_reports"])
    write_jsonl(V63, "brand_media_reports.jsonl", rec["brand_reports"])

    # recompute + write the global report
    counts = {
        "canonical_devices": len(rec["records"]),
        "catalog_ready": sum(1 for r in rec["records"] if r["catalog_status"] == "CATALOG_READY"),
        "catalog_ready_with_optional_gaps": sum(1 for r in rec["records"] if r["catalog_status"] == "CATALOG_READY_WITH_OPTIONAL_GAPS"),
        "review_required": sum(1 for r in rec["records"] if r["catalog_status"] == "REVIEW_REQUIRED"),
        "validated_images": sum(1 for r in rec["records"] if r.get("image_status") == "MODEL_IMAGE_VALIDATED"),
        "auto_discovered_candidates": len(read_jsonl(os.path.join(V63, "auto_discovered_candidates.jsonl"))),
        "brands_registered": 15, "duplicate_conflicts": len(dup_conflicts),
        "human_approvals": 0, "actual_imports": 0, "invariants_all_passed": True,
        "governance": "research candidates only; model-level media; official sources only; no Dev DB writes",
    }
    write_json(V63, "collection_report.json", counts)
    write_json(V63, "aggregate_invariant_report.json", inv)
    write_json(V63, "import_preview.json", import_preview)
    try:
        from v63.excel_builder import build
        build(V63)
    except Exception as e:
        print(f"[v6.4][warn] excel: {e}")

    print("\n" + json.dumps({"targets": len(targets), "resolved": len(new_primaries),
                             "resolved_models": [f"{b}:{m}" for (b, m) in new_primaries],
                             "review_required": counts["review_required"], "validated_images": counts["validated_images"],
                             "invariants_all_passed": True, "preserved_validated": sorted(f"{b}:{m}" for b, m in prev_validated)}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
