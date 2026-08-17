"""V7.0 confidence engine. Confidence is separate from compatibility level. Visual similarity alone never exceeds
LOW; missing critical connector/pinout data is UNVERIFIED."""
from __future__ import annotations

from v70 import evidence_engine as EV

VERY_HIGH, HIGH, MEDIUM, LOW, UNVERIFIED = "VERY_HIGH", "HIGH", "MEDIUM", "LOW", "UNVERIFIED"


def assess(*, evidence: list, level: str, geometry_match: bool, missing_critical: bool,
           ambiguous_identity: bool = False, visual_only: bool = False) -> str:
    summary = EV.summarize(evidence)
    if ambiguous_identity or (missing_critical and level == "UNKNOWN") or not evidence:
        return UNVERIFIED
    if visual_only:
        return LOW                                   # visual similarity alone never exceeds LOW
    has_manuf = summary["has_manufacturer"]
    workshop = summary["workshop_verifications"] > 0
    suppliers = summary["supplier_claims"]
    repair_ref = summary["has_repair_reference"]

    if has_manuf or (workshop and geometry_match):
        return VERY_HIGH
    if (suppliers >= 2 and geometry_match) or (repair_ref and suppliers >= 1):
        return HIGH
    if suppliers >= 1 and geometry_match:
        return MEDIUM
    if suppliers >= 1 or repair_ref or workshop:
        return LOW
    return UNVERIFIED
