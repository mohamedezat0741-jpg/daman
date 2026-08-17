"""V7.0 conflict detection. Conflicts are never silently overwritten — they are recorded with a status and routed to
review. Detects supplier-vs-geometry, supplier-vs-supplier, workshop-vs-claim, part-number-to-incompatible-geometry,
flex/connector contradictions, and duplicate SKU across incompatible layouts.
"""
from __future__ import annotations

from v70 import physical_schema as PS

IDENTITY_CONFLICT = "IDENTITY_CONFLICT"
GEOMETRY_CONFLICT = "GEOMETRY_CONFLICT"
SUPPLIER_CLAIM_CONFLICT = "SUPPLIER_CLAIM_CONFLICT"
WORKSHOP_CONTRADICTION = "WORKSHOP_CONTRADICTION"
PART_NUMBER_CONFLICT = "PART_NUMBER_CONFLICT"
IMAGE_OR_DOCUMENT_CONFLICT = "IMAGE_OR_DOCUMENT_CONFLICT"
UNRESOLVED = "UNRESOLVED"


def supplier_claim_vs_geometry(edge: dict) -> dict | None:
    """A supplier claims fit but the geometry engine returned NOT_COMPATIBLE via a hard blocker."""
    if edge.get("supplier_claimed") and edge["compatibility_level"] == "NOT_COMPATIBLE" and edge.get("hard_constraint_failures"):
        return {"status": SUPPLIER_CLAIM_CONFLICT, "part_id": edge["part_id"], "target_device_id": edge["target_device_id"],
                "detail": "supplier claimed compatibility but geometry hard-blocker failed",
                "failures": edge["hard_constraint_failures"]}
    return None


def workshop_vs_claim(edge: dict, workshop_status: str) -> dict | None:
    if workshop_status == "VERIFIED_INSTALL_FAILURE" and edge.get("supplier_claimed"):
        return {"status": WORKSHOP_CONTRADICTION, "part_id": edge["part_id"], "target_device_id": edge["target_device_id"],
                "detail": "workshop install failure contradicts supplier fit claim"}
    return None


def part_number_multi_geometry(parts: list) -> list:
    """Same manufacturer_part_number mapped to parts with materially different connector/flex data."""
    by_pn = {}
    for p in parts:
        pn = p.get("manufacturer_part_number")
        if pn:
            by_pn.setdefault(pn, []).append(p)
    out = []
    for pn, group in by_pn.items():
        conns = {(str(g.get("geometry", {}).get("connector_type", "")).lower(), str(g.get("geometry", {}).get("pinout_id", "")).lower()) for g in group}
        conns.discard(("", ""))
        if len(conns) > 1:
            out.append({"status": PART_NUMBER_CONFLICT, "manufacturer_part_number": pn,
                        "detail": "same part number maps to conflicting connector/pinout data", "variants": sorted(str(c) for c in conns)})
    return out


def flex_connector_contradiction(parts: list) -> list:
    """Same display flex_code with conflicting connector data."""
    by_flex = {}
    for p in parts:
        fc = p.get("geometry", {}).get("flex_code")
        if fc:
            by_flex.setdefault(str(fc).lower(), []).append(p)
    out = []
    for fc, group in by_flex.items():
        conns = {str(g.get("geometry", {}).get("connector_type", "")).lower() for g in group}
        conns.discard("")
        if len(conns) > 1:
            out.append({"status": PART_NUMBER_CONFLICT, "flex_code": fc, "detail": "same flex code with conflicting connector data", "connectors": sorted(conns)})
    return out


def duplicate_sku_incompatible(edges: list) -> list:
    """Same accessory SKU (part_id) producing NOT_COMPATIBLE and VERIFIED for different devices is surfaced for review
    (a SKU assigned to incompatible layouts)."""
    by_part = {}
    for e in edges:
        by_part.setdefault(e["part_id"], set()).add(e["compatibility_level"])
    out = []
    for pid, levels in by_part.items():
        if "NOT_COMPATIBLE" in levels and levels & {"VERIFIED_EXACT", "VERIFIED_COMPATIBLE"}:
            out.append({"status": GEOMETRY_CONFLICT, "part_id": pid, "detail": "SKU assigned to both compatible and incompatible device layouts", "levels": sorted(levels)})
    return out
