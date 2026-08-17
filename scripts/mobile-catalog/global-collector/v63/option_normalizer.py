"""V6.3 option normalization — colours + storage are OPTION LISTS, never separate canonical devices."""
from __future__ import annotations

import re


def normalize_colors(colors: list) -> list:
    out, seen = [], set()
    for c in colors or []:
        c = re.sub(r"\s+", " ", str(c).strip())
        k = c.lower()
        if c and k not in seen:
            seen.add(k)
            out.append(c)
    return out


def normalize_storage(storage: list) -> list:
    out, seen = [], set()
    for s in storage or []:
        m = re.search(r"(\d+)\s*(gb|tb)", str(s), re.IGNORECASE)
        v = f"{m.group(1)}{m.group(2).upper()}" if m else re.sub(r"\s+", "", str(s).strip())
        if v and v.lower() not in seen:
            seen.add(v.lower())
            out.append(v)
    return sorted(out, key=lambda s: (len(s), s))


def build_option_rows(record: dict) -> tuple:
    """Return (color_rows, storage_rows, option_row) for a canonical record."""
    m = record["commercial_model"]
    b = record["brand"]
    colors = normalize_colors(record.get("colors", []))
    storage = normalize_storage(record.get("storage", []))
    color_rows = [{"brand": b, "commercial_model": m, "color": c} for c in colors]
    storage_rows = [{"brand": b, "commercial_model": m, "storage": s} for s in storage]
    option_row = {"brand": b, "commercial_model": m, "colors": colors, "storage": storage}
    return color_rows, storage_rows, option_row
