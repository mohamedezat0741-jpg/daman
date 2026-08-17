"""V6.6 Fast Coverage Aggregator runner (BATCH, headless, unattended, offline-capable).

Reuses all preserved project evidence (Tier 1), ingests bulk structured sources through reusable adapters
(Tier 2 identity seed + optional Tier 3 local distributor/supplier feeds), merges BY FIELD, promotes by readiness,
and produces one unified V6.6 catalog + workbook + import preview. No prompts, no DB writes, append-only history,
idempotent, source-failure isolated.

Flags: --all --brands a,b,c --region global --regions eg,ae,sa,global --since-year 2020 --max-models N --offline
       --resume --dry-run --source-tier-limit TIER_x --include-tier-2 --include-tier-3 --identity-only
       --rebuild-excel --import-preview --debug
       --input-json P --input-jsonl P --input-csv P --input-xlsx P --input-directory D
"""
from __future__ import annotations

import argparse
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.dirname(os.path.dirname(_HERE)))   # mobile-catalog (for v63/v64/v66)
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "brands"))
sys.path.insert(0, os.path.dirname(_HERE))                    # global-collector

from v66 import evidence_tiers as T
from v66 import source_registry as SR
from v66 import source_adapter as SA
from v66 import bulk_ingestion as BULK
from v66.reconciliation_engine import reconcile
from v66.invariant_engine import evaluate
from v66.import_preview import build_import_preview
from v66.output_writer import write_jsonl, write_json, append_jsonl, read_jsonl

V63 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-3")
V66 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-6")


def _now() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _load_preserved() -> list:
    records = read_jsonl(os.path.join(V63, "canonical_devices.jsonl"))
    prim = {(p.get("brand"), p.get("commercial_model")): p for p in read_jsonl(os.path.join(V63, "primary_images.jsonl"))}
    for r in records:
        pr = prim.get((r["brand"], r["commercial_model"]))
        if pr:
            r["primary_image"] = pr
    return records


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--brands", default="")
    ap.add_argument("--region", default="global")
    ap.add_argument("--regions", default="")
    ap.add_argument("--since-year", dest="since_year", type=int, default=2020)
    ap.add_argument("--max-models", dest="max_models", type=int, default=0)
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--source-tier-limit", dest="tier_limit", default="")
    ap.add_argument("--include-tier-2", dest="include_t2", action="store_true", default=True)
    ap.add_argument("--include-tier-3", dest="include_t3", action="store_true")
    ap.add_argument("--identity-only", dest="identity_only", action="store_true")
    ap.add_argument("--rebuild-excel", dest="rebuild_excel", action="store_true")
    ap.add_argument("--import-preview", dest="import_preview_only", action="store_true")
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--input-json", dest="input_json", default="")
    ap.add_argument("--input-jsonl", dest="input_jsonl", default="")
    ap.add_argument("--input-csv", dest="input_csv", default="")
    ap.add_argument("--input-xlsx", dest="input_xlsx", default="")
    ap.add_argument("--input-directory", dest="input_directory", default="")
    args = ap.parse_args()

    os.makedirs(V66, exist_ok=True)
    if args.rebuild_excel:
        from v66.excel_builder import build
        print(build(V66)); return

    brands = None
    if args.brands and not args.all:
        brands = {b for b in SR.SUPPORTED_BRANDS if b.lower() in {x.strip().lower() for x in args.brands.split(",")}}

    preserved = _load_preserved()
    preserved_before = {
        "models": {(r["brand"], r["commercial_model"]) for r in preserved},
        "apple": sum(1 for r in preserved if r["brand"] == "Apple"),
        "samsung": sum(1 for r in preserved if r["brand"] == "Samsung"),
        "poco": {r["commercial_model"] for r in preserved if r["brand"] == "POCO"},
    }

    # ---- bulk source ingestion (each source isolated; failures recorded, batch continues) ----
    source_records, attempts, failures = [], [], []
    fetched = _now()

    def _ingest(source_id, source_type, source_tier, rows, url):
        added = 0
        for raw in rows:
            try:
                rec = SA.normalize_record(source_id, source_type, source_tier, fetched, url, raw, args.region)
                if rec:
                    source_records.append(rec); added += 1
            except Exception as e:
                failures.append({"source_id": source_id, "code": "NORMALIZE_ERROR", "detail": str(e)[:160]})
        attempts.append({"source_id": source_id, "source_type": source_type, "source_tier": source_tier, "rows_in": len(rows), "records_out": added})
        return added

    # Tier 2 structured identity seed
    if args.include_t2 and (not args.tier_limit or T.rank(args.tier_limit) >= T.rank(T.TIER_2)):
        try:
            _ingest("structured_identity_seed", "STRUCTURED_IDENTITY_SEED", T.TIER_2, SR.seed_rows(brands, args.since_year), SR.seed_source_url())
        except Exception as e:
            failures.append({"source_id": "structured_identity_seed", "code": "SOURCE_FAILED", "detail": str(e)[:160]})

    # Tier 3 local distributor/supplier feeds (only when provided)
    local_rows = BULK.load_inputs(input_json=args.input_json, input_jsonl=args.input_jsonl, input_csv=args.input_csv,
                                  input_xlsx=args.input_xlsx, input_directory=args.input_directory)
    if local_rows:
        try:
            _ingest("local_dataset", "LOCAL_DISTRIBUTOR_FEED", T.TIER_3, local_rows, "local://input")
        except Exception as e:
            failures.append({"source_id": "local_dataset", "code": "SOURCE_FAILED", "detail": str(e)[:160]})

    if args.max_models and len(source_records) > args.max_models:
        source_records = source_records[:args.max_models]

    # ---- reconcile ----
    rec = reconcile(preserved, source_records)
    records = rec["records"]
    import_preview = build_import_preview(records)

    inv = evaluate(records, rec["brand_coverage"], rec["field_conflicts"], rec["duplicate_conflicts"], import_preview,
                   rec["auto_discovered_brands"], preserved_before, args.offline, did_network=False, pending_untouched=True)

    if not inv["all_passed"]:
        print("[v6.6] INVARIANTS FAILED (no snapshot):", [i["invariant"] for i in inv["invariants"] if not i["passed"]]); return

    from collections import Counter
    by_state = Counter(r["readiness"] for r in records)
    by_tier = Counter(r["identity_tier"] for r in records)
    report = {
        "total_brands": len({r["brand"] for r in records}),
        "canonical_models": len(records),
        "catalog_complete": by_state.get("CATALOG_COMPLETE", 0),
        "catalog_usable": by_state.get("CATALOG_USABLE", 0),
        "catalog_usable_with_gaps": by_state.get("CATALOG_USABLE_WITH_GAPS", 0),
        "identity_only": by_state.get("IDENTITY_ONLY", 0),
        "review_required": by_state.get("REVIEW_REQUIRED", 0),
        "models_tier1": by_tier.get(T.TIER_1, 0), "models_tier2": by_tier.get(T.TIER_2, 0),
        "models_tier3": by_tier.get(T.TIER_3, 0), "models_tier4": by_tier.get(T.TIER_4, 0),
        "models_with_images": sum(1 for r in records if r.get("primary_image")),
        "models_without_images": sum(1 for r in records if not r.get("primary_image")),
        "models_with_specifications": sum(1 for r in records if r.get("specifications")),
        "field_conflicts": len(rec["field_conflicts"]), "duplicate_conflicts": len(rec["duplicate_conflicts"]),
        "source_success": sum(1 for a in attempts if a["records_out"] > 0), "source_failure": len(failures),
        "auto_discovered_models": len(rec["auto_model_rows"]), "auto_discovered_brands": len(rec["auto_discovered_brands"]),
        "human_approvals": 0, "actual_imports": 0, "invariants_all_passed": True,
        "governance": "research candidates only; four evidence tiers with field-level provenance; no Dev DB writes; import preview only",
    }

    if args.dry_run:
        print(json.dumps(report, ensure_ascii=False, indent=2)); return

    # ---- append-only source history (no secrets) ----
    append_jsonl(V66, "source_attempts.jsonl", attempts)
    append_jsonl(V66, "source_failures.jsonl", failures)
    # ---- atomic unified snapshot ----
    write_jsonl(V66, "source_registry.jsonl", SR.registered_sources())
    write_jsonl(V66, "brands.jsonl", [{"brand": b} for b in sorted({r["brand"] for r in records})])
    write_jsonl(V66, "canonical_devices.jsonl", records)
    write_jsonl(V66, "specifications.jsonl", rec["specifications_rows"])
    write_jsonl(V66, "model_options.jsonl", rec["option_rows"])
    write_jsonl(V66, "colors.jsonl", rec["color_rows"])
    write_jsonl(V66, "storage_options.jsonl", rec["storage_rows"])
    write_jsonl(V66, "ram_options.jsonl", rec["ram_rows"])
    write_jsonl(V66, "primary_images.jsonl", rec["primary_rows"])
    write_jsonl(V66, "additional_gallery_images.jsonl", rec["gallery_rows"])
    write_jsonl(V66, "model_codes.jsonl", rec["model_code_rows"])
    write_jsonl(V66, "optional_part_numbers.jsonl", rec["part_rows"])
    write_jsonl(V66, "field_provenance.jsonl", rec["provenance_rows"])
    write_jsonl(V66, "field_conflicts.jsonl", rec["field_conflicts"])
    write_jsonl(V66, "duplicate_conflicts.jsonl", rec["duplicate_conflicts"])
    write_jsonl(V66, "auto_discovered_models.jsonl", rec["auto_model_rows"])
    write_jsonl(V66, "auto_discovered_brands.jsonl", rec["auto_discovered_brands"])
    write_jsonl(V66, "identity_only.jsonl", rec["identity_only_rows"])
    write_jsonl(V66, "review_required.jsonl", rec["review_rows"])
    write_jsonl(V66, "brand_coverage.jsonl", rec["brand_coverage"])
    write_json(V66, "collection_report.json", report)
    write_json(V66, "aggregate_invariant_report.json", inv)
    write_json(V66, "import_preview.json", import_preview)

    try:
        from v66.excel_builder import build
        build(V66)
    except Exception as e:
        print(f"[v6.6][warn] excel: {e}")

    print("\n" + json.dumps({**report, "counts_by_brand": dict(Counter(r["brand"] for r in records))}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
