"""V7.0 weighted scoring helpers for case + protector fit. Weights are named constants (no unexplained magic
numbers). A score NEVER overrides a hard blocker — the engines apply blockers first.
"""
from __future__ import annotations

from v70 import measurement_units as U

# case dimension weights (sum = 1.0)
CASE_WEIGHTS = {"body_geometry": 0.35, "camera_geometry": 0.25, "buttons": 0.15, "ports_speakers": 0.10,
                "edge_corner_shape": 0.10, "thickness_bump": 0.05}
# protector dimension weights (sum = 1.0)
PROTECTOR_WEIGHTS = {"front_glass_dims": 0.40, "corner_geometry": 0.20, "notch_hole": 0.15, "earpiece": 0.10,
                     "sensors_camera": 0.10, "curvature": 0.05}


def _dim_score(a, b, tol):
    """1.0 if within tolerance, decaying linearly to 0 at 3x tolerance; None if data missing."""
    if a is None or b is None:
        return None
    diff = abs(a - b)
    if diff <= tol:
        return 1.0
    if diff >= 3 * tol:
        return 0.0
    return round(1.0 - (diff - tol) / (2 * tol), 4)


def _match_score(a, b):
    if a in (None, "") or b in (None, ""):
        return None
    return 1.0 if str(a).strip().lower() == str(b).strip().lower() else 0.0


def _avg(components: dict, weights: dict) -> dict:
    """Weighted average over components that have data; returns {score, coverage, components}."""
    total_w, acc, covered = 0.0, 0.0, {}
    for name, w in weights.items():
        v = components.get(name)
        if v is not None:
            total_w += w
            acc += w * v
            covered[name] = v
    score = round(acc / total_w, 4) if total_w > 0 else None
    coverage = round(total_w / sum(weights.values()), 4)
    return {"score": score, "coverage": coverage, "components": covered}


def case_score(device: dict, part: dict, th: dict) -> dict:
    t = th["case"]
    comp = {
        "body_geometry": _mean([_dim_score(device.get("body_height_mm"), part.get("part_height_mm"), t["height_mm"]),
                                _dim_score(device.get("body_width_mm"), part.get("part_width_mm"), t["width_mm"])]),
        "camera_geometry": _match_score(device.get("camera_island_position"), part.get("camera_cutout_geometry")),
        "buttons": _mean([_match_score(device.get("power_button_position"), part.get("button_geometry")),
                          _match_score(device.get("volume_button_position"), part.get("button_geometry"))]),
        "ports_speakers": _match_score(device.get("charging_port_position"), part.get("port_cutout_geometry")),
        "edge_corner_shape": _dim_score(device.get("corner_radius_mm"), part.get("corner_radius_mm"), t["corner_radius_mm"]),
        "thickness_bump": _dim_score(device.get("body_thickness_mm"), part.get("part_thickness_mm"), t["thickness_mm"]),
    }
    return _avg(comp, CASE_WEIGHTS)


def protector_score(device: dict, part: dict, th: dict) -> dict:
    t = th["protector"]
    comp = {
        "front_glass_dims": _mean([_dim_score(device.get("front_glass_height_mm"), part.get("part_height_mm"), t["glass_height_mm"]),
                                   _dim_score(device.get("front_glass_width_mm"), part.get("part_width_mm"), t["glass_width_mm"])]),
        "corner_geometry": _dim_score(device.get("edge_curvature_radius_mm") or device.get("corner_radius_mm"), part.get("corner_radius_mm"), t["corner_radius_mm"]),
        "notch_hole": _match_score(device.get("notch_type") or device.get("punch_hole_type"), part.get("notch_compatibility")),
        "earpiece": _match_score(device.get("earpiece_position"), part.get("cutout_geometry")),
        "sensors_camera": _match_score(device.get("front_camera_position"), part.get("cutout_geometry")),
        "curvature": _match_score(device.get("screen_curvature"), part.get("shape")),
    }
    return _avg(comp, PROTECTOR_WEIGHTS)


def _mean(vals):
    present = [v for v in vals if v is not None]
    return round(sum(present) / len(present), 4) if present else None
