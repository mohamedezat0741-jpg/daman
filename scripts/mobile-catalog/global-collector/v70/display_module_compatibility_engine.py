"""V7.0 display-module compatibility engine — FAIL-CLOSED. Screen size / resolution alone NEVER prove compatibility.

Order of decision:
  1. hard blockers (any present-field mismatch on connector/pin/pinout/flex/pitch/voltage/timing/resolution/
     controller/frame) -> NOT_COMPATIBLE (overrides everything).
  2. evidence level A (part-number equivalence) -> VERIFIED_EXACT. A manufacturer part-number identity is the
     connector proof, so it is the ONLY level allowed to verify when critical connector data is missing.
  3. all critical connector fields present & matched + evidence B (service-manual/parts-catalog equivalence) ->
     VERIFIED_EXACT.
  4. all critical present & matched + evidence C/D (supplier cross-ref / workshop success) -> VERIFIED_COMPATIBLE.
  5. all critical present & matched + evidence E (technically probable) -> LIKELY_COMPATIBLE.
  6. missing critical connector/pinout/flex data (and no part-number match) -> UNKNOWN (fail-closed).
"""
from __future__ import annotations

from v70 import hard_constraint_engine as HC
from v70 import evidence_engine as EV


def evaluate(device_geo: dict, part: dict, evidence: dict, th: dict) -> dict:
    """evidence = {part_number_match, service_manual_equiv, supplier_cross_ref, workshop_success, technically_probable}."""
    dev = {**device_geo}
    hb = HC.display_blockers(dev, part, th)
    blockers, unknown = hb["blockers"], hb["unknown_fields"]
    ev_level = EV.display_evidence_level(**{k: bool(evidence.get(k)) for k in
                                           ("part_number_match", "service_manual_equiv", "supplier_cross_ref", "workshop_success", "technically_probable")})

    if blockers:
        level = "NOT_COMPATIBLE"
    elif ev_level == "A":
        level = "VERIFIED_EXACT"           # part-number equivalence: proof even without our own connector data
    elif not unknown and ev_level == "B":
        level = "VERIFIED_EXACT"           # service-manual/parts-catalog equivalence + full connector match
    elif not unknown and ev_level in ("C", "D"):
        level = "VERIFIED_COMPATIBLE"       # all critical constraints matched + verified cross-ref/workshop
    elif not unknown and ev_level == "E":
        level = "LIKELY_COMPATIBLE"
    else:
        level = "UNKNOWN"                   # fail-closed: missing critical connector/pinout/flex (no PN match)

    return {"compatibility_type": "DISPLAY_MODULE_FIT", "compatibility_level": level,
            "display_evidence_level": ev_level, "display_evidence_label": EV.DISPLAY_EV[ev_level],
            "physical_fit_score": None, "functional_fit_score": None, "cosmetic_fit_score": None,
            "overall_fit_score": None, "hard_constraints_passed": not blockers,
            "hard_constraint_failures": blockers, "unknown_critical_fields": unknown,
            "required_modification": "", "known_limitations": ([] if not unknown else ["missing_critical_connector_data"])}
