"""Deterministically migrate the raw evidence lake to the SCALE-01B three-identifier model and verify index health.

For every source in the lake: rebuild the four indexes from existing records, mark (never delete) redundant
timestamp-only historical instances, and produce a migration report. Then verify index integrity. Idempotent.
Exits nonzero if any index is corrupt. No Dev DB writes.
"""
from __future__ import annotations

import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
from scale import raw_lake as RL


def _sources(root):
    if not os.path.isdir(root):
        return []
    return sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d)))


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    verify_only = "--verify-only" in argv               # verify existing indexes WITHOUT rebuilding (self-healing off)
    pos = [a for a in argv if not a.startswith("--")]
    root = pos[0] if pos else RL.RAW_ROOT
    root = root if os.path.isabs(root) else os.path.join(_ROOT, root)
    reports, corruption = [], {}
    for sid in _sources(root):
        if not verify_only:
            reports.append(RL.migrate(sid, root))       # deterministic rebuild (self-heals) unless verify-only
        problems = RL.verify_indexes(sid, root)
        if problems:
            corruption[sid] = problems
    try:
        root_disp = os.path.relpath(root, _ROOT)
    except ValueError:                                   # different drive (e.g. temp dir in tests) -> show absolute
        root_disp = root
    out = {"root": root_disp, "sources": len(reports), "migration_reports": reports,
           "index_corruption": corruption, "healthy": not corruption}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0 if not corruption else 8


if __name__ == "__main__":
    raise SystemExit(main())
