"""V7.0 case compatibility engine. Hard blockers FIRST (override any score); then a weighted geometry score maps to a
compatibility level. Missing critical geometry -> UNKNOWN (never a fabricated fit)."""
from __future__ import annotations

from v70 import hard_constraint_engine as HC
from v70 import compatibility_scoring as SC

# geometry needed before a case decision is meaningful
_REQUIRED = ("body_height_mm", "body_width_mm")


def evaluate(device_geo: dict, part: dict, th: dict) -> dict:
    dev = {**device_geo}
    blockers = HC.case_blockers(dev, part, th)
    score = SC.case_score(dev, part, th)
    s = score["score"]
    smin = th["score"]

    if blockers:
        level = "NOT_COMPATIBLE"          # hard blocker overrides everything
    elif any(dev.get(f) is None or part.get(p) is None for f, p in (("body_height_mm", "part_height_mm"), ("body_width_mm", "part_width_mm"))):
        level = "UNKNOWN"                  # insufficient geometry
    elif s is None:
        level = "UNKNOWN"
    elif s >= smin["verified_exact_min"] and score["coverage"] >= 0.6:
        level = "VERIFIED_EXACT"
    elif s >= smin["likely_min"]:
        level = "LIKELY_COMPATIBLE"
    elif s >= smin["partial_min"]:
        level = "PARTIAL_FIT"
    else:
        level = "NOT_COMPATIBLE"

    return {"compatibility_type": "CASE_FIT", "compatibility_level": level,
            "physical_fit_score": s, "functional_fit_score": None, "cosmetic_fit_score": score["coverage"],
            "overall_fit_score": s, "hard_constraints_passed": not blockers,
            "hard_constraint_failures": blockers, "score_components": score["components"],
            "required_modification": "" , "known_limitations": []}
