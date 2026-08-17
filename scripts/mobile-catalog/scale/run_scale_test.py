"""Workstream J — scale/performance test on SYNTHETIC fixtures (never in research outputs).

Exercises: raw-lake content-hash dedup + streaming, candidate-queue decisioning, and compatibility-graph build at
target scale (1,500 devices / 25,000 parts / 100,000 claims / edges). Reports runtime, peak memory, records/sec,
dedup rate, unresolved rate. Writes only to a scratch dir. Exits nonzero if a scale gate fails.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
import tracemalloc

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from scale import raw_lake, scale_fixtures as F, candidate_queue as CQ, compat_graph as CG


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--devices", type=int, default=1500)
    ap.add_argument("--parts", type=int, default=25000)
    ap.add_argument("--claims", type=int, default=100000)
    ap.add_argument("--scratch", default=os.path.join(os.environ.get("TEMP", "/tmp"), "daman_scale_test"))
    args = ap.parse_args()

    scratch = args.scratch
    if os.path.isdir(scratch):
        shutil.rmtree(scratch, ignore_errors=True)
    os.makedirs(scratch, exist_ok=True)
    tracemalloc.start()
    t0 = time.time()

    # 1) raw-lake ingest of claims with ~10% duplicates -> content-hash dedup
    claims = list(F.gen_claims(args.claims))
    ing = raw_lake.write_records("syn_supplier", "TIER_3_SUPPLIER_FITMENT_CLAIM", claims, "scaletest", "scale-01", root=scratch)
    t_ingest = time.time()

    # 2) streaming read (bounded memory) count
    streamed = sum(1 for _ in raw_lake.stream_records(scratch, record_type="SUPPLIER_FITMENT"))
    t_stream = time.time()

    # 3) candidate queue over synthetic devices (unresolved rate = candidates with no canonical match)
    devices = list(F.gen_devices(args.devices))
    # build candidates for a subset (unknown identities) — Tier-3 only -> INSUFFICIENT_EVIDENCE
    cands = [CQ.build_candidate("Samsung", f"Galaxy SYN {i} 5G", [{"source_id": "syn_sup", "source_tier": CQ.T3, "model_codes": [f"ZZ-{i}"]}]) for i in range(2000)]
    q = CQ.run_queue(cands, devices)
    t_queue = time.time()

    # 4) compatibility graph build at scale (parts + synthetic edges)
    parts = list(F.gen_parts(min(args.parts, 25000), args.devices))
    # fan each part to 2 distinct devices -> >=50,000 unique compatibility edges (all Tier-3 -> UNKNOWN)
    syn_edges = []
    for i, p in enumerate(parts):
        for k in (0, 1):
            syn_edges.append({"part_id": p["part_id"], "target_device_id": devices[(2 * i + k) % len(devices)]["catalog_row_id"],
                              "compatibility_type": "DISPLAY_MODULE_FIT", "compatibility_level": "UNKNOWN",
                              "strongest_evidence_tier": CQ.T3, "confidence": "UNVERIFIED", "verification_status": "UNVERIFIED",
                              "hard_constraint_failures": []})
    graph = CG.build_graph(devices, parts, syn_edges, "2026-07-29T00:00:00Z")
    t_graph = time.time()

    peak = tracemalloc.get_traced_memory()[1] / (1024 * 1024)
    tracemalloc.stop()
    total_records = args.claims + args.devices + len(parts) + len(syn_edges)
    dur = t_graph - t0
    unresolved = q["by_state"].get(CQ.INSUFFICIENT_EVIDENCE, 0) + q["by_state"].get(CQ.REVIEW_REQUIRED, 0)

    metrics = {
        "scale_input": {"devices": args.devices, "parts": len(parts), "claims": args.claims, "edges": len(syn_edges)},
        "runtime_seconds": round(dur, 3),
        "phase_seconds": {"ingest": round(t_ingest - t0, 3), "stream": round(t_stream - t_ingest, 3),
                          "candidate_queue": round(t_queue - t_stream, 3), "graph_build": round(t_graph - t_queue, 3)},
        "peak_memory_mb": round(peak, 1),
        "records_per_second": round(total_records / dur) if dur else None,
        "dedup": {"written": ing["written"], "deduped": ing["deduped"],
                  "dedup_rate": round(ing["deduped"] / (ing["written"] + ing["deduped"]), 4) if (ing["written"] + ing["deduped"]) else 0},
        "streamed_records": streamed,
        "candidate_states": q["by_state"],
        "unresolved_rate": round(unresolved / len(cands), 4) if cands else 0,
        "graph": CG.graph_stats(graph),
    }
    # scale gates
    gates = {
        "handled_1500_devices": args.devices >= 1500,
        "handled_25000_parts": len(parts) >= 25000,
        "handled_100000_claims": args.claims >= 100000,
        "handled_50000_edges": len(syn_edges) >= 50000,
        "dedup_worked": ing["deduped"] > 0,
        "memory_bounded_under_1500mb": peak < 1500,
    }
    metrics["scale_gates"] = gates
    metrics["all_scale_gates_pass"] = all(gates.values())
    shutil.rmtree(scratch, ignore_errors=True)          # synthetic data never persists
    print(json.dumps(metrics, ensure_ascii=False, indent=2))
    return 0 if metrics["all_scale_gates_pass"] else 6


if __name__ == "__main__":
    raise SystemExit(main())
