"""V6.5 Xiaomi-family SSR resolver runner (BATCH, headless, unattended). Discovers Xiaomi/Redmi from official SSR/JSON
state and backfills official images for existing POCO REVIEW records. Merges into the V6.3 unified catalog atomically;
never downgrades Apple/Samsung/validated evidence. No prompts, no DB writes, append-only history, idempotent.

Flags: --all --brand xiaomi --brands xiaomi,redmi,poco --model "<name>" --region global --resume --dry-run --offline
       --max-models N --max-assets-per-model N --debug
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
sys.path.insert(0, os.path.dirname(os.path.dirname(_HERE)))   # mobile-catalog (for v63/v64/v65)
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "brands"))
sys.path.insert(0, os.path.dirname(_HERE))                    # global-collector

from v65.discovery_engine import resolve_poco, discover_brand
from v65.reconciliation_engine import reconcile
from v65.invariant_engine import evaluate
from v65.output_writer import write_jsonl, write_json, append_jsonl, read_jsonl, save_image
from v63.import_preview import build_import_preview
from v63.brand_registry import resolve_brand

V63 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-3")
FAMILY = ("Xiaomi", "Redmi", "POCO")


def _make_fetch():
    from global_collector import BrowserSession
    bs = BrowserSession(headless=True, supervised=False).__enter__()
    return bs, (lambda u: (lambda br: (br.ok, br.html or "", br.image_urls or []))(bs.browse(u))), (lambda u: bs.browser_request(u))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--brand", action="append", default=[])
    ap.add_argument("--brands", default="")
    ap.add_argument("--model", default="")
    ap.add_argument("--region", default="global")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--max-models", dest="max_models", type=int, default=0)
    ap.add_argument("--max-assets-per-model", dest="max_assets", type=int, default=8)
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()

    records = read_jsonl(os.path.join(V63, "canonical_devices.jsonl"))
    if not records:
        print(json.dumps({"error": "V6.3 canonical_devices.jsonl not found"})); return
    existing_primaries = read_jsonl(os.path.join(V63, "primary_images.jsonl"))
    prim_by = {(p.get("brand"), p.get("commercial_model")): p for p in existing_primaries}
    for r in records:
        r["primary_image"] = prim_by.get((r["brand"], r["commercial_model"]), r.get("primary_image"))
    apple_before = sum(1 for r in records if r["brand"] == "Apple")
    samsung_before = sum(1 for r in records if r["brand"] == "Samsung")
    poco_ids_before = {r["commercial_model"] for r in records if r["brand"] == "POCO"}
    prev_validated = {(p.get("brand"), p.get("commercial_model")) for p in existing_primaries if p.get("validation") == "MODEL_IMAGE_VALIDATED"}
    seen_shas = {p["image_sha256"]: (p.get("brand"), p.get("commercial_model")) for p in existing_primaries if p.get("image_sha256")}

    if args.brands:
        targets = [resolve_brand(n.strip())["brand"] for n in args.brands.split(",") if resolve_brand(n.strip())]
    elif args.brand:
        targets = [resolve_brand(n)["brand"] for n in args.brand if resolve_brand(n)]
    else:
        targets = list(FAMILY)
    targets = [b for b in targets if b in FAMILY]

    new_records, resolved, attempts, failures, candidates, page_states, dup_conflicts = [], {}, [], [], [], [], []
    did_network = False
    bs = fetch = downloader = None
    try:
        if not args.offline:
            bs, fetch, downloader = _make_fetch()
        for brand in targets:
            if args.offline or fetch is None:
                failures.append({"brand": brand, "code": "OFFLINE_NO_FETCH"}); continue
            did_network = True
            print(f"[v6.5] {brand}", flush=True)
            if brand == "POCO":
                poco = [r for r in records if r["brand"] == "POCO" and r.get("image_status", "MODEL_IMAGE_MISSING") == "MODEL_IMAGE_MISSING"]
                if args.model:
                    poco = [r for r in poco if r["commercial_model"] == args.model]
                out = resolve_poco(poco, fetch, downloader, seen_shas, args.max_assets, args.region)
            else:
                out = discover_brand(brand, fetch, downloader, seen_shas, args.max_models, args.max_assets, args.region)
                new_records += out["new_records"]
            resolved.update(out["resolved"]); attempts += out["attempts"]; failures += out["failures"]
            candidates += out["candidates"]; page_states += out["page_states"]
            dup_conflicts += [f for f in out["failures"] if f.get("code") == "CROSS_MODEL_DUPLICATE"]
            print(f"          discovered={len(out['new_records'])} resolved={len(out['resolved'])}", flush=True)
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    # save resolved image bytes
    if not args.dry_run:
        for rid, res in resolved.items():
            saved = save_image(V63, res["primary"]["_data"], res["primary"]["format"], res["primary"]["image_sha256"])
            res["primary"] = {k: v for k, v in res["primary"].items() if k != "_data"}
            res["primary"].update(saved)

    rec = reconcile(records, new_records, resolved)
    import_preview = build_import_preview(rec["records"])
    inv = evaluate(rec["records"], rec["brand_reports"], dup_conflicts, import_preview, prev_validated,
                   apple_before, samsung_before, poco_ids_before, args.offline, did_network, True)

    if not inv["all_passed"]:
        print("[v6.5] INVARIANTS FAILED (no snapshot):", [i["invariant"] for i in inv["invariants"] if not i["passed"]]); return
    if args.dry_run:
        print(json.dumps({"discovered": len(new_records), "resolved": len(resolved), "invariants_all_passed": True}, ensure_ascii=False, indent=2)); return

    # append-only Xiaomi-family history (no cookies/tokens/session ids)
    append_jsonl(V63, "xiaomi_family_discovery_attempts.jsonl", attempts)
    append_jsonl(V63, "xiaomi_family_failures.jsonl", failures)
    append_jsonl(V63, "xiaomi_family_page_states.jsonl", page_states)
    append_jsonl(V63, "xiaomi_family_candidates.jsonl", candidates)
    append_jsonl(V63, "xiaomi_family_media_candidates.jsonl", [c for c in candidates])
    append_jsonl(V63, "xiaomi_family_duplicate_conflicts.jsonl", dup_conflicts)
    # atomic unified snapshot
    write_jsonl(V63, "canonical_devices.jsonl", rec["records"])
    write_jsonl(V63, "model_options.jsonl", rec["option_rows"])
    write_jsonl(V63, "colors.jsonl", rec["color_rows"])
    write_jsonl(V63, "storage_options.jsonl", rec["storage_rows"])
    write_jsonl(V63, "primary_images.jsonl", rec["primary_rows"])
    write_jsonl(V63, "additional_gallery_images.jsonl", read_jsonl(os.path.join(V63, "additional_gallery_images.jsonl")) + rec["gallery_rows"])
    write_jsonl(V63, "optional_part_numbers.jsonl", rec["sku_rows"])
    write_jsonl(V63, "review_required.jsonl", rec["review_rows"])
    write_jsonl(V63, "brand_reports.jsonl", rec["brand_reports"])
    prov = read_jsonl(os.path.join(V63, "source_provenance.jsonl")) + [{"brand": r["brand"], "commercial_model": r["commercial_model"], "official_source_url": r.get("official_source_url", ""), "source_type": "V6_5_SSR"} for r in new_records]
    write_jsonl(V63, "source_provenance.jsonl", prov)

    counts = {
        "canonical_devices": len(rec["records"]),
        "catalog_ready": sum(1 for r in rec["records"] if r["catalog_status"] == "CATALOG_READY"),
        "catalog_ready_with_optional_gaps": sum(1 for r in rec["records"] if r["catalog_status"] == "CATALOG_READY_WITH_OPTIONAL_GAPS"),
        "review_required": sum(1 for r in rec["records"] if r["catalog_status"] == "REVIEW_REQUIRED"),
        "validated_images": sum(1 for r in rec["records"] if r.get("image_status") == "MODEL_IMAGE_VALIDATED"),
        "auto_discovered_candidates": len(read_jsonl(os.path.join(V63, "auto_discovered_candidates.jsonl"))),
        "brands_registered": 15, "duplicate_conflicts": len(dup_conflicts),
        "xiaomi_discovered": sum(1 for r in new_records if r["brand"] == "Xiaomi"),
        "redmi_discovered": sum(1 for r in new_records if r["brand"] == "Redmi"),
        "human_approvals": 0, "actual_imports": 0, "invariants_all_passed": True,
        "governance": "research candidates only; official Xiaomi-family sources only; model-level media; no Dev DB writes",
    }
    write_json(V63, "collection_report.json", counts)
    write_json(V63, "aggregate_invariant_report.json", inv)
    write_json(V63, "import_preview.json", import_preview)
    write_json(V63, "xiaomi_family_report.json", {"targets": targets, "discovered": len(new_records), "resolved": len(resolved),
               "xiaomi": counts["xiaomi_discovered"], "redmi": counts["redmi_discovered"], "poco_resolved": sum(1 for k in resolved if k[0] == "POCO")})
    try:
        from v63.excel_builder import build
        build(V63)
    except Exception as e:
        print(f"[v6.5][warn] excel: {e}")

    print("\n" + json.dumps({"targets": targets, "xiaomi_discovered": counts["xiaomi_discovered"], "redmi_discovered": counts["redmi_discovered"],
          "resolved": len(resolved), "resolved_models": [f"{b}:{m}" for (b, m) in resolved], "review_required": counts["review_required"],
          "validated_images": counts["validated_images"], "canonical_devices": counts["canonical_devices"],
          "apple_unchanged": apple_before, "samsung_unchanged": samsung_before, "invariants_all_passed": True}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
