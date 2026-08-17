"""V6.7 corroboration engine — decide whether a canonical identity is corroborated by REAL external evidence.

Rules (exact identity match on brand + commercial_model + material variant + network variant):
  A. one Tier-1 source matches exactly            -> MANUFACTURER_VERIFIED
  B. one real Tier-2 source matches exactly        -> EXTERNAL_REFERENCE_CORROBORATED
  C. two INDEPENDENT Tier-3 sources match exactly  -> DISTRIBUTOR_CORROBORATED
  one Tier-3 only                                  -> SUPPLIER_ONLY (external, but NOT corroborated)
  internal seed only                               -> INTERNAL_SEED_UNCORROBORATED

Independence = distinct source_id. The internal seed (TIER_4_INTERNAL_SEED_IDENTITY) never counts toward
corroboration.
"""
from __future__ import annotations

from v66 import evidence_tiers as T

MANUFACTURER_VERIFIED = "MANUFACTURER_VERIFIED"
EXTERNAL_REFERENCE_CORROBORATED = "EXTERNAL_REFERENCE_CORROBORATED"
DISTRIBUTOR_CORROBORATED = "DISTRIBUTOR_CORROBORATED"
SUPPLIER_ONLY = "SUPPLIER_ONLY"
INTERNAL_SEED_UNCORROBORATED = "INTERNAL_SEED_UNCORROBORATED"

CORROBORATED_LEVELS = (MANUFACTURER_VERIFIED, EXTERNAL_REFERENCE_CORROBORATED, DISTRIBUTOR_CORROBORATED)


def assess(source_tiers: list) -> dict:
    """Given the (source_id, tier) evidence contributing to one canonical identity, return the corroboration level.

    `source_tiers` = list of {"source_id": str, "source_tier": str}. Returns {level, tier1_ids, tier2_ids,
    tier3_ids, seed_ids, is_corroborated, strongest_tier}."""
    t1 = sorted({s["source_id"] for s in source_tiers if s["source_tier"] == T.TIER_1})
    t2 = sorted({s["source_id"] for s in source_tiers if s["source_tier"] == T.TIER_2})
    t3 = sorted({s["source_id"] for s in source_tiers if s["source_tier"] == T.TIER_3})
    seed = sorted({s["source_id"] for s in source_tiers if s["source_tier"] == T.TIER_4_SEED})

    if t1:
        level = MANUFACTURER_VERIFIED
    elif t2:
        level = EXTERNAL_REFERENCE_CORROBORATED
    elif len(t3) >= 2:
        level = DISTRIBUTOR_CORROBORATED
    elif len(t3) == 1:
        level = SUPPLIER_ONLY
    else:
        level = INTERNAL_SEED_UNCORROBORATED

    tiers_present = [s["source_tier"] for s in source_tiers] or [T.TIER_4_SEED]
    strongest = min(tiers_present, key=T.rank)
    return {
        "level": level, "tier1_ids": t1, "tier2_ids": t2, "tier3_ids": t3, "seed_ids": seed,
        "is_corroborated": level in CORROBORATED_LEVELS, "strongest_tier": strongest,
        "independent_tier3_count": len(t3),
    }
