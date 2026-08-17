"""V7.0 device geometry store — attach optional physical geometry (with field-level provenance) to V6.7 canonical
devices. Every V6.7 identity is preserved verbatim; geometry is additive and optional. Reports missing geometry and
missing display-technical fields honestly.
"""
from __future__ import annotations

from v66 import model_identity as MI
from v70 import geometry_normalizer as GN
from v70 import physical_schema as PS
from v70 import evidence_engine as EV

# geometry fields critical for a reliable CASE / PROTECTOR / DISPLAY decision
CRITICAL_CASE = ("body_height_mm", "body_width_mm", "body_thickness_mm", "camera_island_position")
CRITICAL_PROTECTOR = ("front_glass_height_mm", "front_glass_width_mm", "notch_type", "punch_hole_position")
CRITICAL_DISPLAY = ("connector_type", "connector_pin_count", "pinout_id", "flex_code")


def device_id(rec: dict) -> str:
    return rec.get("catalog_row_id") or ("v70:" + "|".join(str(x) for x in rec.get("canonical_key", [])))


def build_master(canonical: list, geometry_rows: list) -> dict:
    """Merge geometry feed rows into canonical devices. Returns {devices, geometry, missing_geometry,
    missing_display}. `geometry_rows` are already normalized {device_key, values, provenance, tier, source}."""
    by_key = {}
    for d in canonical:
        by_key[_key(d["brand"], d["commercial_model"], d.get("variant", "base"))] = d

    geometry = {device_id(d): {"device_id": device_id(d), "brand": d["brand"], "commercial_model": d["commercial_model"],
                               "variant": d.get("variant", "base"), "values": {}, "provenance": {}} for d in canonical}

    for row in geometry_rows:
        key = row.get("_key")
        target = by_key.get(key)
        if not target:
            continue
        g = geometry[device_id(target)]
        for f, v in row.get("values", {}).items():
            if f not in g["values"]:      # do not overwrite a stronger prior value silently
                g["values"][f] = v
                g["provenance"][f] = row.get("provenance", {}).get(f)

    missing_geometry, missing_display = [], []
    for d in canonical:
        g = geometry[device_id(d)]["values"]
        miss_c = [f for f in CRITICAL_CASE if f not in g]
        miss_p = [f for f in CRITICAL_PROTECTOR if f not in g]
        miss_d = [f for f in CRITICAL_DISPLAY if f not in g]
        if miss_c or miss_p:
            missing_geometry.append({"brand": d["brand"], "commercial_model": d["commercial_model"],
                                     "missing_case_fields": miss_c, "missing_protector_fields": miss_p})
        if miss_d:
            missing_display.append({"brand": d["brand"], "commercial_model": d["commercial_model"],
                                    "missing_display_fields": miss_d})
    return {"devices": canonical, "geometry": geometry, "missing_geometry": missing_geometry,
            "missing_display": missing_display}


def _key(brand: str, model: str, variant: str) -> tuple:
    return (brand.strip().lower(), MI.key_slug(brand, model), (variant or "base").strip().lower())
