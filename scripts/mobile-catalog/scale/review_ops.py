"""Workstream H — human review operations. Exports prioritized review workbooks (xlsx) so reviewers inspect only
conflicts / ambiguous / high-value cases, not every normal record. Runtime output (gitignored)."""
from __future__ import annotations

import json
import os

OUT = os.path.join("data", "mobile-catalog-review")
V70 = os.path.join("data", "mobile-catalog-research", "global-collector-v7-0")


def _read(p):
    return [json.loads(l) for l in open(p, encoding="utf-8")] if os.path.exists(p) else []


def _sheet(wb, title, header, rows):
    ws = wb.create_sheet(title[:31]) if wb.sheetnames != ["Sheet"] else wb.active
    ws.title = title[:31]
    from openpyxl.utils import get_column_letter
    ws.append(header)
    for r in rows:
        ws.append([r.get(h) if isinstance(r, dict) else r[i] for i, h in enumerate(header)])
    ws.freeze_panes = "A2"
    if header:
        ws.auto_filter.ref = f"A1:{get_column_letter(len(header))}{max(1, ws.max_row)}"
    return ws


def build(candidates_by_state: dict = None, out=OUT):
    import openpyxl
    os.makedirs(out, exist_ok=True)
    edges = _read(os.path.join(V70, "compatibility_edges.jsonl"))
    aliases = _read(os.path.join(V70, "device_aliases.jsonl"))
    conflicts = _read(os.path.join(V70, "compatibility_conflicts.jsonl"))
    written = []

    def wb1(fname, title, header, rows):
        wb = openpyxl.Workbook(); _sheet(wb, title, header, rows); p = os.path.join(out, fname); wb.save(p); written.append(fname)

    unresolved = [{"input_name": a["input_name"], "match_type": a.get("match_type"), "reason": a.get("ambiguity_reason")}
                  for a in aliases if a.get("human_review_required")]
    wb1("unresolved_supplier_models.xlsx", "Unresolved", ["input_name", "match_type", "reason"], unresolved)

    hv = [{"part_id": e["part_id"], "brand": e.get("brand"), "commercial_model": e.get("commercial_model"),
           "type": e["compatibility_type"], "level": e["compatibility_level"], "tier": e.get("strongest_evidence_tier")}
          for e in edges if e["compatibility_level"] == "UNKNOWN"]
    wb1("high_value_unknown_edges.xlsx", "Unknown_Edges", ["part_id", "brand", "commercial_model", "type", "level", "tier"], hv)

    wb1("compatibility_conflicts_review.xlsx", "Conflicts", ["type", "detail"],
        [{"type": c.get("type"), "detail": json.dumps(c, ensure_ascii=False)[:180]} for c in conflicts])

    cbs = candidates_by_state or {}
    wb1("canonical_candidates_review.xlsx", "Candidates", ["state", "count"],
        [{"state": k, "count": v} for k, v in cbs.items()])
    wb1("identity_conflicts_review.xlsx", "Identity_Conflicts", ["brand", "commercial_model", "reason"],
        [{"brand": c.get("brand"), "commercial_model": c.get("commercial_model"), "reason": c.get("reason")}
         for c in (cbs.get("_records", []) if isinstance(cbs.get("_records"), list) else []) if c.get("state") in ("REVIEW_REQUIRED", "REJECTED_CONFLICT")])
    wb1("model_code_collisions_review.xlsx", "Code_Collisions", ["brand", "commercial_model", "reason"],
        [{"brand": c.get("brand"), "commercial_model": c.get("commercial_model"), "reason": c.get("reason")}
         for c in (cbs.get("_records", []) if isinstance(cbs.get("_records"), list) else []) if "model_code" in (c.get("reason") or "")])
    return {"written": written, "out": out}
