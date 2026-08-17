"""V7.0 screen-protector compatibility engine. Hard blockers FIRST (cutout/curvature/notch/fingerprint/oversize);
then a weighted geometry score maps to a protector result class + compatibility level. Missing critical geometry ->
UNKNOWN. Universal-cut films are recognised explicitly."""
from __future__ import annotations

from v70 import hard_constraint_engine as HC
from v70 import compatibility_scoring as SC

_UNIVERSAL_MARKERS = ("universal", "universal_cut", "cut_to_fit", "diy")


def _is_universal(part: dict) -> bool:
    v = " ".join(str(part.get(k, "")) for k in ("shape", "notch_compatibility", "cutout_geometry", "notes")).lower()
    return any(m in v for m in _UNIVERSAL_MARKERS)


def evaluate(device_geo: dict, part: dict, th: dict) -> dict:
    dev = {**device_geo}
    blockers = HC.protector_blockers(dev, part, th)
    score = SC.protector_score(dev, part, th)
    s = score["score"]
    smin = th["score"]

    protector_class = "UNKNOWN"
    if blockers:
        codes = {b["constraint"] for b in blockers}
        if "curved_flat_layout_mismatch" in codes:
            protector_class, level = "CURVATURE_MISMATCH", "NOT_COMPATIBLE"
        elif any("notch" in c or "cutout" in c for c in codes):
            protector_class, level = "CUTOUT_MISMATCH", "NOT_COMPATIBLE"
        else:
            protector_class, level = "NOT_COMPATIBLE", "NOT_COMPATIBLE"
    elif _is_universal(part):
        protector_class, level = "UNIVERSAL_CUT_FIT", "LIKELY_COMPATIBLE"
    elif dev.get("front_glass_height_mm") is None or part.get("part_height_mm") is None:
        protector_class, level = "UNKNOWN", "UNKNOWN"
    elif s is None:
        protector_class, level = "UNKNOWN", "UNKNOWN"
    elif s >= smin["verified_exact_min"] and score["coverage"] >= 0.55:
        protector_class, level = "EXACT_FULL_COVERAGE", "VERIFIED_EXACT"
    elif s >= smin["likely_min"]:
        protector_class, level = "COMPATIBLE_WITH_MINOR_MARGIN", "LIKELY_COMPATIBLE"
    elif s >= smin["partial_min"]:
        protector_class, level = "PARTIAL_COVERAGE", "PARTIAL_FIT"
    else:
        protector_class, level = "NOT_COMPATIBLE", "NOT_COMPATIBLE"

    return {"compatibility_type": "SCREEN_PROTECTOR_FIT", "compatibility_level": level, "protector_class": protector_class,
            "physical_fit_score": s, "functional_fit_score": None, "cosmetic_fit_score": score["coverage"],
            "overall_fit_score": s, "hard_constraints_passed": not blockers,
            "hard_constraint_failures": blockers, "score_components": score["components"],
            "required_modification": "", "known_limitations": []}
