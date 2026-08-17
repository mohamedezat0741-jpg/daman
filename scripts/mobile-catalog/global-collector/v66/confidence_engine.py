"""V6.6 confidence engine — a record's overall confidence from its strongest identity evidence tier and the number
of independent corroborating sources. Multiple matching sources raise confidence; a single low-tier source lowers it."""
from __future__ import annotations

from v66 import evidence_tiers as T


def identity_tier(prov: dict) -> str:
    """Strongest tier backing the identity fields (commercial_model is the anchor)."""
    tiers = [prov[f]["source_tier"] for f in ("brand", "commercial_model", "variant") if prov.get(f)]
    return min(tiers, key=T.rank) if tiers else T.TIER_4


def record_confidence(prov: dict, source_count: int) -> str:
    tier = identity_tier(prov)
    base = {T.TIER_1: "high", T.TIER_2: "medium", T.TIER_3: "medium", T.TIER_4: "low"}.get(tier, "low")
    if base == "medium" and source_count >= 2:
        return "high"
    return base


def field_count_with_evidence(prov: dict) -> int:
    return sum(1 for v in prov.values() if isinstance(v, dict) and v.get("value") not in (None, "", [], ()))
