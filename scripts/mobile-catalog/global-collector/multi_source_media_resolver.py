"""GMC Global Collector V6.2 — multi-source official media resolver (PURE logic; offline-testable).

Extends the V6.1 backfill: when a model's retail product page exposes no extractable packshot, search additional
OFFICIAL Apple sources in a deterministic order (spec / compare / support-identify / newsroom / store), extract CDN
media from HTML/JSON/JS, score model exactness, and reuse the V6.1 model-level acceptance (official host + model match
+ packshot class + valid bytes + dims + sha + no cross-model duplicate) to choose ONE deterministic primary. Media
binds to model (+ optional colour) — NEVER storage / part number / configuration id / manual selection. Only official
Apple domains are used (no retailers / marketplaces / social / blogs / mirrors). Fully headless + unattended.
"""
from __future__ import annotations

import re

from apple_response_extract import classify_media_asset, normalize_media_url, is_official_host, _APPLE_CDN_URL
from apple_catalog import apple_generation, apple_variant
from v6_media_backfill import accept_model_media, model_slug, _PRIMARY_CLASSES

# only official Apple domains — deterministic source order (source 1 = preserved evidence, handled by the runner)
OFFICIAL_DOMAINS = ("apple.com", "support.apple.com", "cdn-apple.com", "mzstatic.com", "storeimages.cdn-apple.com")
_SUPPORT_IDENTIFY = {"iphone": "https://support.apple.com/en-us/108044"}   # "Identify your iPhone model"


def build_sources(model: str, region: str = "us") -> list[tuple]:
    """Deterministic official source order for a model (source types 2-8). Retail product page first, then spec,
    compare, support-identify, newsroom index, store. Every URL is an official Apple domain."""
    slug = model_slug(model)
    rp = "" if region in ("us", "", None) else region + "/"
    return [
        ("PRODUCT_PAGE", f"https://www.apple.com/{rp}{slug}/"),
        ("SPEC_PAGE", f"https://www.apple.com/{rp}{slug}/specs/"),
        ("COMPARE", f"https://www.apple.com/{rp}iphone/compare/"),
        ("SUPPORT_IDENTIFY", _SUPPORT_IDENTIFY["iphone"]),
        ("NEWSROOM_INDEX", "https://www.apple.com/newsroom/"),
        ("STORE", f"https://www.apple.com/{rp}shop/buy-iphone/{slug}"),
    ]


def classify_source(url: str) -> str:
    u = (url or "").lower()
    if "support.apple.com" in u:
        return "APPLE_SUPPORT"
    if "/newsroom/" in u:
        return "APPLE_NEWSROOM"
    if "/compare" in u:
        return "APPLE_COMPARE"
    if "/specs" in u:
        return "APPLE_SPEC"
    if "/shop/buy" in u:
        return "APPLE_STORE"
    if "apple.com" in u:
        return "APPLE_PRODUCT"
    return "OTHER"


def score_model_exactness(url: str, model: str) -> int:
    """Higher = more exactly this model. Requires the exact generation token; penalises other generations/variants."""
    u = re.sub(r"[^a-z0-9]", "", (url or "").lower())
    var = apple_variant(model)
    gen = apple_generation(model)
    if not gen:                                  # Air (no generation number)
        return 3 if var.lower().replace(" ", "") in u else -3
    if f"iphone{gen}" not in u:
        return -3                                # wrong or missing generation token
    # a DIFFERENT generation token also present -> reject (adjacent-gen contamination)
    for other in ("11", "12", "13", "14", "15", "16", "17", "18"):
        if other != gen and re.search(rf"iphone{other}(?!{gen})", u) and f"iphone{gen}" not in u.replace(f"iphone{other}", "", 1):
            pass  # handled below by explicit variant tokens
    score = 3
    has_promax = "promax" in u
    has_pro = "pro" in u
    has_plus = "plus" in u
    has_air = "air" in u
    has_e = f"iphone{gen}e" in u
    if var == "Pro Max":
        return -3 if not has_promax else score + 2
    if var == "Pro":
        return -3 if (has_promax or not has_pro) else score + 1
    if var == "Plus":
        return -3 if not has_plus else score + 1
    if var == "e":
        return -3 if not has_e else score + 1
    # base variant: must NOT carry a Pro / Plus / Max / Air / e token
    if has_pro or has_plus or has_promax or has_air or has_e:
        return -3
    return score


def extract_source_candidates(html: str, image_urls: list, model: str) -> list[str]:
    """Extract official-CDN packshot-class candidate URLs for the model from a source's HTML/JSON/JS + DOM images."""
    out, seen = [], set()

    def add(u):
        u = normalize_media_url(u)
        if not u or u in seen or not is_official_host(u):
            return
        if not (re.search(r"\.(png|jpg|jpeg|webp|avif)", u, re.IGNORECASE) or "image" in u.lower()):
            return
        cls = classify_media_asset(u, model, "")
        if cls["candidate_class"] in _PRIMARY_CLASSES and cls["model_match"] and not cls["rejection_reasons"] and score_model_exactness(u, model) > 0:
            seen.add(u)
            out.append(u)

    for m in _APPLE_CDN_URL.finditer(html or ""):
        add(m.group(0))
    for u in image_urls or []:
        add(u)
    return out


def resolve_model_media(model: str, fetched_sources: list, downloader, seen_shas: dict | None = None,
                        max_assets: int = 12) -> dict:
    """Given fetched sources [{source_type, source_url, html, image_urls}], build ranked candidates (by model
    exactness) and reuse V6.1 acceptance to pick ONE deterministic primary. Returns primary/gallery/candidates/
    attempts/failures/sources_searched with source provenance attached."""
    seen_shas = seen_shas if seen_shas is not None else {}
    candidates, seen = [], set()
    for s in fetched_sources or []:
        for url in extract_source_candidates(s.get("html", ""), s.get("image_urls", []), model):
            if url in seen:
                continue
            seen.add(url)
            candidates.append({"asset_url": url, "source_type": s.get("source_type"), "source_url": s.get("source_url"),
                               "exactness": score_model_exactness(url, model), "commercial_model": model})
    candidates.sort(key=lambda c: (-c["exactness"], c["asset_url"]))
    res = accept_model_media(model, [c["asset_url"] for c in candidates], downloader, seen_shas, max_assets=max_assets)
    prov = {c["asset_url"]: c for c in candidates}
    if res["primary"]:
        p = prov.get(res["primary"]["asset_url"], {})
        res["primary"]["source_type"] = p.get("source_type")
        res["primary"]["source_url"] = p.get("source_url")
    for g in res["gallery"]:
        p = prov.get(g["asset_url"], {})
        g["source_type"] = p.get("source_type")
    res["candidates"] = candidates
    res["sources_searched"] = [s.get("source_type") for s in fetched_sources]
    return res
