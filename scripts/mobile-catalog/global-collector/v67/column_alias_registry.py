"""V6.7 flexible column mapping — resolve common feed column aliases to canonical field names.

A custom column_mapping.json override may be supplied. Unknown columns are NEVER silently discarded — they are
retained under `source_metadata` so no supplier information is lost.
"""
from __future__ import annotations

import json
import os

# canonical field -> accepted aliases (lowercased, compared case-insensitively)
ALIASES = {
    "brand": ["brand", "manufacturer", "make", "vendor"],
    "commercial_model": ["commercial_model", "model", "model_name", "device", "product_name", "commercial_name"],
    "storage_options": ["storage", "capacity", "rom", "internal_memory", "storage_options"],
    "ram_options": ["ram", "memory", "memory_size", "ram_options"],
    "colors": ["color", "colour", "colors", "colours", "finish"],
    "model_code": ["model_code", "model_number", "code", "manufacturer_code"],
    "part_number": ["part_number", "sku", "mpn", "product_code"],
    "battery": ["battery", "battery_capacity", "battery_mah"],
    "display_size": ["screen_size", "display_size", "inches"],
    "chipset": ["chipset", "processor", "soc"],
    "weight": ["weight", "weight_g"],
    "connector": ["connector", "port", "charging_port"],
    "display_type": ["display_type", "panel", "screen_type"],
    "resolution": ["resolution", "display_resolution"],
    "os": ["os", "operating_system", "platform"],
    "network": ["network", "bands", "connectivity"],
    "region": ["region", "market", "country"],
}


def _build_lookup(aliases: dict) -> dict:
    lut = {}
    for canonical, alist in aliases.items():
        for a in alist:
            lut[a.strip().lower()] = canonical
    return lut


def load_override(path: str) -> dict:
    """Load a custom column_mapping.json: {canonical_field: [aliases...]} merged over the defaults."""
    if not path or not os.path.isfile(path):
        return {}
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def resolve_row(row: dict, override: dict | None = None) -> dict:
    """Map a raw feed row to canonical fields. Unknown columns are kept under `source_metadata`."""
    aliases = dict(ALIASES)
    for k, v in (override or {}).items():
        aliases[k] = list(dict.fromkeys(list(aliases.get(k, [])) + list(v)))
    lut = _build_lookup(aliases)
    out, meta = {}, {}
    for col, val in (row or {}).items():
        if val in (None, ""):
            continue
        canonical = lut.get(str(col).strip().lower())
        if canonical:
            out[canonical] = val
        else:
            meta[str(col)] = val
    if meta:
        out["source_metadata"] = meta
    return out
