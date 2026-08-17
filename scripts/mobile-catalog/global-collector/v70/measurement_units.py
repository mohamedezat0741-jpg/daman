"""V7.0 measurement + unit normalization. All lengths stored internally in MILLIMETRES, mass in GRAMS, screen
diagonal in INCHES. Configurable tolerances (never unexplained magic numbers) with runtime override via
compatibility_thresholds.json.
"""
from __future__ import annotations

import json
import os
import re

# unit -> factor to millimetres
_LEN_TO_MM = {"mm": 1.0, "millimeter": 1.0, "millimetre": 1.0, "cm": 10.0, "centimeter": 10.0, "m": 1000.0,
              "in": 25.4, "inch": 25.4, "inches": 25.4, '"': 25.4}
_MASS_TO_G = {"g": 1.0, "gram": 1.0, "grams": 1.0, "kg": 1000.0, "oz": 28.3495}

# documented default tolerances — every magic number lives here, named, overridable via thresholds file
DEFAULT_THRESHOLDS = {
    "case": {
        "height_mm": 0.50, "width_mm": 0.40, "thickness_mm": 0.40, "button_position_mm": 1.00,
        "corner_radius_mm": 0.75, "camera_cutout_clearance_mm": 0.75,
        # a case flexes: a body dimension is only a HARD blocker once it exceeds tolerance by this factor
        # (within [tol, factor*tol] the score decays to LIKELY/PARTIAL instead of an outright block)
        "body_oversize_factor": 3.0,
    },
    "protector": {
        "glass_height_mm": 0.50, "glass_width_mm": 0.40, "notch_hole_position_mm": 0.50,
        "earpiece_position_mm": 0.75, "corner_radius_mm": 0.75,
    },
    "display": {
        # display tolerances NEVER substitute for connector/pinout requirements; they only gate frame dimensions
        "frame_height_mm": 0.40, "frame_width_mm": 0.40, "connector_pitch_mm": 0.05,
    },
    "score": {
        "verified_exact_min": 0.97, "likely_min": 0.85, "partial_min": 0.60,
    },
}


def parse_length_mm(value) -> float | None:
    """Parse a length to millimetres. Accepts '158.2', '158.2 mm', '6.2 in', '15.8cm'. Returns None if unparseable."""
    if value in (None, "", []):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value).strip().lower()
    m = re.match(r"^\s*([-+]?\d+(?:\.\d+)?)\s*([a-z\"]*)\s*$", s)
    if not m:
        return None
    num = float(m.group(1))
    unit = (m.group(2) or "mm").strip()
    factor = _LEN_TO_MM.get(unit, 1.0 if not unit else None)
    return round(num * factor, 4) if factor is not None else None


def parse_mass_g(value) -> float | None:
    if value in (None, "", []):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value).strip().lower()
    m = re.match(r"^\s*([-+]?\d+(?:\.\d+)?)\s*([a-z]*)\s*$", s)
    if not m:
        return None
    return round(float(m.group(1)) * _MASS_TO_G.get(m.group(2) or "g", 1.0), 4)


def parse_inches(value) -> float | None:
    if value in (None, "", []):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    m = re.search(r"(\d+(?:\.\d+)?)", str(value))
    return round(float(m.group(1)), 3) if m else None


def load_thresholds(path: str | None = None) -> dict:
    """Return DEFAULT_THRESHOLDS deep-merged with an optional compatibility_thresholds.json override."""
    import copy
    th = copy.deepcopy(DEFAULT_THRESHOLDS)
    if path and os.path.isfile(path):
        try:
            with open(path, encoding="utf-8") as f:
                override = json.load(f)
            for group, vals in (override or {}).items():
                if isinstance(vals, dict):
                    th.setdefault(group, {}).update(vals)
        except Exception:
            pass
    return th


def within(a: float | None, b: float | None, tol: float) -> bool:
    """True if both present and |a-b| <= tol."""
    return a is not None and b is not None and abs(a - b) <= tol
