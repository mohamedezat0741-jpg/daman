"""GMC Global Collector V4 — Apple official media resolver (PURE binding + supervised mode contract).

Apple consolidated PDPs; exact media lives behind the official purchase/configuration flow (part-number/finish
manifests, product-config JSON, official store image endpoints). An Apple asset is accepted ONLY when bound through
official page-specific evidence — never an overview/Compare/family/shared asset. Headless capture is often incomplete;
USER_SUPERVISED_APPLE_STORE lets a human drive the official store while the collector only reads official assets
afterwards (no CAPTCHA bypass, no stealth, no proxy rotation, no automated cart/purchase).
"""
from __future__ import annotations

from collector_core import IdentityMatchStrength

APPLE_OFFICIAL_HOSTS = ("apple.com", "cdn-apple.com", "mzstatic.com", "storeimages.cdn-apple.com")
_REJECT = ("/compare/", "overview", "chapternav", "nav_", "lifestyle", "feature", "hero", "family")


def _official(url: str) -> bool:
    return any(h in (url or "").lower() for h in APPLE_OFFICIAL_HOSTS)


def apple_media_binding(asset_url: str, part_number: str = "", product_config: str = "", media_manifest_url: str = "", page_model_specific: bool = False) -> tuple:
    """Return (IdentityMatchStrength, evidence). Only official hosts + exact page-specific provenance can bind."""
    u = (asset_url or "").lower()
    if not _official(u):
        return (IdentityMatchStrength.NO_MATCH, "non-official host")
    if any(tok in u for tok in _REJECT):
        return (IdentityMatchStrength.NO_MATCH, "overview/compare/family/lifestyle asset rejected")
    pn = (part_number or "").lower().replace("/", "")
    if pn and pn in u.replace("/", ""):
        return (IdentityMatchStrength.EXACT_APPLE_PART_NUMBER, f"asset carries exact part number {part_number}")
    if product_config and page_model_specific and product_config.lower() in u:
        return (IdentityMatchStrength.EXACT_APPLE_PRODUCT_CONFIG, f"exact product configuration {product_config}")
    if media_manifest_url and _official(media_manifest_url) and page_model_specific:
        return (IdentityMatchStrength.EXACT_APPLE_MEDIA_MANIFEST, f"listed in model-specific media manifest {media_manifest_url}")
    return (IdentityMatchStrength.NO_MATCH, "no exact part-number/config/manifest provenance")


def apple_asset_accepted(asset_url: str, **kw) -> bool:
    s, _ = apple_media_binding(asset_url, **kw)
    from collector_core import ACCEPTING_STRENGTHS
    return s in ACCEPTING_STRENGTHS


import re as _re

_VARIANT_TOKENS = {"Pro Max": ("pro", "max"), "Pro": ("pro",), "Plus": ("plus",), "Air": ("air",), "mini": ("mini",), "e": ("e",), "base": ()}


def _asset_tokens(url: str) -> str:
    # normalize the asset path so iphone16promax / iphone-16-pro-max / iphone_16_pro_max all compare equally
    return _re.sub(r"[^a-z0-9]+", "", (url or "").lower())


def apple_image_binding(asset_url: str, model_name: str, generation: str = "", variant: str = "",
                        part_number: str = "", product_config: str = "", media_manifest_url: str = "",
                        page_model_specific: bool = False, served_by_model_page: bool = False) -> tuple:
    """Full Apple image binding. Order of confidence: part-number > product-config > media-manifest >
    canonical-model-asset. A canonical-model asset is accepted ONLY when it is served BY the model-specific page AND
    its path carries the exact generation + ALL variant tokens (so a 'iphone16pro' asset can NEVER bind to Pro Max,
    and a Compare/family/shared asset is rejected). Returns (IdentityMatchStrength, evidence)."""
    # part-number / product-config / media-manifest first (strongest provenance)
    s, ev = apple_media_binding(asset_url, part_number=part_number, product_config=product_config,
                                media_manifest_url=media_manifest_url, page_model_specific=page_model_specific)
    if s in (IdentityMatchStrength.EXACT_APPLE_PART_NUMBER, IdentityMatchStrength.EXACT_APPLE_PRODUCT_CONFIG,
             IdentityMatchStrength.EXACT_APPLE_MEDIA_MANIFEST):
        return (s, ev)
    u = (asset_url or "").lower()
    if not _official(u):
        return (IdentityMatchStrength.NO_MATCH, "non-official host")
    if any(tok in u for tok in _REJECT):
        return (IdentityMatchStrength.NO_MATCH, "overview/compare/family/lifestyle asset rejected")
    if not served_by_model_page or not page_model_specific:
        return (IdentityMatchStrength.NO_MATCH, "asset not served by the exact model-specific page")
    toks = _asset_tokens(asset_url)
    gen = (generation or "").lower()
    if gen and gen not in toks and f"iphone{gen}" not in toks:
        return (IdentityMatchStrength.NO_MATCH, f"asset path lacks generation {generation}")
    required = _VARIANT_TOKENS.get(variant, ())
    if variant == "Pro":
        # a bare 'pro' asset must NOT also be a 'pro max' asset -> require 'pro' present AND 'max' absent
        if "pro" not in toks or "max" in toks or "promax" in toks:
            return (IdentityMatchStrength.NO_MATCH, "Pro asset must carry 'pro' and must not carry 'max'")
    else:
        for t in required:
            if t not in toks:
                return (IdentityMatchStrength.NO_MATCH, f"asset path lacks variant token '{t}' for {variant}")
    return (IdentityMatchStrength.EXACT_APPLE_CANONICAL_MODEL_ASSET,
            f"model-specific page asset carrying gen {generation} + variant {variant}")
