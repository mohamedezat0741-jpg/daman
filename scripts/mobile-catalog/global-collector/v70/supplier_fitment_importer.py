"""V7.0 supplier-fitment importer — ingest supplier fitment / part feeds (any layout) into normalized part records +
raw fitment-claim rows. Uses the flexible claim parser; unknown columns retained; failures isolated per row.
"""
from __future__ import annotations

from v70 import compatibility_claim_parser as CP
from v70 import part_master as PM


def import_parts(rows: list, source_decl: dict, override: dict | None = None) -> dict:
    """Return {parts, claims, failures}. `source_decl` is a validated manifest entry (tier/id/url)."""
    parts, claims, failures = [], [], []
    tier = source_decl.get("source_tier", "")
    sid = source_decl.get("source_id", "unknown")
    url = source_decl.get("source_url") or source_decl.get("source_file") or ""
    for i, raw in enumerate(rows or []):
        try:
            mapped = CP.resolve_row(raw, override)
            mapped.setdefault("source_id", sid)
            claimed = CP.expand_models(mapped.get("claimed_compatible_models"))
            mapped["claimed_compatible_models"] = claimed
            part = PM.normalize_part(mapped, tier, url)
            if not part:
                failures.append({"source_id": sid, "code": "UNKNOWN_PART_TYPE", "row_index": i}); continue
            parts.append(part)
            claims.append({"part_id": part["part_id"], "source_id": sid, "source_tier": tier,
                           "claimed_compatible_models": claimed})
        except Exception as e:
            failures.append({"source_id": sid, "code": "ROW_IMPORT_ERROR", "row_index": i, "detail": str(e)[:160]})
    return {"parts": parts, "claims": claims, "failures": failures}
