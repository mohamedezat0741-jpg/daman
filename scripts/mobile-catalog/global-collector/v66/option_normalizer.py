"""V6.6 option normalizer — colours / storage / RAM stay OPTION LISTS attached to a canonical model, never separate
canonical devices. Deduplicates + orders deterministically; never fabricates missing options."""
from __future__ import annotations

import re

_STORAGE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(gb|tb)\s*$", re.IGNORECASE)


def normalize_storage(values) -> list:
    out = {}
    for v in values or []:
        m = _STORAGE.match(str(v))
        if m:
            unit = m.group(2).upper()
            key = f"{int(float(m.group(1)))}{unit}"
        else:
            key = re.sub(r"\s+", "", str(v)).upper()
        if key:
            out[key] = None
    return sorted(out, key=_storage_sort)


def _storage_sort(s: str):
    m = _STORAGE.match(s.replace("TB", " TB").replace("GB", " GB"))
    if m:
        n = float(m.group(1)) * (1024 if m.group(2).upper() == "TB" else 1)
        return (0, n)
    return (1, s)


def normalize_ram(values) -> list:
    out = {}
    for v in values or []:
        m = re.match(r"^\s*(\d+)\s*gb\s*$", str(v), re.IGNORECASE)
        key = f"{m.group(1)}GB" if m else re.sub(r"\s+", "", str(v)).upper()
        if key:
            out[key] = None
    return sorted(out, key=lambda s: (0, int(re.match(r"(\d+)", s).group(1))) if re.match(r"(\d+)", s) else (1, s))


def normalize_colors(values) -> list:
    seen, out = set(), []
    for v in values or []:
        c = re.sub(r"\s+", " ", str(v).strip())
        k = c.lower()
        if c and k not in seen:
            seen.add(k)
            out.append(c)
    return sorted(out, key=str.lower)
