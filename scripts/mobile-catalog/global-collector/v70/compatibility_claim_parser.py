"""V7.0 compatibility-claim + column mapping. Flexible supplier column aliases -> canonical part/claim fields;
unknown columns retained in source_metadata. Expands claimed_compatible_models into individual model strings.
"""
from __future__ import annotations

import json
import os
import re

from v70 import physical_schema as PS

# canonical part / geometry / identity field names always pass through as themselves (feed used the canonical name)
_CANONICAL = set(PS.PART_GEOMETRY) | set(PS.PART_DISPLAY) | set(PS.PART_IDENTITY) | {
    "brand", "commercial_model", "notch_compatibility", "source_metadata"}

ALIASES = {
    "part_type": ["part_type", "type", "category", "product_type", "accessory_type", "spare_part_type"],
    "claimed_compatible_models": ["compatible_models", "supported_models", "fit_models", "fits", "device_models",
                                   "applicable_models", "claimed_compatible_models"],
    "part_height_mm": ["height", "height_mm", "length", "length_mm"],
    "part_width_mm": ["width", "width_mm"],
    "part_thickness_mm": ["thickness", "thickness_mm", "depth_mm"],
    "display_size_inch": ["screen_size", "display_size", "panel_size"],
    "camera_cutout_geometry": ["camera_cutout", "camera_hole", "camera_opening", "camera_island_cutout"],
    "button_geometry": ["button_positions", "buttons", "side_buttons", "key_positions"],
    "flex_code": ["flex_code", "flex_number", "flex_id"],
    "connector_type": ["connector", "connector_type"],
    "connector_pin_count": ["pins", "pin_count"],
    "pinout_id": ["pinout"],
    "touch_controller": ["controller", "touch_ic"],
    "display_controller": ["display_ic"],
    "frame_included": ["frame", "with_frame"],
    "manufacturer_part_number": ["manufacturer_part_number", "mpn"],
    "supplier_part_number": ["supplier_part_number", "sku", "product_code"],
    "manufacturer": ["manufacturer", "brand", "make", "vendor"],
    "source_id": ["source_id", "source"],
    "brand_hint": ["target_brand", "phone_brand"],
}


def _lut(aliases):
    lut = {}
    for canon, al in aliases.items():
        for a in al:
            lut[a.strip().lower()] = canon
    return lut


def load_override(path: str) -> dict:
    if not path or not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def resolve_row(row: dict, override: dict | None = None) -> dict:
    aliases = dict(ALIASES)
    for k, v in (override or {}).items():
        aliases[k] = list(dict.fromkeys(list(aliases.get(k, [])) + list(v)))
    lut = _lut(aliases)
    out, meta = {}, {}
    for col, val in (row or {}).items():
        if val in (None, ""):
            continue
        c = str(col).strip()
        canon = lut.get(c.lower()) or (c if c in _CANONICAL else None)
        if canon:
            out[canon] = val
        else:
            meta[c] = val
    if meta:
        out["source_metadata"] = meta
    return out


def expand_models(value) -> list:
    """Split a claimed_compatible_models cell into individual model strings."""
    if value is None:
        return []
    if isinstance(value, (list, tuple)):
        return [str(x).strip() for x in value if str(x).strip()]
    return [p.strip() for p in re.split(r"[;,/|]|\band\b", str(value)) if p.strip()]
