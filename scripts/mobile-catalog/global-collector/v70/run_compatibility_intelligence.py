"""V7.0 Device Physical Compatibility Intelligence runner (BATCH, headless, unattended, offline-capable).

Loads V6.7 canonical identities (preserved), optional device-geometry / parts / supplier-fitment / workshop feeds
(each tied to a validated manifest source), builds the DEVICE MASTER + PART MASTER + COMPATIBILITY GRAPH, runs the
case / protector / display engines (display fail-closed), detects conflicts, builds reviewer queues + import preview,
enforces 40 invariants, and writes the unified snapshot + 27-sheet workbook + blank input templates. Succeeds with no
feed (honest: geometry coverage low, no fabricated edges). No prompts, no DB writes, append-only, idempotent.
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
sys.path.insert(0, os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(os.path.dirname(_HERE), "brands"))
sys.path.insert(0, os.path.dirname(_HERE))

from v66 import bulk_ingestion as BULK
from v66 import model_identity as MI
from v70 import evidence_engine as EV
from v70 import measurement_units as U
from v70 import geometry_normalizer as GN
from v70 import physical_schema as PS
from v70 import device_geometry as DG
from v70 import accessory_master as AM
from v70 import supplier_fitment_importer as SFI
from v70 import compatibility_claim_parser as CP
from v70 import model_alias_resolver as AR
from v70 import compatibility_graph as CG
from v70 import workshop_verification as WV
from v70 import conflict_engine as CE
from v70 import review_queue_builder as RQ
from v70 import import_preview as IP
from v70 import invariant_engine as INV
from v70.output_writer import write_jsonl, write_json, append_jsonl, read_jsonl

V67 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-7")
V70 = os.path.join("data", "mobile-catalog-research", "global-collector-v7-0")
_SECRET_RE = ("cookie=", "token=", "sessionid=", "session_id=", "authorization=", "password=", "secret=")
RUN_TS = "2026-07-28T00:00:00Z"   # fixed stamp -> idempotent edge metadata (edge_ids are content hashes)


def _load_manifest(path: str) -> list:
    if not path or not os.path.isfile(path):
        return []
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return []
    if isinstance(data, dict):
        data = data.get("sources") or data.get("source_registry") or []
    return data if isinstance(data, list) else []


def _validate_manifest(decls: list) -> dict:
    valid, invalid, by_id = [], [], {}
    for d in decls:
        reasons = []
        for f in ("source_id", "source_name", "source_tier", "imported_at"):
            if not str(d.get(f, "")).strip():
                reasons.append(f"missing:{f}")
        if d.get("source_tier") not in EV.ALL_TIERS:
            reasons.append("tier_not_recognized")
        if not (str(d.get("source_url", "")).strip() or str(d.get("source_file", "")).strip()):
            reasons.append("no_stable_source_url_or_file")
        blob = " ".join(str(d.get(k, "")) for k in ("source_url", "source_file", "notes")).lower()
        if any(s in blob for s in _SECRET_RE):
            reasons.append("secret_in_source_identity")
        if d.get("official_manufacturer") and d.get("source_tier") != EV.TIER_1:
            reasons.append("official_manufacturer_requires_tier1")
        if reasons:
            invalid.append({"source_id": d.get("source_id", ""), "reasons": reasons})
        else:
            nd = dict(d); valid.append(nd); by_id[nd["source_id"]] = nd
    return {"valid": valid, "invalid": invalid, "by_id": by_id}


def _key(brand, model):
    return (brand.strip().lower(), MI.key_slug(brand, model), (MI.extract_variant(model) or "base").lower())


def _rows(args, prefix):
    files = [getattr(args, f"{prefix}_{ext}") for ext in ("json", "jsonl", "csv", "xlsx")]
    rows = []
    for p in files:
        if p:
            rows += BULK.load_file(p)
    return rows


def main():
    ap = argparse.ArgumentParser()
    for cat in ("device_geometry", "parts", "compatibility", "workshop_verification"):
        for ext in ("json", "jsonl", "csv", "xlsx"):
            ap.add_argument(f"--{cat.replace('_', '-')}-{ext}", dest=f"{cat}_{ext}", default="")
    ap.add_argument("--input-directory", dest="input_directory", default="")
    ap.add_argument("--source-manifest", dest="manifest", default="")
    ap.add_argument("--column-mapping", dest="mapping", default="")
    ap.add_argument("--offline", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--approval-pack", dest="approval_pack", action="store_true")
    ap.add_argument("--rebuild-excel", dest="rebuild_excel", action="store_true")
    ap.add_argument("--templates", action="store_true")
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--run-id", dest="run_id", default="")   # stamped into the report so a caller can prove ownership
    args = ap.parse_args()

    os.makedirs(V70, exist_ok=True)
    if args.rebuild_excel:
        from v70.excel_builder import build
        print(build(V70)); return
    if args.templates:
        from v70.excel_builder import build_templates
        print("\n".join(build_templates(V70))); return

    devices = read_jsonl(os.path.join(V67, "canonical_devices.jsonl"))
    if not devices:
        print(json.dumps({"error": "V6.7 canonical_devices.jsonl not found"})); return
    v66_before = {(d["brand"], d["commercial_model"]) for d in devices}
    apple_before = sum(1 for d in devices if d["brand"] == "Apple")
    samsung_before = sum(1 for d in devices if d["brand"] == "Samsung")
    poco_before = {d["commercial_model"] for d in devices if d["brand"] == "POCO"}

    th = U.load_thresholds(os.path.join(V70, "compatibility_thresholds.json"))
    override = CP.load_override(args.mapping)
    manifest = _validate_manifest(_load_manifest(args.manifest)) if args.manifest else None

    attempts, failures = [], []
    geometry_rows, parts, claims, workshops, geometry_review = [], [], [], [], []
    device_index = AR.build_index(devices)

    def _src_for(sid):
        if manifest and sid in manifest["by_id"]:
            return manifest["by_id"][sid]
        return None

    # ---- device geometry feeds (Tier 1/2 references) ----
    for raw in _rows(args, "device_geometry"):
        sid = str(raw.get("source_id", "")).strip()
        decl = _src_for(sid)
        if manifest is not None and not decl:
            failures.append({"source_id": sid or "(unspecified)", "code": "NO_MANIFEST_MATCH", "kind": "device_geometry"}); continue
        tier = (decl or {}).get("source_tier", EV.TIER_2)
        url = (decl or {}).get("source_url") or (decl or {}).get("source_file", "")
        brand, model = raw.get("brand"), raw.get("commercial_model") or raw.get("model")
        if not brand or not model:
            failures.append({"source_id": sid, "code": "GEOMETRY_ROW_NO_IDENTITY"}); continue
        # geometry attaches ONLY to an exact canonical match; a not-exactly-matched model goes to review, never merged
        res = AR.resolve(str(model), device_index, str(brand))
        matched = res["matched_device"] if res["match_type"] in (AR.EXACT_IDENTITY, AR.MODEL_CODE_EXACT) and not res["human_review_required"] else None
        if not matched:
            rec = {k: v for k, v in res.items() if k != "matched_device"}
            rec.update({"source_id": sid, "brand": brand, "input_model": model, "reason": res["ambiguity_reason"] or "no_exact_canonical_match"})
            geometry_review.append(rec)
            failures.append({"source_id": sid, "code": "GEOMETRY_UNMATCHED_TO_REVIEW", "brand": brand, "model": model, "reason": rec["reason"]})
            continue
        norm = GN.normalize_geometry({k: v for k, v in raw.items() if k not in ("brand", "commercial_model", "model", "source_id")}, tier, url, source_id=sid)
        norm["_key"] = _key(matched["brand"], matched["commercial_model"])
        geometry_rows.append(norm)
    if geometry_rows:
        attempts.append({"kind": "device_geometry", "rows": len(geometry_rows)})

    # ---- parts + supplier fitment feeds ----
    for prefix, kind in (("parts", "PART_FEED"), ("compatibility", "FITMENT_FEED")):
        rows_by_src = {}
        for raw in _rows(args, prefix):
            rows_by_src.setdefault(str(raw.get("source_id", "")).strip(), []).append(raw)
        for sid, srows in rows_by_src.items():
            decl = _src_for(sid)
            if manifest is not None and not decl:
                failures.append({"source_id": sid or "(unspecified)", "code": "NO_MANIFEST_MATCH", "kind": kind, "rows": len(srows)}); continue
            decl = decl or {"source_id": sid or "adhoc", "source_tier": EV.TIER_3, "source_url": ""}
            out = SFI.import_parts(srows, decl, override)
            parts += out["parts"]; claims += out["claims"]; failures += out["failures"]
            attempts.append({"source_id": decl["source_id"], "source_tier": decl["source_tier"], "kind": kind, "parts": len(out["parts"])})

    # ---- workshop verification feeds ----
    for raw in _rows(args, "workshop_verification"):
        try:
            workshops.append(WV.normalize(CP.resolve_row(raw, override) if False else raw))
        except Exception as e:
            failures.append({"code": "WORKSHOP_ROW_ERROR", "detail": str(e)[:160]})
    if workshops:
        attempts.append({"kind": "workshop", "rows": len(workshops)})

    # ---- build device master + geometry ----
    master = DG.build_master(devices, geometry_rows)
    geometry = master["geometry"]

    # workshop-by-pair (resolve target_device -> device_id)
    workshop_by_pair = {}
    for w in workshops:
        res = AR.resolve(w.get("target_device", ""), device_index)
        if res["matched_device"] and not res["human_review_required"]:
            did = DG.device_id(res["matched_device"])
            workshop_by_pair.setdefault((w.get("part_id", ""), did), []).append(w)

    # ---- compatibility graph ----
    graph = CG.build_edges(parts, device_index, geometry, workshop_by_pair, th, RUN_TS)
    edges = graph["edges"]

    # ---- conflicts ----
    conflicts = []
    for e in edges:
        c = CE.supplier_claim_vs_geometry(e)
        if c:
            conflicts.append(c)
        ws = workshop_by_pair.get((e["part_id"], e["target_device_id"]), [])
        for w in ws:
            wc = CE.workshop_vs_claim(e, w.get("status", ""))
            if wc:
                conflicts.append(wc)
    conflicts += CE.part_number_multi_geometry(parts)
    conflicts += CE.flex_connector_contradiction(parts)
    conflicts += CE.duplicate_sku_incompatible(edges)

    # ---- review queues + preview ----
    workshop_pending = [RQ.review_row(e) for e in edges if e["verification_status"] in ("", "UNVERIFIED", "UNREVIEWED", "NEEDS_REPEAT_TEST") and e["compatibility_type"] == "DISPLAY_MODULE_FIT"]
    queues = RQ.build(edges, conflicts, workshop_pending)
    accessories = AM.accessory_view(parts)
    import_preview = IP.build_import_preview(edges, geometry_updates=sum(1 for g in geometry.values() if g["values"]),
                                             part_candidates=len(parts), accessory_candidates=len(accessories),
                                             workshop_candidates=len(workshops), conflicts=len(conflicts))

    inv = INV.evaluate(devices=devices, geometry=geometry, parts=parts, edges=edges, conflicts=conflicts,
                       resolutions=graph["resolutions"], workshops=workshops, import_preview=import_preview,
                       v66_before=v66_before, apple_before=apple_before, samsung_before=samsung_before,
                       poco_before=poco_before, offline=args.offline, did_network=False, dry_run=args.dry_run, wrote=False)
    if not inv["all_passed"]:
        print("[v7.0] INVARIANTS FAILED (no snapshot):", [i["invariant"] for i in inv["invariants"] if not i["passed"]]); return

    by_level = Counter(e["compatibility_level"] for e in edges)
    report = {
        "canonical_devices": len(devices), "brands": len({d["brand"] for d in devices}),
        "geometry_covered_devices": sum(1 for g in geometry.values() if g["values"]),
        "parts": len(parts), "accessories": len(accessories), "supplier_claims": len(claims),
        "compatibility_edges": len(edges),
        "verified_exact": by_level.get("VERIFIED_EXACT", 0), "verified_compatible": by_level.get("VERIFIED_COMPATIBLE", 0),
        "likely_compatible": by_level.get("LIKELY_COMPATIBLE", 0),
        "partial_or_modification": by_level.get("PARTIAL_FIT", 0) + by_level.get("MODIFICATION_REQUIRED", 0),
        "not_compatible": by_level.get("NOT_COMPATIBLE", 0), "unknown_missing_data": by_level.get("UNKNOWN", 0),
        "conflicts": len(conflicts), "workshop_verifications": len(workshops), "workshop_pending": len(workshop_pending),
        "missing_geometry_devices": len(master["missing_geometry"]), "missing_display_data_devices": len(master["missing_display"]),
        "geometry_unmatched_to_review": len(geometry_review),
        "source_success": len(attempts), "source_failure": len(failures),
        "human_approvals": 0, "actual_imports": 0, "invariants_all_passed": True,
        "collection_run_id": args.run_id,
        "governance": "research/review/import-preview only; display fail-closed; no fabrication; no Dev DB writes",
    }

    if args.dry_run:
        print(json.dumps(report, ensure_ascii=False, indent=2)); return

    # ---- write outputs (atomic snapshot + append-only history) ----
    append_jsonl(V70, "source_attempts.jsonl", attempts)
    append_jsonl(V70, "source_failures.jsonl", failures)
    write_jsonl(V70, "canonical_devices.jsonl", devices)
    write_jsonl(V70, "device_geometry.jsonl", [{"device_id": k, "brand": g["brand"], "commercial_model": g["commercial_model"], "variant": g["variant"], "values": g["values"]} for k, g in geometry.items()])
    write_jsonl(V70, "device_aliases.jsonl", graph["resolutions"] + geometry_review)
    write_jsonl(V70, "geometry_review.jsonl", geometry_review)
    write_jsonl(V70, "part_master.jsonl", parts)
    write_jsonl(V70, "accessory_master.jsonl", accessories)
    write_jsonl(V70, "supplier_fitment_claims.jsonl", claims)
    write_jsonl(V70, "compatibility_edges.jsonl", edges)
    write_jsonl(V70, "case_compatibility.jsonl", [e for e in edges if e["compatibility_type"] == "CASE_FIT"])
    write_jsonl(V70, "protector_compatibility.jsonl", [e for e in edges if e["compatibility_type"] == "SCREEN_PROTECTOR_FIT"])
    write_jsonl(V70, "display_module_compatibility.jsonl", [e for e in edges if e["compatibility_type"] == "DISPLAY_MODULE_FIT"])
    write_jsonl(V70, "workshop_verifications.jsonl", workshops)
    write_jsonl(V70, "field_provenance.jsonl",
                [{"entity": "part", "id": p["part_id"], "field": f, "value": _short(pv.get("value")), "source_id": pv.get("source_id", ""), "source_url": pv.get("source_url", ""), "source_tier": pv.get("source_tier"), "confidence": pv.get("confidence")} for p in parts for f, pv in p.get("field_provenance", {}).items()] +
                [{"entity": "device_geometry", "id": k, "field": f, "value": _short((pv or {}).get("value")), "source_id": (pv or {}).get("source_id", ""), "source_url": (pv or {}).get("source_url", ""), "source_tier": (pv or {}).get("source_tier"), "confidence": (pv or {}).get("confidence")} for k, g in geometry.items() for f, pv in g.get("provenance", {}).items()])
    write_jsonl(V70, "compatibility_evidence.jsonl", [{"part_id": e["part_id"], "target_device_id": e["target_device_id"], **s} for e in edges for s in e.get("evidence_sources", [])])
    write_jsonl(V70, "compatibility_conflicts.jsonl", conflicts)
    write_jsonl(V70, "missing_geometry.jsonl", master["missing_geometry"])
    write_jsonl(V70, "missing_display_technical_data.jsonl", master["missing_display"])
    write_jsonl(V70, "review_verified_exact.jsonl", queues["verified_exact"])
    write_jsonl(V70, "review_verified_compatible.jsonl", queues["verified_compatible"])
    write_jsonl(V70, "review_likely_compatible.jsonl", queues["likely_compatible"])
    write_jsonl(V70, "review_partial_or_modification.jsonl", queues["partial_or_modification"])
    write_jsonl(V70, "review_not_compatible.jsonl", queues["not_compatible"])
    write_jsonl(V70, "review_unknown.jsonl", queues["unknown_missing_data"])
    write_jsonl(V70, "review_conflicts.jsonl", conflicts)
    write_jsonl(V70, "review_workshop_pending.jsonl", workshop_pending)
    write_json(V70, "collection_report.json", report)
    write_json(V70, "aggregate_invariant_report.json", inv)
    write_json(V70, "import_preview.json", import_preview)

    from v70.excel_builder import build, build_templates
    try:
        build(V70)
    except Exception as e:
        print(f"[v7.0][warn] excel: {e}")
    try:
        build_templates(V70)
    except Exception as e:
        print(f"[v7.0][warn] templates: {e}")

    print("\n" + json.dumps(report, ensure_ascii=False, indent=2))


def _short(v):
    if isinstance(v, (list, tuple)):
        return "; ".join(str(x) for x in v)[:200]
    return str(v)[:200]


if __name__ == "__main__":
    main()
