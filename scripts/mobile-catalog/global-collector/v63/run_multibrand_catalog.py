"""V6.3 multi-brand catalog runner (BATCH, headless, unattended). No human prompts, no business writes, preview only.

Flags: --all-brands --brand <name> --brands a,b,c --region us --regions us,eg --resume --dry-run --offline
       --max-models-per-brand N --max-assets-per-model N --rebuild-excel --import-preview --debug
"""
from __future__ import annotations

import argparse
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
# running as a script auto-adds v63/ (which contains a `brands/` package) to sys.path[0]; that would shadow
# global-collector/brands for the bare `from brands.samsung` import inside global_collector.py. Remove it.
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
# order matters: mobile-catalog first (so `v63` is importable), then global-collector + its brands LAST so they win.
sys.path.insert(0, os.path.dirname(os.path.dirname(_HERE)))     # mobile-catalog (so `v63` is importable)
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "brands"))
sys.path.insert(0, os.path.dirname(_HERE))                       # global-collector (for apple_response_extract etc.)

from v63 import orchestrator
from v63.brand_registry import BRANDS, resolve_brand, all_brand_keys
from v63.output_writer import write_jsonl, write_json, append_jsonl, read_jsonl
from v63.excel_builder import build as build_excel

OUT = os.path.join("data", "mobile-catalog-research", "global-collector-v6-3")
FIRST_BATCH = ["apple", "samsung", "xiaomi", "redmi", "poco"]


def _target_keys(args) -> list[str]:
    if args.all_brands:
        return all_brand_keys()
    keys = []
    if args.brands:
        for name in args.brands.split(","):
            b = resolve_brand(name.strip())
            if b:
                keys.append(b["key"])
    for name in (args.brand or []):
        b = resolve_brand(name)
        if b:
            keys.append(b["key"])
    return keys or FIRST_BATCH


def _make_fetch(headless: bool):
    from global_collector import BrowserSession
    bs = BrowserSession(headless=headless, supervised=False).__enter__()

    def fetch(url):
        br = bs.browse(url)
        return (br.ok, br.html or "", br.image_urls or [])
    return bs, fetch


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all-brands", dest="all_brands", action="store_true")
    ap.add_argument("--brand", action="append", default=[])
    ap.add_argument("--brands", default="")
    ap.add_argument("--region", default="us")
    ap.add_argument("--regions", default="")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--max-models-per-brand", dest="max_models", type=int, default=0)
    ap.add_argument("--max-assets-per-model", dest="max_assets", type=int, default=8)
    ap.add_argument("--rebuild-excel", dest="rebuild_excel", action="store_true")
    ap.add_argument("--import-preview", dest="import_preview", action="store_true")
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)

    if args.rebuild_excel:
        print("rebuilt:", build_excel(OUT)); return

    targets = _target_keys(args)
    prev_validated = {(r.get("brand"), r.get("commercial_model")) for r in read_jsonl(os.path.join(OUT, "primary_images.jsonl"))
                      if r.get("validation") == "MODEL_IMAGE_VALIDATED"}

    bs = None
    fetch = None
    try:
        if not args.offline and any(resolve_brand(k) and resolve_brand(k)["collects"] and resolve_brand(k)["key"] in ("xiaomi", "redmi", "poco") for k in targets):
            bs, fetch = _make_fetch(headless=True)
        result = orchestrator.run(targets, region=args.region, offline=args.offline, fetch=fetch,
                                  max_models_per_brand=args.max_models, prev_validated=prev_validated)
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    if not result["invariant_report"]["all_passed"]:
        failed = [i["invariant"] for i in result["invariant_report"]["invariants"] if not i["passed"]]
        print("[v6.3] INVARIANTS FAILED (no snapshot written):", failed)
        write_json(OUT, "aggregate_invariant_report.json", result["invariant_report"])
        return

    if args.dry_run:
        import json
        print(json.dumps(result["report"], ensure_ascii=False, indent=2)); return

    # append-only attempt history
    append_jsonl(OUT, "orchestration_attempts.jsonl", result["attempts"] + [{"brand": a["brand"], "status": a["status"], "collected_models": a.get("collected_models", 0)} for a in result["adapter_status"]])
    append_jsonl(OUT, "orchestration_failures.jsonl", result["failures"])
    # atomic snapshots
    write_jsonl(OUT, "brands.jsonl", [{"brand": b["brand"], "key": b["key"], "official_domains": list(b["official_domains"]), "collects": b["collects"]} for b in BRANDS])
    write_jsonl(OUT, "canonical_devices.jsonl", result["records"])
    write_jsonl(OUT, "model_options.jsonl", result["option_rows"])
    write_jsonl(OUT, "colors.jsonl", result["color_rows"])
    write_jsonl(OUT, "storage_options.jsonl", result["storage_rows"])
    write_jsonl(OUT, "primary_images.jsonl", result["primary_rows"])
    write_jsonl(OUT, "additional_gallery_images.jsonl", result["gallery_rows"])
    write_jsonl(OUT, "optional_part_numbers.jsonl", result["sku_rows"])
    write_jsonl(OUT, "auto_discovered_candidates.jsonl", result["auto_discovered"])
    write_jsonl(OUT, "review_required.jsonl", result["review_rows"])
    write_jsonl(OUT, "adapter_status.jsonl", result["adapter_status"])
    write_jsonl(OUT, "source_provenance.jsonl", result["provenance"])
    write_jsonl(OUT, "duplicate_conflicts.jsonl", result["conflicts"])
    write_jsonl(OUT, "brand_reports.jsonl", result["brand_reports"])
    write_json(OUT, "collection_report.json", result["report"])
    write_json(OUT, "aggregate_invariant_report.json", result["invariant_report"])
    write_json(OUT, "import_preview.json", result["import_preview"])
    try:
        build_excel(OUT)
    except Exception as e:
        print(f"[v6.3][warn] excel: {e}")

    import json
    print(json.dumps({k: result["report"][k] for k in ("brands_registered", "brands_collected", "brands_pending",
          "canonical_devices", "catalog_ready", "catalog_ready_with_optional_gaps", "review_required",
          "auto_discovered_candidates", "validated_images", "duplicate_conflicts", "invariants_all_passed")}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
