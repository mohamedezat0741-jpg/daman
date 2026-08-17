"""V6.7 field-merge engine — merge multiple source records for one canonical identity BY FIELD, honouring tier
precedence (Tier 1 > Tier 2 > Tier 3 > internal seed). Reuses V6.6 field_provenance. Never replaces a verified
value with a lower-tier value. Emits field conflicts (identity vs specification).
"""
from __future__ import annotations

from v66 import field_provenance as FP
from v66 import source_adapter as SA
from v66 import evidence_tiers as T

# scalar fields merged with per-field provenance (identity + core specs)
SCALAR_FIELDS = list(FP.IDENTITY_FIELDS) + list(SA.SPEC_FIELDS)
# option/list fields accumulate as UNION (never conflicts)
LIST_FIELDS = ("colors", "storage_options", "ram_options", "model_codes")


def merge_group(records: list) -> dict:
    """Merge a list of normalized source records (same canonical identity), strongest tier first.

    Returns {provenance, specifications, colors, storage_options, ram_options, model_codes, part_numbers,
    field_conflicts, source_tiers, source_metadata}."""
    ordered = sorted(records, key=lambda r: T.rank(r.get("source_tier", T.TIER_4_SEED)))
    prov, conflicts = {}, []
    lists = {k: {} for k in LIST_FIELDS}
    parts, source_tiers, meta = [], [], {}

    for r in ordered:
        inc = r.get("field_provenance", {})
        merged, fconf = FP.merge_record(prov, inc, SCALAR_FIELDS)
        prov = merged
        conflicts.extend(fconf)
        for k in LIST_FIELDS:
            for v in _list_vals(r, k):
                lists[k].setdefault(v, {"source_tier": r.get("source_tier"), "source_id": r.get("source_id")})
        parts += r.get("part_numbers", [])
        source_tiers.append({"source_id": r.get("source_id"), "source_tier": r.get("source_tier")})
        if r.get("source_metadata"):
            meta[r.get("source_id", "")] = r["source_metadata"]

    return {
        "provenance": prov,
        "colors": sorted(lists["colors"]),
        "storage_options": sorted(lists["storage_options"]),
        "ram_options": sorted(lists["ram_options"]),
        "model_codes": sorted(lists["model_codes"]),
        "part_numbers": _dedupe(parts),
        "field_conflicts": conflicts,
        "source_tiers": source_tiers,
        "source_metadata": meta,
    }


def _list_vals(rec: dict, key: str) -> list:
    if key == "model_codes":
        return [str(x).strip() for x in rec.get("model_codes", []) if str(x).strip()]
    return [str(x).strip() for x in rec.get(key, []) if str(x).strip()]


def _dedupe(parts: list) -> list:
    seen, out = set(), []
    for p in parts:
        k = p.get("part_number") if isinstance(p, dict) else str(p)
        if k and k not in seen:
            seen.add(k); out.append(p if isinstance(p, dict) else {"part_number": k})
    return out
