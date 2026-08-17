"""V7.0 evidence engine — compatibility evidence classes + display-module evidence levels.

Evidence tiers (strongest first):
  TIER_1_MANUFACTURER_SERVICE_EVIDENCE   service manuals, official parts catalogs, exploded diagrams, PN equivalence
  TIER_2_TRUSTED_REPAIR_REFERENCE        structured repair databases, documented teardowns, measured references
  TIER_3_SUPPLIER_FITMENT_CLAIM          distributor/supplier fitment lists (a CLAIM, not proof)
  TIER_4_WORKSHOP_VERIFICATION           observed installation result under recorded conditions (not PN equivalence)

Workshop verification proves observed fit under the recorded conditions — NOT manufacturer equivalence.
"""
from __future__ import annotations

TIER_1 = "TIER_1_MANUFACTURER_SERVICE_EVIDENCE"
TIER_2 = "TIER_2_TRUSTED_REPAIR_REFERENCE"
TIER_3 = "TIER_3_SUPPLIER_FITMENT_CLAIM"
TIER_4 = "TIER_4_WORKSHOP_VERIFICATION"

ALL_TIERS = (TIER_1, TIER_2, TIER_3, TIER_4)
_RANK = {TIER_1: 1, TIER_2: 2, TIER_4: 3, TIER_3: 4}   # workshop observation outranks a bare supplier claim

# display-module evidence levels (A-F); only A-D may yield VERIFIED_EXACT / VERIFIED_COMPATIBLE
DISPLAY_EV = {
    "A": "VERIFIED_PART_NUMBER_MATCH",
    "B": "VERIFIED_SERVICE_MANUAL_EQUIVALENCE",
    "C": "VERIFIED_SUPPLIER_CROSS_REFERENCE",
    "D": "VERIFIED_WORKSHOP_INSTALLATION",
    "E": "TECHNICALLY_PROBABLE",
    "F": "UNSUPPORTED_CLAIM",
}
DISPLAY_VERIFIED_LEVELS = ("A", "B", "C", "D")


def rank(tier: str) -> int:
    return _RANK.get(tier, 99)


def strongest_tier(tiers: list) -> str | None:
    ts = [t for t in tiers if t in ALL_TIERS]
    return min(ts, key=rank) if ts else None


def summarize(evidence: list) -> dict:
    """evidence = list of {tier, source_id, kind, ...}. Returns a compact summary for review rows."""
    tiers = [e.get("tier") for e in evidence if e.get("tier")]
    return {
        "count": len(evidence),
        "tiers": sorted(set(tiers), key=rank),
        "strongest_tier": strongest_tier(tiers),
        "has_manufacturer": TIER_1 in tiers,
        "has_repair_reference": TIER_2 in tiers,
        "supplier_claims": sum(1 for e in evidence if e.get("tier") == TIER_3),
        "workshop_verifications": sum(1 for e in evidence if e.get("tier") == TIER_4),
        "source_ids": sorted({e.get("source_id") for e in evidence if e.get("source_id")}),
    }


def display_evidence_level(*, part_number_match=False, service_manual_equiv=False, supplier_cross_ref=False,
                           workshop_success=False, technically_probable=False) -> str:
    if part_number_match:
        return "A"
    if service_manual_equiv:
        return "B"
    if supplier_cross_ref:
        return "C"
    if workshop_success:
        return "D"
    if technically_probable:
        return "E"
    return "F"
