"""V6.6 specification normalizer — light, evidence-preserving cleanup of core spec fields.

NEVER infers or invents numeric values. Only trims/units-normalises values that are already present with evidence.
Missing fields remain absent.
"""
from __future__ import annotations

import re

CORE_FIELDS = ("display_size", "display_type", "resolution", "chipset", "cpu", "gpu", "battery", "charging",
               "rear_camera", "front_camera", "os", "dimensions", "weight", "sim", "network", "connector",
               "protection", "launch_date", "status")


def _clean(v) -> str:
    return re.sub(r"\s+", " ", str(v).strip())


def normalize_display_size(v) -> str:
    s = _clean(v)
    m = re.search(r"(\d{1,2}(?:\.\d{1,2})?)", s)
    return f'{m.group(1)} inch' if m else s


def normalize_battery(v) -> str:
    s = _clean(v)
    m = re.search(r"(\d{3,5})\s*mah", s, re.IGNORECASE)
    return f"{m.group(1)} mAh" if m else s


def normalize_field(field: str, value) -> str:
    if value in (None, "", [], ()):
        return ""
    if field == "display_size":
        return normalize_display_size(value)
    if field == "battery":
        return normalize_battery(value)
    return _clean(value)


def normalize_specs(specs: dict) -> dict:
    """Return a cleaned spec dict (only fields already present; no inference)."""
    out = {}
    for f in CORE_FIELDS:
        if f in specs and specs[f] not in (None, "", [], ()):
            out[f] = normalize_field(f, specs[f])
    return out
