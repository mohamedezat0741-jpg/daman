"""V7.0 part master — normalize a raw part/accessory row into a canonical part record with deterministic part_id,
normalized geometry (mm), and field-level provenance. Never fabricates dimensions.
"""
from __future__ import annotations

import hashlib

from v66 import field_provenance as FP
from v70 import geometry_normalizer as GN
from v70 import physical_schema as PS
from v70 import measurement_units as U


def make_part_id(row: dict) -> str:
    """Deterministic part id. Prefer a real part number/barcode (so the same SKU dedupes across sources). When NONE
    is present (common for supplier fitment claims), key by source_id + claimed models so DISTINCT supplier products
    do not collapse to one id (which would break part-id uniqueness)."""
    strong = [str(row.get(k, "")).strip() for k in ("manufacturer_part_number", "supplier_part_number", "barcode")]
    if any(strong):
        basis = "|".join([str(row.get("part_type", "")), str(row.get("manufacturer", "")), str(row.get("supplier_id", ""))] + strong)
    else:
        models = row.get("claimed_compatible_models")
        models = "; ".join(models) if isinstance(models, (list, tuple)) else str(models or "")
        basis = "|".join([str(row.get("part_type", "")), str(row.get("source_id", "")), str(row.get("supplier_id", "")), models.lower()])
    return "part:" + hashlib.sha1(basis.encode("utf-8")).hexdigest()[:16]


def normalize_part(row: dict, tier: str, source_url: str = "", confidence: str = "medium") -> dict | None:
    """Return a canonical part record, or None if part_type is missing/unknown."""
    ptype = str(row.get("part_type", "")).strip().upper().replace(" ", "_")
    if ptype not in PS.PART_TYPES:
        return None
    geo = GN.normalize_geometry({k: row.get(k) for k in (PS.PART_GEOMETRY + PS.PART_DISPLAY)}, tier, source_url, confidence,
                                length_fields=PS.PART_LENGTH_MM_FIELDS)
    ident = {k: row.get(k) for k in PS.PART_IDENTITY if row.get(k) not in (None, "")}
    ident["part_type"] = ptype
    part = {
        "part_id": row.get("part_id") or make_part_id({**row, "part_type": ptype}),
        "part_category": PS.part_category(ptype),
        **ident,
        "source_tier": tier, "source_url": source_url,
        "geometry": geo["values"],
        "field_provenance": {**geo["provenance"],
                             **{k: FP.make(v, tier, source_url, confidence) for k, v in ident.items()}},
        "claimed_compatible_models": _as_list(row.get("claimed_compatible_models")),
    }
    if row.get("source_metadata"):
        part["source_metadata"] = row["source_metadata"]
    return part


def _as_list(v):
    if v is None:
        return []
    if isinstance(v, (list, tuple)):
        return [str(x).strip() for x in v if str(x).strip()]
    import re
    return [p.strip() for p in re.split(r"[;,/|]", str(v)) if p.strip()]
