"""V6.4 exactness validator — brand + generation + variant exactness for an official asset URL. Prevents wrong-brand,
wrong-generation and wrong-variant (Pro vs Pro Max vs Ultra vs base, 4G vs 5G) media from binding to a model."""
from __future__ import annotations

import re

from .brand_media_registry import brand_token

# variant marker -> the token that MUST be present, plus STRONGER markers that must be ABSENT for an exact match
_VARIANT_REQUIRE = {
    "Pro Max": (["promax"], []),
    "Ultra": (["ultra"], []),
    "Pro+": (["proplus", "propls"], ["promax", "ultra"]),
    "Pro": (["pro"], ["promax", "ultra"]),
    "Plus": (["plus"], ["promax", "ultra"]),
    "Max": (["max"], ["promax"]),
    "Air": (["air"], []),
    "FE": (["fe"], []),
    "Lite": (["lite"], []),
    "Neo": (["neo"], []),
    "Edge": (["edge"], []),
    "mini": (["mini"], []),
    "e": (["e"], []),
    "base": ([], ["ultra", "pro", "plus", "max", "fe", "lite", "edge", "neo", "mini", "air"]),
}
_ALL_NETWORK = ("5g", "4g")


def _alnum(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def core_model_tokens(brand: str, model: str) -> list:
    """The significant model designation token(s) that must appear in an official asset URL."""
    n = (model or "").lower()
    if brand == "Apple":
        m = re.search(r"iphone\s*(\d{1,2}e?)", n)
        if m:
            return ["iphone" + m.group(1)]
        return ["iphoneair"] if "air" in n else []
    if brand == "Samsung":
        m = re.search(r"galaxy\s+([a-z]\d+[a-z]?|z\s*fold\s*\d+|z\s*flip\s*\d+)", n)
        return ["galaxy" + _alnum(m.group(1))] if m else []
    # Xiaomi / Redmi / POCO
    m = re.search(r"(poco|redmi|xiaomi)\s+((?:note\s*)?[a-z]?\d+[a-z]?)", n)
    return [_alnum(m.group(0))] if m else []


def _variant_marker(model: str) -> str:
    from v63.canonical_normalizer import extract_variant
    v = extract_variant("", model)
    for part in v.split():
        if part not in ("5G", "4G"):
            return part if part in _VARIANT_REQUIRE else ("base" if part == "base" else part)
    return "base"


def _network(model: str) -> str:
    n = (model or "").lower()
    if re.search(r"\b5g\b", n):
        return "5g"
    if re.search(r"\b4g\b", n):
        return "4g"
    return ""


def validate(brand: str, model: str, url: str) -> int:
    """Return a positive score for an exact brand+generation+variant match; <=0 (reject) otherwise."""
    if brand == "Apple":
        try:
            from multi_source_media_resolver import score_model_exactness
            return score_model_exactness(url, model)
        except Exception:
            pass
    u = _alnum(url)
    bt = brand_token(brand)
    if bt and bt not in u and not any(_alnum(d) in u for d in ()):  # brand token required
        # Samsung assets may carry 'galaxy' or 'samsung'; accept either
        if not (brand == "Samsung" and "samsung" in u):
            return -3
    core = core_model_tokens(brand, model)
    if not core:
        return 0
    if not any(c in u for c in core):
        return -3           # wrong generation / model designation
    score = 3
    marker = _variant_marker(model)
    require, forbid = _VARIANT_REQUIRE.get(marker, ([], []))
    if require and not any(r in u for r in require):
        return -3           # required variant token missing
    for f in forbid:
        if f in u and f not in "".join(require):
            return -3       # stronger/other variant token present
    score += 1 if require else 0
    net = _network(model)
    if net:
        other = "4g" if net == "5g" else "5g"
        if other in u and net not in u:
            return -3       # 4G/5G mismatch
        if net in u:
            score += 1
    return score
