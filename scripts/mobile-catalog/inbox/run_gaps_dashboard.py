"""Generate the SCALE-02 current-gaps dashboard (runtime JSON, gitignored) and scaffold the source-discovery queue.

Shows current real quantities vs the minimum gates, exact missing quantities, estimated source packs required,
estimated average rows per pack, and the highest-impact category to prioritize. No fabrication, no Dev DB writes.
"""
from __future__ import annotations

import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
from inbox import run_acquisition as RA

OUT = os.path.join("data", "mobile-catalog-source-acquisition")
QUEUE_FILES = ("candidate_sources.jsonl", "contacted_sources.jsonl", "received_packs.jsonl",
               "rejected_sources.jsonl", "source_followups.jsonl")
# current verified baseline (from the SCALE-02 acquisition run; overridable)
BASELINE = {"source_packs": 6, "files_processed": 47, "evidence_identities": 67, "normalized_records": 113,
            "device_identity_candidates": 103, "resolved_model_claims": 16, "parts": 3,
            "supplier_fitment_claims": 10, "compatibility_edges": 16}
_AVG_ROWS_PER_PACK = 1200            # planning estimate for a real supplier catalog pack


def scaffold_queue(out=OUT):
    os.makedirs(out, exist_ok=True)
    for fn in QUEUE_FILES:
        p = os.path.join(out, fn)
        if not os.path.exists(p):
            open(p, "a", encoding="utf-8").close()      # create empty runtime queue files (never overwrite existing)
    return out


def build(measured=None, out=OUT):
    measured = measured or dict(BASELINE)
    ev = RA.evaluate_gates(measured)
    missing = ev["missing_quantities"]
    # planning: packs needed to close the largest claim/edge gaps at the planning row-yield estimate
    claim_gap = missing.get("supplier_fitment_claims", 0)
    packs_for_claims = -(-claim_gap // _AVG_ROWS_PER_PACK) if claim_gap else 0   # ceil
    impact = max(missing, key=missing.get) if missing else None
    dashboard = {
        "current_real_quantities": measured, "minimum_gates": RA.GATES, "exact_missing_quantities": missing,
        "estimated_source_packs_required": max(missing.get("source_packs", 0), packs_for_claims),
        "estimated_average_rows_per_pack": _AVG_ROWS_PER_PACK,
        "highest_impact_category": "hydrogel_and_protector_templates (one template references many devices -> fastest claim+edge growth)",
        "highest_missing_gate": impact, "status": ev["status"], "all_real_data_gates_pass": ev["all_real_data_gates_pass"],
    }
    scaffold_queue(out)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "gaps_dashboard.json"), "w", encoding="utf-8") as f:
        json.dump(dashboard, f, ensure_ascii=False, indent=2)
    return dashboard


def main():
    os.chdir(_ROOT)
    d = build()
    print(json.dumps(d, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
