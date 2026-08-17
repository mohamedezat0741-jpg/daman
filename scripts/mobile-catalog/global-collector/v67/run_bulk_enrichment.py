"""V6.7 Bulk Enrichment + Approval Pack runner (BATCH, headless, unattended, offline-capable).

Reuses preserved Tier-1 project evidence + the V6.6 internal identity seed (reclassified TIER_4_INTERNAL_SEED_IDENTITY)
and merges any declared external feeds (Tier 1/2/3) to CORROBORATE + ENRICH. Produces the corroboration-aware unified
catalog, trust/readiness classification, human approval pack + 25-sheet workbook + import preview. No prompts, no DB
writes, append-only history, idempotent, source-failure isolated. Succeeds even with NO external feed (honest: seed
records stay IDENTITY_ONLY_UNCORROBORATED; Tier-1 records preserved).

Flags: --all --brands a,b --regions eg,ae,sa --offline --resume --dry-run --rebuild-excel --approval-pack --debug
       --source-manifest P --column-mapping P
       --input-json P --input-jsonl P --input-csv P --input-xlsx P --input-directory D
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter

_HERE = os.path.dirname(os.path.abspath(__file__))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.dirname(os.path.dirname(_HERE)))   # mobile-catalog (v63/v64/v66/v67)
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "brands"))
sys.path.insert(0, os.path.dirname(_HERE))                    # global-collector

from v66 import bulk_ingestion as BULK
from v66 import evidence_tiers as T
from v66 import source_registry as SR
from v66.source_registry import SUPPORTED_BRANDS
from v66.import_preview import build_import_preview
from v67 import source_manifest as SM
from v67 import column_alias_registry as CA
from v67 import supplier_feed_mapper as SF
from v67 import bulk_enrichment as BE
from v67 import review_queue_builder as RQ
from v67 import approval_pack_builder as AP
from v67 import readiness_engine as R
from v67 import corroboration_engine as CORR
from v67 import invariant_engine as INV
from v67.output_writer import write_jsonl, write_json, append_jsonl, read_jsonl

V63 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-3")
V67 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-7")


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
    ap.add_argument("--regions", default="")
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--rebuild-excel", dest="rebuild_excel", action="store_true")
    ap.add_argument("--approval-pack", dest="approval_pack", action="store_true")
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--source-manifest", dest="manifest", default="")
    ap.add_argument("--column-mapping", dest="mapping", default="")
    ap.add_argument("--input-json", dest="input_json", default="")
    ap.add_argument("--input-jsonl", dest="input_jsonl", default="")
    ap.add_argument("--input-csv", dest="input_csv", default="")
    ap.add_argument("--input-xlsx", dest="input_xlsx", default="")
    ap.add_argument("--input-directory", dest="input_directory", default="")
    args = ap.parse_args()

    os.makedirs(V67, exist_ok=True)
    if args.rebuild_excel:
        from v67.excel_builder import build
        print(build(V67)); return

    brands = None
    if args.brands and not args.all:
        brands = {b for b in SUPPORTED_BRANDS if b.lower() in {x.strip().lower() for x in args.brands.split(",")}}

    preserved = _load_preserved()
    v66_models_before = {(r["brand"], r["commercial_model"]) for r in preserved}
    preserved_before = {"apple": sum(1 for r in preserved if r["brand"] == "Apple"),
                        "samsung": sum(1 for r in preserved if r["brand"] == "Samsung"),
                        "poco": {r["commercial_model"] for r in preserved if r["brand"] == "POCO"}}

    # ---- assemble source records ----
    source_records, attempts, failures, auto_brands = [], [], [], {}
    # 1) preserved Tier-1
    for r in preserved:
        if brands and r["brand"] not in brands:
            continue
        source_records.append(BE.preserved_source_record(r))
    attempts.append({"source_id": "preserved_evidence_v6", "source_tier": T.TIER_1, "records": sum(1 for s in source_records if s["source_id"] == "preserved_evidence_v6")})
    # 2) internal seed -> TIER_4_INTERNAL_SEED_IDENTITY
    seed_added = 0
    for row in SR.seed_rows(brands):
        rec = BE.seed_source_record(row["brand"], row["commercial_model"])
        if rec:
            source_records.append(rec); seed_added += 1
    attempts.append({"source_id": "internal_seed_v66", "source_tier": T.TIER_4_SEED, "records": seed_added})

    # 3) external feeds (require a validated manifest declaration)
    manifest_result = None
    external_supplied = any([args.manifest, args.input_json, args.input_jsonl, args.input_csv, args.input_xlsx, args.input_directory])
    if args.manifest:
        manifest_result = SM.validate_all(SM.load(args.manifest))
        for bad in manifest_result["invalid"]:
            failures.append({"source_id": bad.get("source_id", ""), "code": "INVALID_MANIFEST_ENTRY", "reasons": bad["reasons"]})
        override = CA.load_override(args.mapping)
        rows = BULK.load_inputs(input_json=args.input_json, input_jsonl=args.input_jsonl, input_csv=args.input_csv,
                                input_xlsx=args.input_xlsx, input_directory=args.input_directory)
        # each row must carry a source_id matching a valid manifest entry; unmatched rows are isolated
        by_source = {}
        for row in rows:
            sid = str(row.get("source_id") or row.get("source") or "").strip()
            by_source.setdefault(sid, []).append(row)
        for sid, srows in by_source.items():
            decl = manifest_result["by_id"].get(sid)
            if not decl:
                failures.append({"source_id": sid or "(unspecified)", "code": "NO_MANIFEST_MATCH", "rows": len(srows)}); continue
            mapped = SF.map_feed(srows, decl, (args.regions.split(",")[0] if args.regions else "global"), override)
            failures += mapped["failures"]
            attempts.append({"source_id": sid, "source_tier": decl["source_tier"], "records": len(mapped["records"])})
            for rec in mapped["records"]:
                if rec["brand"] not in SUPPORTED_BRANDS:
                    auto_brands.setdefault(rec["brand"], {"brand": rec["brand"], "status": "AUTO_DISCOVERED_BRAND_CANDIDATE", "production_db_approved": False, "seen": 0, "source_tier": rec["source_tier"]})
                    auto_brands[rec["brand"]]["seen"] += 1
                else:
                    source_records.append(rec)
    elif external_supplied:
        failures.append({"source_id": "(feeds)", "code": "FEED_WITHOUT_MANIFEST", "detail": "external feeds require --source-manifest"})

    # ---- aggregate ----
    agg = BE.aggregate(source_records)
    records = agg["records"]
    import_preview = build_import_preview(records)
    approval_rows = AP.build(records)
    queue = RQ.build(records)

    inv = INV.evaluate(records, approval_rows, agg["field_conflicts"], agg["identity_conflicts"], agg["duplicate_conflicts"],
                       import_preview, list(auto_brands.values()), manifest_result, external_supplied and bool(args.manifest),
                       preserved_before, v66_models_before, args.offline, did_network=False)
    if not inv["all_passed"]:
        print("[v6.7] INVARIANTS FAILED (no snapshot):", [i["invariant"] for i in inv["invariants"] if not i["passed"]]); return

    by_read = Counter(r["readiness"] for r in records)
    by_trust = Counter(r["trust_state"] for r in records)
    report = {
        "total_brands": len({r["brand"] for r in records}), "canonical_models": len(records),
        "catalog_complete": by_read.get(R.CATALOG_COMPLETE, 0), "catalog_usable": by_read.get(R.CATALOG_USABLE, 0),
        "catalog_usable_with_gaps": by_read.get(R.CATALOG_USABLE_WITH_GAPS, 0),
        "identity_only_corroborated": by_read.get(R.IDENTITY_ONLY_CORROBORATED, 0),
        "identity_only_uncorroborated": by_read.get(R.IDENTITY_ONLY_UNCORROBORATED, 0),
        "review_required": by_read.get(R.REVIEW_REQUIRED, 0),
        "manufacturer_verified": by_trust.get(CORR.MANUFACTURER_VERIFIED, 0),
        "external_reference_corroborated": by_trust.get(CORR.EXTERNAL_REFERENCE_CORROBORATED, 0),
        "distributor_corroborated": by_trust.get(CORR.DISTRIBUTOR_CORROBORATED, 0),
        "supplier_only": by_trust.get(CORR.SUPPLIER_ONLY, 0),
        "internal_seed_uncorroborated": by_trust.get(CORR.INTERNAL_SEED_UNCORROBORATED, 0),
        "models_with_images": sum(1 for r in records if r.get("primary_image")),
        "models_with_specifications": sum(1 for r in records if r.get("specifications")),
        "field_conflicts": len(agg["field_conflicts"]), "identity_conflicts": len(agg["identity_conflicts"]),
        "duplicate_conflicts": len(agg["duplicate_conflicts"]),
        "external_sources_valid": len((manifest_result or {}).get("valid", [])),
        "external_sources_invalid": len((manifest_result or {}).get("invalid", [])),
        "source_success": sum(1 for a in attempts if a.get("records", 0) > 0), "source_failure": len(failures),
        "auto_discovered_brands": len(auto_brands), "human_approvals": 0, "actual_imports": 0,
        "invariants_all_passed": True,
        "governance": "research candidates only; internal seed never external; corroboration-gated readiness; no Dev DB writes; import preview only",
    }

    if args.dry_run:
        print(json.dumps(report, ensure_ascii=False, indent=2)); return

    # ---- append-only source history ----
    append_jsonl(V67, "source_attempts.jsonl", attempts)
    append_jsonl(V67, "source_failures.jsonl", failures)
    # ---- atomic unified snapshot ----
    if manifest_result:
        write_json(V67, "source_manifest.json", {"valid": manifest_result["valid"], "invalid": manifest_result["invalid"]})
        write_jsonl(V67, "source_registry.jsonl", manifest_result["valid"])
    else:
        write_json(V67, "source_manifest.json", {"valid": [], "invalid": [], "note": "no external manifest supplied"})
        write_jsonl(V67, "source_registry.jsonl", [{"source_id": "preserved_evidence_v6", "source_name": "DAMAN preserved project evidence", "source_type": "PRESERVED_PROJECT_EVIDENCE", "source_tier": T.TIER_1, "official_manufacturer": True},
                                                   {"source_id": "internal_seed_v66", "source_name": "V6.6 internal identity seed", "source_type": "STRUCTURED_IDENTITY_SEED", "source_tier": T.TIER_4_SEED, "official_manufacturer": False}])
    write_jsonl(V67, "canonical_devices.jsonl", records)
    write_jsonl(V67, "specifications.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], **r["specifications"]} for r in records if r["specifications"]])
    write_jsonl(V67, "model_options.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], "colors": r["colors"], "storage": r["storage_options"], "ram": r["ram_options"]} for r in records])
    write_jsonl(V67, "colors.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], "color": c} for r in records for c in r["colors"]])
    write_jsonl(V67, "storage_options.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], "storage": s} for r in records for s in r["storage_options"]])
    write_jsonl(V67, "ram_options.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], "ram": m} for r in records for m in r["ram_options"]])
    write_jsonl(V67, "model_codes.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], "model_code": c} for r in records for c in r["model_codes"]])
    write_jsonl(V67, "optional_part_numbers.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], **(p if isinstance(p, dict) else {"part_number": p}), "binding": "OPTIONAL_ENRICHMENT"} for r in records for p in r["optional_part_numbers"]])
    write_jsonl(V67, "primary_images.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], **{k: r["primary_image"].get(k) for k in ("validation", "media_tier", "candidate_class", "image_sha256", "asset_url", "original_path")}} for r in records if r.get("primary_image")])
    write_jsonl(V67, "field_provenance.jsonl", [{"brand": r["brand"], "commercial_model": r["commercial_model"], "field": f, "value": _short(pv.get("value")), "source_tier": pv.get("source_tier"), "confidence": pv.get("confidence"), "source_url": pv.get("source_url", "")} for r in records for f, pv in r["field_provenance"].items()])
    write_jsonl(V67, "identity_corroboration.jsonl", agg["identity_corroboration"])
    write_jsonl(V67, "trust_states.jsonl", agg["trust_states"])
    write_jsonl(V67, "field_conflicts.jsonl", agg["field_conflicts"])
    write_jsonl(V67, "identity_conflicts.jsonl", agg["identity_conflicts"])
    write_jsonl(V67, "duplicate_conflicts.jsonl", agg["duplicate_conflicts"])
    write_jsonl(V67, "ready_for_review.jsonl", [AP.row(r) for r in queue["ready_for_review"]])
    write_jsonl(V67, "usable_with_gaps.jsonl", [AP.row(r) for r in queue["usable_with_gaps"]])
    write_jsonl(V67, "identity_only_corroborated.jsonl", [AP.row(r) for r in queue["identity_only_corroborated"]])
    write_jsonl(V67, "identity_only_uncorroborated.jsonl", [AP.row(r) for r in queue["identity_only_uncorroborated"]])
    write_jsonl(V67, "review_required.jsonl", [AP.row(r) for r in queue["review_required"]])
    write_jsonl(V67, "approval_pack.jsonl", approval_rows)
    write_jsonl(V67, "auto_discovered_brands.jsonl", list(auto_brands.values()))
    write_json(V67, "collection_report.json", report)
    write_json(V67, "aggregate_invariant_report.json", inv)
    write_json(V67, "import_preview.json", import_preview)

    try:
        from v67.excel_builder import build
        build(V67)
    except Exception as e:
        print(f"[v6.7][warn] excel: {e}")

    print("\n" + json.dumps({**report, "counts_by_brand": dict(Counter(r["brand"] for r in records))}, ensure_ascii=False, indent=2))


def _short(v):
    if isinstance(v, (list, tuple)):
        return "; ".join(str(x) for x in v)[:200]
    return str(v)[:200]


if __name__ == "__main__":
    main()
