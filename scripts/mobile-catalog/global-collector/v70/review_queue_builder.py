"""V7.0 reviewer queues — split compatibility edges into the eight review queues with decision-support columns."""
from __future__ import annotations


def _missing_fields(edge: dict) -> list:
    return list(edge.get("unknown_critical_fields", []))


def review_row(edge: dict) -> dict:
    return {
        "part_id": edge["part_id"], "part_type": edge.get("part_type"),
        "brand": edge.get("brand"), "commercial_model": edge.get("commercial_model"),
        "compatibility_type": edge["compatibility_type"], "compatibility_level": edge["compatibility_level"],
        "physical_fit_score": edge.get("physical_fit_score"), "overall_fit_score": edge.get("overall_fit_score"),
        "hard_constraints_passed": edge.get("hard_constraints_passed"),
        "failed_hard_constraints": "; ".join(sorted({b.get("constraint", "") for b in edge.get("hard_constraint_failures", [])})),
        "evidence_summary": "; ".join(sorted({e.get("tier", "") for e in edge.get("evidence_sources", [])})),
        "strongest_evidence_tier": edge.get("strongest_evidence_tier"),
        "confidence": edge.get("confidence"), "missing_fields": "; ".join(_missing_fields(edge)),
        "supplier_claims": sum(1 for e in edge.get("evidence_sources", []) if e.get("kind") == "fitment_claim"),
        "workshop_results": edge.get("verification_status"),
        "suggested_action": _action(edge),
    }


def _action(edge: dict) -> str:
    lvl = edge["compatibility_level"]
    if lvl in ("VERIFIED_EXACT", "VERIFIED_COMPATIBLE"):
        return "REVIEW_FOR_IMPORT"
    if lvl == "LIKELY_COMPATIBLE":
        return "CONFIRM_BEFORE_IMPORT"
    if lvl in ("PARTIAL_FIT", "MODIFICATION_REQUIRED"):
        return "REVIEW_MODIFICATION"
    if lvl == "NOT_COMPATIBLE":
        return "REJECT"
    return "COLLECT_MISSING_DATA"           # UNKNOWN / VISUALLY_SIMILAR_ONLY


def build(edges: list, conflicts: list, workshop_pending: list) -> dict:
    by = {"VERIFIED_EXACT": [], "VERIFIED_COMPATIBLE": [], "LIKELY_COMPATIBLE": [], "PARTIAL_OR_MODIFICATION": [],
          "NOT_COMPATIBLE": [], "UNKNOWN_MISSING_DATA": []}
    for e in edges:
        lvl = e["compatibility_level"]
        row = review_row(e)
        if lvl in ("VERIFIED_EXACT", "VERIFIED_COMPATIBLE", "LIKELY_COMPATIBLE", "NOT_COMPATIBLE"):
            by[lvl].append(row)
        elif lvl in ("PARTIAL_FIT", "MODIFICATION_REQUIRED", "VISUALLY_SIMILAR_ONLY"):
            by["PARTIAL_OR_MODIFICATION"].append(row)
        else:
            by["UNKNOWN_MISSING_DATA"].append(row)
    return {
        "verified_exact": by["VERIFIED_EXACT"], "verified_compatible": by["VERIFIED_COMPATIBLE"],
        "likely_compatible": by["LIKELY_COMPATIBLE"], "partial_or_modification": by["PARTIAL_OR_MODIFICATION"],
        "not_compatible": by["NOT_COMPATIBLE"], "unknown_missing_data": by["UNKNOWN_MISSING_DATA"],
        "conflicts": conflicts, "workshop_pending": workshop_pending,
    }
