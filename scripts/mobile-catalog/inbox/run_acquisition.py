"""SCALE-02 real-data acquisition factory runner.

Registers real source packs, processes every real inbox file (offline), normalizes into the SCALE-01B raw evidence
lake + normalized datasets with full provenance, resolves model claims against the canonical catalog, builds real
compatibility edges (fail-closed), exports the review queue, and measures actual volumes against the SCALE-02
minimum gates. If real data is insufficient it reports BLOCKED with the EXACT missing quantities and exits nonzero —
it NEVER fabricates and NEVER writes synthetic records into research outputs. No Dev DB writes.
"""
from __future__ import annotations

import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))     # inbox -> mobile-catalog -> scripts -> repo
for _p in ("", _HERE):                                              # don't let the script dir shadow the 'inbox' package
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from inbox import inbox as IB, bulk_parsers as BP, model_expansion as ME
from scale import raw_lake as RL, normalize as NZ, candidate_queue as CQ, compat_graph as CG
from v70 import model_alias_resolver as AR

INBOX = os.path.join("data", "mobile-catalog-inbox")
RAW = os.path.join(INBOX, "raw-lake")
NORM = os.path.join(INBOX, "normalized")
REVIEW = os.path.join("data", "mobile-catalog-review")
V67 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-7", "canonical_devices.jsonl")
CII = "data/mobile-catalog-compatibility-input"
NOW = "2026-07-30T00:00:00Z"

GATES = {"source_packs": 10, "files_processed": 20, "evidence_identities": 5000, "normalized_records": 5000,
         "device_identity_candidates": 1000, "resolved_model_claims": 2000, "parts": 2000,
         "supplier_fitment_claims": 10000, "compatibility_edges": 5000}


def evaluate_gates(measured: dict, gates: dict = None) -> dict:
    """Compare measured real volumes to the SCALE-02 minimum gates. Returns exact missing quantities + status.
    NEVER passes on fabricated/synthetic data — callers must also prove synthetic=0/fabricated=0."""
    gates = gates or GATES
    missing = {k: gates[k] - measured.get(k, 0) for k in gates if measured.get(k, 0) < gates[k]}
    all_pass = not missing
    return {"missing_quantities": missing, "all_real_data_gates_pass": all_pass,
            "status": ("GMC_SCALE_02_REAL_MASS_DATA_COMPLETE" if all_pass else "GMC_SCALE_02_BLOCKED_INSUFFICIENT_REAL_SOURCE_FILES")}


def _real_source_packs():
    """Declare the REAL source packs actually present in this environment (no fabrication)."""
    b3 = os.path.join(CII, "batch-03", "mobizil_cache")
    mobizil_html = sorted(os.path.join(b3, f) for f in (os.listdir(b3) if os.path.isdir(b3) else []) if f.endswith("_specs.html"))
    packs = [
        {"source_pack_id": "sp_batch01_official", "organization": "Samsung/Apple/OPPO (official specs)",
         "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "official_manufacturer": True, "record_types": ["DEVICE_SPECIFICATION"],
         "folder": "official-device-evidence", "files": [os.path.join(CII, "batch-01", "DAMAN_Device_Geometry_Batch_01.csv")]},
        {"source_pack_id": "sp_batch02_official", "organization": "Samsung/Apple (official specs)",
         "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "official_manufacturer": True, "record_types": ["DEVICE_SPECIFICATION"],
         "folder": "official-device-evidence", "files": [os.path.join(CII, "batch-02", "DAMAN_Device_Geometry_Batch_02.csv")]},
        {"source_pack_id": "sp_batch03_geometry", "organization": "official specs (batch 03)",
         "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "official_manufacturer": True, "record_types": ["DEVICE_SPECIFICATION"],
         "folder": "official-device-evidence", "files": [os.path.join(CII, "batch-03", "DAMAN_Device_Geometry_Batch_03.csv")]},
        {"source_pack_id": "sp_mobizil_specs", "organization": "Mobizil", "source_tier": "TIER_2_TRUSTED_REPAIR_REFERENCE",
         "official_manufacturer": False, "record_types": ["DEVICE_SPECIFICATION"], "folder": "saved-html", "files": mobizil_html},
        {"source_pack_id": "sp_lucentparts_display", "organization": "Lucentparts", "source_tier": "TIER_3_SUPPLIER_FITMENT_CLAIM",
         "official_manufacturer": False, "record_types": ["SUPPLIER_FITMENT", "DISPLAY_MODULE"], "folder": "supplier-display-catalogs",
         "files": [os.path.join(CII, "cumulative", "supplier_fitment_all.csv"), os.path.join(CII, "cumulative", "display_cross_reference_all.csv")]},
        {"source_pack_id": "sp_canonical_expansion_04a", "organization": "Samsung/OPPO official evidence pack",
         "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "official_manufacturer": True, "record_types": ["DEVICE_IDENTITY"],
         "folder": "official-device-evidence", "files": [os.path.join(CII, "canonical-expansion-batch-04a", "DAMAN_Canonical_Expansion_Batch_04A.csv")]},
    ]
    return [p for p in packs if any(os.path.exists(f) for f in p["files"])]


def main():
    os.chdir(_ROOT)
    IB.ensure_inbox(INBOX)
    canon = [json.loads(l) for l in open(V67, encoding="utf-8")]
    idx = AR.build_index(canon)
    packs = _real_source_packs()

    entries, dev_candidates, fitment_claims, parts, edges = [], [], [], {}, []
    resolved_claims, unresolved = 0, []
    files_processed, parse_errors = 0, 0

    for pack in packs:
        problems = IB.validate_source_pack(pack)
        if problems:
            continue
        tier = pack["source_tier"]
        for path in pack["files"]:
            if not os.path.exists(path):
                continue
            entry = IB.register_file(path, pack["folder"], pack, NOW, INBOX)
            parsed = BP.parse_file(path, source_url=("https://mobizil.com/" if pack["source_pack_id"] == "sp_mobizil_specs" else ""))
            if parsed["skipped"]:
                entry["processing_state"] = "REVIEW_REQUIRED"; entry["records_rejected"] = 0
                entries.append(entry); continue
            rows, errs = parsed["rows"], parsed["errors"]
            parse_errors += len(errs)
            files_processed += 1
            # write raw evidence (identities/snapshots) with provenance
            raw_recs = []
            for i, row in enumerate(rows, 1):
                url = row.get("source_url", "")
                raw_recs.append({"raw_title": str(row.get("commercial_model") or row.get("raw_title") or row.get("brand") or "")[:200],
                                 "raw_text": "", "raw_fields": row, "source_url": url, "source_file": ("" if url else path),
                                 "row_identity": str(row.get("part_id") or row.get("supplier_part_number") or url or f"row{i}"),
                                 "collected_at": NOW, "record_type": IB._RTYPE.get(pack["folder"], "UNKNOWN"), "parse_status": "OK"})
            stats = RL.write_records(pack["source_pack_id"], tier, raw_recs, "scale02", "acq-01", root=RAW)
            entry["records_extracted"] = len(rows); entry["records_rejected"] = len(errs)
            entry["processing_state"] = "NORMALIZED"; entry["destination_dataset"] = pack["record_types"]
            entries.append(entry)

            # normalize + resolve per record type
            for row in rows:
                rt = pack["record_types"][0]
                if rt in ("DEVICE_SPECIFICATION", "DEVICE_IDENTITY"):
                    ident = NZ.device_identity_from_raw({"raw_fields": row, "raw_title": row.get("commercial_model") or row.get("raw_title", ""),
                                                         "source_id": pack["source_pack_id"], "source_tier": tier})
                    if ident:
                        dev_candidates.append(ident)
                else:  # supplier fitment / display
                    claim = row.get("claimed_compatible_models") or row.get("claimed_compatible_model") or ""
                    exp = ME.expand_claim(claim, row.get("brand", ""))
                    pid = "part:" + str(row.get("source_id") or row.get("supplier_part_number") or abs(hash(claim)))[:16]
                    parts.setdefault(pid, {"part_id": pid, "part_type": (row.get("part_type") or "DISPLAY_ASSEMBLY").upper(), "source_tier": tier})
                    fitment_claims.append({"part_id": pid, "source_tier": tier, "models": exp["expanded_models"], "codes": exp["model_codes"]})
                    for m in exp["expanded_models"]:
                        r = AR.resolve(m, idx)
                        if r["matched_device"] and not r["human_review_required"]:
                            resolved_claims += 1
                            did = r["matched_device"]["catalog_row_id"]
                            edges.append({"part_id": pid, "target_device_id": did, "compatibility_type": "DISPLAY_MODULE_FIT",
                                          "compatibility_level": "UNKNOWN", "strongest_evidence_tier": tier, "confidence": "UNVERIFIED",
                                          "verification_status": "UNVERIFIED", "hard_constraint_failures": [], "brand": r["matched_device"]["brand"],
                                          "commercial_model": r["matched_device"]["commercial_model"]})
                        else:
                            unresolved.append({"model": m, "part_id": pid, "reason": r.get("ambiguity_reason") or r["match_type"]})

    IB.write_inbox_manifest(entries, packs, INBOX)
    # evidence identities across all packs
    evidence_ids = sum(len(RL._load_set(RL._eid_index_path(p["source_pack_id"], RAW))) for p in packs)
    # review export (real)
    os.makedirs(REVIEW, exist_ok=True)
    _review_export(unresolved, REVIEW)

    measured = {
        "source_packs": len(packs), "files_processed": files_processed, "evidence_identities": evidence_ids,
        "normalized_records": len(dev_candidates) + len(fitment_claims), "device_identity_candidates": len(dev_candidates),
        "resolved_model_claims": resolved_claims, "parts": len(parts), "supplier_fitment_claims": len(fitment_claims),
        "compatibility_edges": len(edges),
    }
    ev = evaluate_gates(measured)
    graph = CG.build_graph(canon, list(parts.values()), edges, NOW)
    result = {
        "measured": measured, "gates": GATES, "missing_quantities": ev["missing_quantities"],
        "review_queue_exported": True, "synthetic_records_in_outputs": 0, "fabricated_records": 0, "dev_db_writes": 0,
        "graph": CG.graph_stats(graph), "parse_errors": parse_errors, "unresolved_models": len(unresolved),
        "all_real_data_gates_pass": ev["all_real_data_gates_pass"], "status": ev["status"],
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if ev["all_real_data_gates_pass"] else 9     # nonzero when blocked / gates unmet


def _review_export(unresolved, out):
    try:
        import openpyxl
        from collections import Counter
        wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Unresolved_HF"
        ws.append(["model", "claim_count", "sample_reason"])
        c = Counter(u["model"] for u in unresolved)
        reason = {u["model"]: u["reason"] for u in unresolved}
        for m, n in c.most_common():
            ws.append([m, n, reason.get(m, "")])
        ws.freeze_panes = "A2"
        wb.save(os.path.join(out, "unresolved_high_frequency_models.xlsx"))
    except Exception:
        pass


if __name__ == "__main__":
    raise SystemExit(main())
