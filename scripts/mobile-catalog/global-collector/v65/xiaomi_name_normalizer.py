"""V6.5 Xiaomi-family name normalizer — clean commercial model + brand detection (Xiaomi / Redmi / POCO stay separate).
A candidate name must be a real phone commercial model (brand prefix + a model designation)."""
from __future__ import annotations

import re

_BRAND_PAT = {
    "POCO": re.compile(r"\bPOCO\s+[A-Za-z]?\d{1,3}[A-Za-z]?\b", re.IGNORECASE),
    "Redmi": re.compile(r"\bRedmi\s+(?:Note\s+|Turbo\s+|K\s*)?\d{1,3}[A-Za-z]?\b", re.IGNORECASE),
    "Xiaomi": re.compile(r"\bXiaomi\s+\d{1,2}[A-Za-z]?\b", re.IGNORECASE),
}
_NON_PHONE = ("watch", "band", "buds", "tv", "pad", "tablet", "book", "router", "charger", "case", "cover", "power", "earphone", "speaker", "scooter", "vacuum", "camera")


def detect_brand(name: str) -> str:
    n = (name or "").strip()
    for brand, pat in _BRAND_PAT.items():
        if pat.search(n):
            return brand
    return ""


def normalize_name(name: str) -> str:
    n = re.sub(r"\s+", " ", (name or "").strip())
    n = re.sub(r"\s*\|.*$", "", n)                       # strip trailing " | Xiaomi Global"
    n = re.sub(r"\s*[-–].*(official|global|price|buy).*$", "", n, flags=re.IGNORECASE)
    return n.strip()


def normalize(name: str) -> dict | None:
    """Return {brand, commercial_model} for a valid Xiaomi-family phone name, else None."""
    n = normalize_name(name)
    low = n.lower()
    if any(t in low for t in _NON_PHONE):
        return None
    brand = detect_brand(n)
    if not brand:
        return None
    pat = _BRAND_PAT[brand]
    m = pat.search(n)
    if not m:
        return None
    # commercial_model = brand-prefixed match, plus any trailing variant words up to a boundary
    tail = n[m.end():]
    tail_m = re.match(r"\s*((?:Pro\s*\+|Pro\s*Plus|Pro\s*Max|Pro|Ultra|Plus|Max|Lite|FE|Neo|Turbo|GT|T\s*Pro|T|NFC|5G|4G|\s)+)", tail, re.IGNORECASE)
    model = re.sub(r"\s+", " ", (m.group(0) + " " + (tail_m.group(1) if tail_m else "")).strip())
    return {"brand": brand, "commercial_model": model}
