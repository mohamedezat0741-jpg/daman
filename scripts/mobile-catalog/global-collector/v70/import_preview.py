"""V7.0 DAMAN POS import PREVIEW — never writes. Only VERIFIED_EXACT / VERIFIED_COMPATIBLE edges are reviewable;
LIKELY_COMPATIBLE and lower, conflicts, and unverified claims are excluded from import review. All flags stay false.
"""
from __future__ import annotations

_IMPORT_REVIEWABLE = ("VERIFIED_EXACT", "VERIFIED_COMPATIBLE")


def build_import_preview(edges: list, geometry_updates: int, part_candidates: int, accessory_candidates: int,
                         workshop_candidates: int, conflicts: int) -> dict:
    reviewable = [{"part_id": e["part_id"], "target_device_id": e["target_device_id"],
                   "compatibility_type": e["compatibility_type"], "compatibility_level": e["compatibility_level"],
                   "confidence": e.get("confidence")} for e in edges if e["compatibility_level"] in _IMPORT_REVIEWABLE]
    excluded = sum(1 for e in edges if e["compatibility_level"] not in _IMPORT_REVIEWABLE)
    return {
        "preview_only": True,
        "would_import": [],                              # PREVIEW ONLY — zero writes
        "categories": {
            "device_geometry_updates": geometry_updates,
            "part_master_candidates": part_candidates,
            "accessory_master_candidates": accessory_candidates,
            "compatibility_edge_candidates": len(reviewable),
            "workshop_verification_candidates": workshop_candidates,
            "conflicts_excluded_from_import": conflicts,
            "unverified_claims_excluded_from_import": excluded,
        },
        "reviewable_compatibility_edges": reviewable,
        "human_import_approved": False,
        "production_db_approved": False,
        "note": "PREVIEW ONLY — nothing is written to DAMAN POS / Dev DB / production business data",
    }
