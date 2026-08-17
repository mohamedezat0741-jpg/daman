"""V6.4 per-brand official source strategy — deterministic source URL order. Official manufacturer domains only."""
from __future__ import annotations

import re


def _slug(model: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (model or "").lower()).strip("-")


def build_sources(brand: str, model: str, region: str, official_source_url: str = "") -> list:
    """Return [(source_type, url)] in deterministic order. The record's preserved official_source_url is source 1."""
    out = []
    if official_source_url:
        out.append(("PRESERVED_OFFICIAL", official_source_url))
    slug = _slug(model)
    rp = "" if region in ("us", "global", "", None) else region + "/"
    if brand == "Apple":
        try:
            from multi_source_media_resolver import build_sources as apple_sources
            out += apple_sources(model, "us")
        except Exception:
            out.append(("APPLE_PRODUCT", f"https://www.apple.com/{slug}/"))
    elif brand == "Samsung":
        g = re.search(r"galaxy-([a-z])\d", slug)
        series = f"galaxy-{g.group(1)}" if g else "galaxy-s"
        out += [("SAMSUNG_PRODUCT", f"https://www.samsung.com/{rp or 'us/'}smartphones/{series}/{slug}/"),
                ("SAMSUNG_SERIES", f"https://www.samsung.com/{rp or 'us/'}smartphones/{series}/"),
                ("SAMSUNG_NEWSROOM", "https://news.samsung.com/global/")]
    elif brand == "POCO":
        out += [("POCO_PRODUCT", f"https://www.poco.net/global/product/{slug}/"),
                ("POCO_LISTING", "https://www.poco.net/global/product/")]
    elif brand in ("Xiaomi", "Redmi"):
        out += [("MI_PRODUCT", f"https://www.mi.com/global/product/{slug}/"),
                ("MI_LISTING", "https://www.mi.com/global/phone/"),
                ("MI_GLOBAL", "https://www.mi.com/global/")]
    return out


def classify_source(url: str) -> str:
    u = (url or "").lower()
    for tok, name in (("news.samsung", "SAMSUNG_NEWSROOM"), ("support.apple", "APPLE_SUPPORT"), ("/newsroom", "NEWSROOM"),
                      ("samsung.com", "SAMSUNG"), ("poco.net", "POCO"), ("mi.com", "XIAOMI"), ("apple.com", "APPLE")):
        if tok in u:
            return name
    return "OFFICIAL"
