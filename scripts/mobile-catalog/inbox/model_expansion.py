"""Safe expansion of combined supplier model claims. Splits real model lists while NEVER wrongly splitting Pro+,
hyphenated model codes, parenthetical annotations, storage variants, or years. Preserves the original combined claim,
every expanded token, and extracted model codes with brand context.
"""
from __future__ import annotations

import re

_BRANDS = ("iPhone", "Galaxy", "Redmi", "POCO", "OPPO", "realme", "vivo", "Honor", "Huawei", "Xiaomi", "Infinix",
           "Tecno", "Nokia", "Motorola", "Moto", "OnePlus", "Pixel")
_CODE = re.compile(r"^(?:[A-Z]{2,3}-?[A-Z]?\d{2,4}[A-Z0-9]*|[A-Z]\d{3}[A-Z]?|CPH\d{3,4})$")
_STORAGE = re.compile(r"^\d+\s*(?:GB|TB)$", re.I)
_YEAR = re.compile(r"^(?:19|20)\d{2}$")
_PURE_VARIANT = re.compile(r"^(?:4G|5G|Pro\+?|Pro\s*Max|Ultra|Plus|Max|Mini|Air|Lite|FE|Neo|Turbo|GT|NFC)(?:\s+(?:4G|5G|NFC))?$", re.I)
_BRAND_RE = re.compile(r"^(" + "|".join(_BRANDS) + r")\b", re.I)


def _brand_series(token: str):
    """Return (brand, full_series) context, e.g. 'Redmi Note 11 4G' -> ('Redmi','Redmi Note 11')."""
    if not _BRAND_RE.match(token):
        return "", ""
    words = token.split()
    keep = [words[0]]
    for w in words[1:]:
        if re.match(r"^(Pro\+?|Pro|Max|Ultra|Plus|Mini|Air|Lite|FE|Neo|Turbo|GT|4G|5G|NFC)$", w, re.I):
            break
        keep.append(w)
    return words[0], " ".join(keep)


def _qualify(brand: str, full_series: str, token: str) -> str:
    if _BRAND_RE.match(token):
        return token                                     # already brand-qualified
    if _PURE_VARIANT.match(token):
        return (full_series + " " + token).strip() if full_series else token   # '5G' -> 'Redmi Note 11 5G'
    if re.match(r"^[A-Za-z]?\d", token):
        return (brand + " " + token).strip() if brand else token               # '12 Pro'/'A12 Nacho' -> brand + token
    return token


def expand_claim(claim: str, brand_hint: str = "") -> dict:
    original = claim or ""
    # 1) preserve parenthetical model codes, then strip the parentheticals for splitting
    codes = []
    for grp in re.findall(r"\(([^)]*)\)", original):
        codes += re.findall(r"\b(?:[A-Z]{2,3}-?[A-Z]?\d{2,4}[A-Z0-9]*|[A-Z]\d{3}[A-Z]?|CPH\d{3,4})\b", grp)
    stripped = re.sub(r"\s*\([^)]*\)\s*", " ", original)
    # 2) top-level split on ; , | and 'and' (NOT '/', handled below; '+' never a delimiter -> Pro+ safe)
    parts = [p.strip() for p in re.split(r"\s*[;,|]\s*|\s+\band\b\s+", stripped) if p.strip()]
    tokens = []
    for p in parts:
        if "/" in p and not re.search(r"\d+\s*(?:GB|TB)\s*/", p, re.I) and not re.search(r"[A-Z]{2,3}-\w*/", p):
            tokens += [s.strip() for s in p.split("/") if s.strip()]   # e.g. A12/A12 Nacho, 4G/5G
        else:
            tokens.append(p)
    # 3) classify + carry brand/series context; drop codes/storage/years from model names
    expanded, brand_ctx, series_ctx = [], "", ""
    for t in tokens:
        if _CODE.match(t):
            codes.append(t); continue
        if _STORAGE.match(t) or _YEAR.match(t):
            continue
        full = _qualify(brand_ctx, series_ctx, t)
        expanded.append(full)
        b, s = _brand_series(full)
        if b:
            brand_ctx, series_ctx = b, s
    seen, uniq_models = set(), []
    for m in expanded:
        if m.lower() not in seen:
            seen.add(m.lower()); uniq_models.append(m)
    return {"original_claim": original, "expanded_models": uniq_models,
            "model_codes": sorted(set(codes)), "brand_context": brand_hint}
