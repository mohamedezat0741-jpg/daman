"""V6.7 supplier-feed mapper — turn raw feed rows (any supported layout) into normalized V6.6 source records,
using the flexible column-alias registry and a validated manifest source declaration.

Each feed is tied to a declared source (source_id -> tier/name/url). Rows with no identifiable brand+model are
dropped to failures (isolated), never raised.
"""
from __future__ import annotations

from v66 import source_adapter as SA
from v67 import column_alias_registry as CA


def map_feed(rows: list, source_decl: dict, region_default: str = "global", column_override: dict | None = None) -> dict:
    """Return {records: [...], failures: [...], attempted: N}. `source_decl` is a validated manifest entry."""
    records, failures = [], []
    sid = source_decl.get("source_id", "unknown")
    stype = source_decl.get("source_type", "FEED")
    tier = source_decl.get("source_tier", "")
    ts = source_decl.get("imported_at", "")
    url = source_decl.get("source_url") or source_decl.get("source_file") or ""
    for i, raw in enumerate(rows or []):
        try:
            mapped = CA.resolve_row(raw, column_override)
            meta = mapped.pop("source_metadata", None)
            rec = SA.normalize_record(sid, stype, tier, ts, url, mapped, mapped.get("region") or region_default)
            if not rec:
                failures.append({"source_id": sid, "code": "UNIDENTIFIABLE_ROW", "row_index": i}); continue
            if meta:
                rec["source_metadata"] = meta         # retained, never discarded
            records.append(rec)
        except Exception as e:
            failures.append({"source_id": sid, "code": "ROW_MAP_ERROR", "row_index": i, "detail": str(e)[:160]})
    return {"records": records, "failures": failures, "attempted": len(rows or [])}
