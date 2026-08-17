"""Replay Batch 01 / 02 / 03 (Mobizil) / 04A (Lucentparts) + Canonical Expansion 04A through the SCALE-01 pipeline
and verify the verified baseline is preserved. Offline. Exits nonzero on any gate failure. No Dev DB writes.

Flow: ingest batch inputs into the raw lake (content-hash dedup) -> normalize a sample -> run the V7.0 compatibility
engine against the cumulative inputs -> build the scale compatibility graph -> assert baseline gates.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from scale import raw_lake, generic_importers as GI, compat_graph as CG

CUM = "data/mobile-catalog-compatibility-input/cumulative"
V70_OUT = "data/mobile-catalog-research/global-collector-v7-0"
V67 = "data/mobile-catalog-research/global-collector-v6-7"
RUN_TS = "2026-07-29T00:00:00Z"
RAW_ROOT = os.path.join("data", "mobile-catalog-raw")

BASELINE = {"canonical_devices": 263, "geometry_covered_devices": 52, "parts": 5, "supplier_claims": 5,
            "compatibility_edges": 8, "unknown_missing_data": 8, "verified_exact": 0, "verified_compatible": 0}


def _ingest_batches():
    stats = []
    feeds = [
        ("official_manufacturer_specs", "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", os.path.join(CUM, "device_geometry_all.csv"), "DEVICE_SPECIFICATION"),
        ("lucentparts", "TIER_3_SUPPLIER_FITMENT_CLAIM", os.path.join(CUM, "supplier_fitment_all.csv"), "SUPPLIER_FITMENT"),
        ("lucentparts", "TIER_3_SUPPLIER_FITMENT_CLAIM", os.path.join(CUM, "display_cross_reference_all.csv"), "DISPLAY_MODULE"),
    ]
    for sid, tier, path, rtype in feeds:
        if not os.path.exists(path):
            continue
        recs = GI.import_file(path, rtype, RUN_TS)["records"]
        stats.append(raw_lake.write_records(sid, tier, recs, parser_version="scale01", run_id="replay-01", root=RAW_ROOT))
    return stats


class ReplayError(RuntimeError):
    pass


def _file_hash(path):
    if not os.path.exists(path):
        return None
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def _run_v70(run_id: str, report_path: str = None):
    """Run the V7.0 engine and STRONGLY validate the produced report belongs to THIS run.
    Raises ReplayError (never reuses a stale report) on: nonzero child, missing report, unchanged report, or a
    collection_run_id that does not match this run."""
    report_path = report_path or os.path.join(_ROOT, V70_OUT, "collection_report.json")
    before_hash = _file_hash(report_path)
    before_mtime = os.path.getmtime(report_path) if os.path.exists(report_path) else None
    cmd = [sys.executable, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector", "v70", "run_compatibility_intelligence.py"),
           "--source-manifest", os.path.join(CUM, "source_manifest_all.json"),
           "--device-geometry-csv", os.path.join(CUM, "device_geometry_all.csv"),
           "--parts-csv", os.path.join(CUM, "parts_accessories_all.csv"),
           "--compatibility-csv", os.path.join(CUM, "supplier_fitment_all.csv"),
           "--offline", "--approval-pack", "--run-id", run_id]
    res = subprocess.run(cmd, cwd=_ROOT, capture_output=True, text=True, timeout=300)
    if res.returncode != 0:
        raise ReplayError(f"V7.0 child failed (returncode={res.returncode})\nSTDOUT:\n{res.stdout[-2000:]}\nSTDERR:\n{res.stderr[-2000:]}")
    if not os.path.exists(report_path):
        raise ReplayError("V7.0 produced no collection_report.json")
    after_mtime = os.path.getmtime(report_path)
    after_hash = _file_hash(report_path)
    report = json.load(open(report_path, encoding="utf-8"))
    if report.get("collection_run_id") != run_id:
        raise ReplayError(f"stale/foreign report: collection_run_id={report.get('collection_run_id')!r} != this run {run_id!r}")
    if before_mtime is not None and after_mtime == before_mtime and after_hash == before_hash:
        # unchanged content is only acceptable if the run_id marker proves it is genuinely THIS run's deterministic output
        raise ReplayError("report unchanged (mtime+hash) and cannot be proven to belong to this run")
    return report


def main():
    os.chdir(_ROOT)
    run_id = "replay-" + hashlib.sha1(os.urandom(16)).hexdigest()[:12]   # unique per invocation -> proves report ownership
    ingest = _ingest_batches()
    raw_total = raw_lake.counts(RAW_ROOT)
    # SCALE-01B: raw-lake index integrity is a hard gate — corrupt indexes block the replay (nonzero)
    corruption = {}
    for _sid in [i["source_id"] for i in ingest]:
        probs = raw_lake.verify_indexes(_sid, RAW_ROOT)
        if probs:
            corruption[_sid] = probs
    if corruption:
        print(json.dumps({"replay_blocked": True, "error": "raw_lake_index_corruption", "corruption": corruption}, ensure_ascii=False))
        return 8
    try:
        report = _run_v70(run_id)
    except ReplayError as e:
        print(json.dumps({"replay_blocked": True, "error": str(e)[:600], "run_id": run_id}, ensure_ascii=False))
        return 7
    devices = [json.loads(l) for l in open(os.path.join(V67, "canonical_devices.jsonl"), encoding="utf-8")]
    edges = [json.loads(l) for l in open(os.path.join(V70_OUT, "compatibility_edges.jsonl"), encoding="utf-8")]
    parts = [json.loads(l) for l in open(os.path.join(V70_OUT, "part_master.jsonl"), encoding="utf-8")] if os.path.exists(os.path.join(V70_OUT, "part_master.jsonl")) else []
    graph = CG.build_graph(devices, parts, edges, RUN_TS)

    gates, failures = {}, []
    def gate(name, actual, cmp, expected):
        ok = (actual == expected) if cmp == "==" else (actual >= expected)
        gates[name] = {"actual": actual, "op": cmp, "expected": expected, "pass": ok}
        if not ok:
            failures.append(name)
    gate("canonical_devices", report["canonical_devices"], "==", BASELINE["canonical_devices"])
    gate("geometry_covered_devices", report["geometry_covered_devices"], ">=", BASELINE["geometry_covered_devices"])
    gate("parts", report["parts"], ">=", BASELINE["parts"])
    gate("supplier_claims", report["supplier_claims"], ">=", BASELINE["supplier_claims"])
    gate("compatibility_edges", report["compatibility_edges"], ">=", BASELINE["compatibility_edges"])
    gate("unknown_missing_data", report["unknown_missing_data"], ">=", BASELINE["unknown_missing_data"])
    gate("verified_exact", report["verified_exact"], "==", 0)
    gate("verified_compatible", report["verified_compatible"], "==", 0)

    out = {"raw_ingest": ingest, "raw_lake_counts": raw_total, "graph": CG.graph_stats(graph),
           "gates": gates, "all_gates_pass": not failures, "failures": failures}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0 if not failures else 5


if __name__ == "__main__":
    raise SystemExit(main())
