"""Materialize the SCALE-02B supplier discovery queue into the gitignored runtime store and validate it.

Writes data/mobile-catalog-source-acquisition/candidate_sources.jsonl from the tracked, attributable discovery seed,
scaffolds the other runtime pack-tracking queues, and validates every record fail-closed. No external message is ever
sent. No Dev DB writes.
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
from inbox import discovery_seed as DS, queue_model as QM

OUT = os.path.join("data", "mobile-catalog-source-acquisition")
TRACKING_FILES = ("contacted_sources.jsonl", "received_packs.jsonl", "rejected_sources.jsonl", "source_followups.jsonl")


def build(out=OUT):
    os.makedirs(out, exist_ok=True)
    records = DS.build_records()
    report = QM.validate_queue(records)
    if report["invalid"]:
        # fail-closed: never write a queue containing unattributable / malformed candidates
        return {"written": 0, "validation": report, "status": "REJECTED_INVALID_CANDIDATES"}
    with open(os.path.join(out, "candidate_sources.jsonl"), "w", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    for fn in TRACKING_FILES:
        p = os.path.join(out, fn)
        if not os.path.exists(p):
            open(p, "a", encoding="utf-8").close()          # scaffold, never overwrite
    by_cat = {}
    for r in records:
        by_cat[r["source_category"]] = by_cat.get(r["source_category"], 0) + 1
    return {"written": len(records), "by_category": by_cat, "validation_invalid": report["invalid"],
            "status": "OK", "note": "runtime queue is gitignored; contacts empty until publicly sourced"}


def main():
    os.chdir(_ROOT)
    r = build()
    print(json.dumps(r, ensure_ascii=False, indent=2))
    return 0 if r["status"] == "OK" else 9


if __name__ == "__main__":
    raise SystemExit(main())
