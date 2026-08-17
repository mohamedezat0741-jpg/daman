"""V6.6 evidence tiers — four ranked tiers of source credibility. Precedence: Tier 1 > Tier 2 > Tier 3 > Tier 4.

A field's tier is stored with the field (field-level provenance). Tier 2/3 must NEVER be silently represented as
manufacturer evidence — the tier label travels with every accepted value.
"""
from __future__ import annotations

TIER_1 = "TIER_1_MANUFACTURER_VERIFIED"
TIER_2 = "TIER_2_TRUSTED_STRUCTURED_REFERENCE"
TIER_3 = "TIER_3_DISTRIBUTOR_OR_SUPPLIER_EVIDENCE"
TIER_4 = "TIER_4_IDENTITY_ONLY"
# V6.7: the internal identity seed is its own weakest tier — NEVER an independently verified external source.
TIER_4_SEED = "TIER_4_INTERNAL_SEED_IDENTITY"

ALL_TIERS = (TIER_1, TIER_2, TIER_3, TIER_4, TIER_4_SEED)

# lower rank number == stronger evidence; the internal seed ranks below every external tier
_RANK = {TIER_1: 1, TIER_2: 2, TIER_3: 3, TIER_4: 4, TIER_4_SEED: 5}

# external (independently verifiable) tiers — the internal seed is explicitly NOT one of these
EXTERNAL_TIERS = (TIER_1, TIER_2, TIER_3)

CONFIDENCE_ORDER = {"high": 3, "medium": 2, "low": 1, "": 0, None: 0}


def rank(tier: str) -> int:
    """Numeric strength (1 = strongest). Unknown tiers rank weakest."""
    return _RANK.get(tier, 99)


def is_manufacturer(tier: str) -> bool:
    return tier == TIER_1


def is_external(tier: str) -> bool:
    """True for independently verifiable external tiers (Tier 1/2/3). The internal seed is never external."""
    return tier in EXTERNAL_TIERS


def stronger(tier_a: str, tier_b: str) -> bool:
    """True if tier_a is strictly stronger evidence than tier_b."""
    return rank(tier_a) < rank(tier_b)


def beats(tier_a: str, conf_a: str, tier_b: str, conf_b: str) -> bool:
    """Conflict rule: Tier 1 beats Tier 2 beats Tier 3 beats Tier 4; within a tier, higher confidence wins.
    Returns True if (tier_a, conf_a) should win over (tier_b, conf_b). Ties (equal tier + confidence) return False."""
    if rank(tier_a) != rank(tier_b):
        return rank(tier_a) < rank(tier_b)
    return CONFIDENCE_ORDER.get(conf_a, 0) > CONFIDENCE_ORDER.get(conf_b, 0)


def is_tier(tier: str) -> bool:
    return tier in ALL_TIERS
