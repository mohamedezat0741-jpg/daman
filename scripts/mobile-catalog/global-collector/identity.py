"""GMC Global Collector — exact variant identity binding + official identity resolution (Issues 1 & 2, PURE).

The Master Catalog is a seed, never proof. An image is bound to a model only at EXACT strength (SKU / model-code /
canonical-variant); family-only and numeric-only are weak and force human review. Variant equality is symmetric: an
`iPhone 17` asset never satisfies `iPhone 17 Pro`, and a `Pro` asset never satisfies `Pro Max`.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from collector_core import IdentityMatchStrength, IdentityStatus, IdentityRecord, sha256_hex

# canonical variant markers (single-word after normalizing "+" -> " plus "). "e" is a marker (e.g. iPhone Xe-style),
# but a number-attached e like "17e" stays inside the number token and is handled by number equality.
_MARKERS = {"pro", "max", "plus", "ultra", "edge", "fe", "mini", "air", "e"}
_NETWORK = {"5g", "4g"}
# generic family words shared by a whole brand line — they never distinguish two models, so they are excluded from the
# symmetric "distinguishing family word" equality (but still count for the FAMILY_ONLY fallback).
_GENERIC_FAMILY = {"galaxy", "iphone", "redmi", "xiaomi", "poco", "mi", "samsung", "apple", "phone", "smartphone", "series"}
# URL/path/format/marketing noise that appears in asset URLs but never distinguishes a MODEL — stripped before the
# symmetric distinguishing-family equality so an asset URL's structure can't create a false mismatch.
_NOISE = {
    "https", "http", "www", "com", "org", "net", "io", "co", "uk", "eg", "us", "en", "global", "content", "dam",
    "images", "image", "img", "imgs", "static", "cdn", "assets", "asset", "media", "overview", "gallery", "hero",
    "product", "products", "smartphones", "smartphone", "phone", "phones", "pim", "pdp", "sku", "is", "highlights",
    "highligh", "colors", "color", "finish", "front", "back", "device", "render", "packshot", "png", "jpg", "jpeg",
    "webp", "avif", "gif", "large", "medium", "small", "thumb", "thumbnail", "spec", "specs", "buy", "shop", "store",
    "the", "and", "for", "with", "all", "new", "official", "smartphone", "sm", "gsmb", "kv", " special", "reviews",
    # colours / finishes (appear in Samsung PDP slugs; never distinguish a MODEL)
    "black", "white", "gray", "grey", "silver", "blue", "green", "navy", "lime", "lavender", "graphite", "violet",
    "titanium", "awesome", "light", "dark", "mist", "cream", "gold", "pink", "peach", "yellow", "olive", "iceblue",
    "mint", "sage", "coral", "amber", "sandstone", "lilac", "lemon", "graygreen", "gb", "tb", "denim", "marble",
    "midnight", "starlight", "purple", "red", "orange", "teal", "bronze", "phantom", "cobalt", "onyx", "opal",
}


@dataclass
class VariantSignature:
    numbers: frozenset
    markers: frozenset
    network: str | None
    family_words: frozenset

    def distinguishing(self) -> frozenset:
        return frozenset(self.family_words - _GENERIC_FAMILY - _NOISE)


def variant_signature(text: str) -> VariantSignature:
    t = (text or "").lower().replace("+", " plus ")
    t = re.sub(r"[^a-z0-9]+", " ", t)
    numbers, markers, family = set(), set(), set()
    network = None
    for w in t.split():
        if w in _NETWORK:
            network = w
        elif w in _MARKERS:
            markers.add(w)
        elif any(c.isdigit() for c in w):
            # a long mixed alpha+digit token is a CDN/content hash, not a model number -> ignore entirely.
            if len(w) >= 7 and any(c.isalpha() for c in w):
                continue
            numbers.add(w)
        elif len(w) > 1:
            family.add(w)
    return VariantSignature(frozenset(numbers), frozenset(markers), network, frozenset(family))


def _flat(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def identity_match_strength(device_model: str, asset_text: str, resolved_sku: str = "", resolved_model_code: str = "") -> tuple[IdentityMatchStrength, str]:
    """Bind an asset (url/filename/metadata) to the device model. Returns (strength, evidence)."""
    dev = variant_signature(device_model)
    asset = variant_signature(asset_text)
    flat = _flat(asset_text)

    if resolved_sku and _flat(resolved_sku) and _flat(resolved_sku) in flat:
        return (IdentityMatchStrength.EXACT_SKU, f"exact sku {resolved_sku} in asset")
    if resolved_model_code and _flat(resolved_model_code) and _flat(resolved_model_code) in flat:
        return (IdentityMatchStrength.EXACT_MODEL_CODE, f"exact model code {resolved_model_code} in asset")

    shared_num = dev.numbers & asset.numbers
    network_ok = dev.network is None or asset.network is None or dev.network == asset.network
    disting_equal = dev.distinguishing() == asset.distinguishing()

    # both sides carry a model number -> they must share it (and the distinguishing family word) or it's a DIFFERENT model
    if dev.numbers and asset.numbers:
        if shared_num and disting_equal:
            if dev.markers == asset.markers and network_ok:
                return (IdentityMatchStrength.EXACT_CANONICAL_VARIANT, f"exact variant: num={sorted(shared_num)} markers={sorted(dev.markers)} net={dev.network}")
            if not asset.markers and network_ok:
                return (IdentityMatchStrength.NUMERIC_ONLY, f"numeric-only: asset lacks variant markers {sorted(dev.markers)}")
            return (IdentityMatchStrength.NO_MATCH, f"variant conflict: asset markers {sorted(asset.markers)} vs device {sorted(dev.markers)} / net {asset.network} vs {dev.network}")
        return (IdentityMatchStrength.NO_MATCH, f"different model number: device {sorted(dev.numbers)} vs asset {sorted(asset.numbers)} (or distinguishing family)")
    # at least one side has NO model number -> at best a generic family asset (never exact)
    if not asset.numbers and (dev.family_words & asset.family_words):
        return (IdentityMatchStrength.FAMILY_ONLY, f"family-only: shared {sorted(dev.family_words & asset.family_words)}, asset has no model number")
    if not dev.numbers and (dev.family_words & asset.family_words):
        return (IdentityMatchStrength.FAMILY_ONLY, f"family-only: device model has no number token")
    return (IdentityMatchStrength.NO_MATCH, "no shared model number or family")


# ── official identity resolution (Issue 1) ─────────────────────────────────────────────────────────────
def resolve_identity(
    requested_model: str,
    product_url: str = "",
    resolved_official_name: str = "",
    resolved_model_code: str = "",
    resolved_sku: str = "",
    resolved_region: str = "",
    evidence_url: str = "",
    evidence_text: str = "",
    blocked: bool = False,
    future_or_unverified: bool = False,
) -> IdentityRecord:
    """Classify the OFFICIAL identity of a requested model from resolver evidence. Presence in the Excel file is NEVER
    proof — only an official product URL / model-code / sku that exact-binds to the requested model confirms it."""
    rec = IdentityRecord(requested_commercial_model=requested_model, resolved_official_name=resolved_official_name,
                         resolved_model_code=resolved_model_code, resolved_sku=resolved_sku, resolved_region=resolved_region,
                         resolved_product_url=product_url, identity_evidence_url=evidence_url or product_url)
    if blocked:
        rec.identity_status = IdentityStatus.SOURCE_BLOCKED
        return rec
    if future_or_unverified:
        rec.identity_status = IdentityStatus.FUTURE_OR_UNVERIFIED_MODEL
        return rec
    if not product_url and not resolved_model_code and not resolved_sku:
        rec.identity_status = IdentityStatus.MODEL_NOT_FOUND_OFFICIALLY
        return rec

    bind_text = " ".join([product_url, resolved_official_name, evidence_text])
    strength, evidence = identity_match_strength(requested_model, bind_text, resolved_sku, resolved_model_code)
    rec.identity_match_tokens = sorted(variant_signature(requested_model).numbers | variant_signature(requested_model).markers)
    rec.identity_evidence_hash = sha256_hex(f"{requested_model}|{bind_text}|{strength.value}")
    if strength in (IdentityMatchStrength.EXACT_SKU, IdentityMatchStrength.EXACT_MODEL_CODE):
        rec.identity_status = IdentityStatus.OFFICIAL_MODEL_AND_SKU_CONFIRMED if resolved_sku else IdentityStatus.OFFICIAL_MODEL_CONFIRMED
        rec.identity_confidence = 1.0
    elif strength == IdentityMatchStrength.EXACT_CANONICAL_VARIANT:
        rec.identity_status = IdentityStatus.OFFICIAL_MODEL_CONFIRMED
        rec.identity_confidence = 0.95
    elif strength == IdentityMatchStrength.NUMERIC_ONLY:
        rec.identity_status = IdentityStatus.AMBIGUOUS_OFFICIAL_MATCH
        rec.identity_confidence = 0.5
    elif strength == IdentityMatchStrength.FAMILY_ONLY:
        rec.identity_status = IdentityStatus.OFFICIAL_FAMILY_ONLY
        rec.identity_confidence = 0.3
    else:
        rec.identity_status = IdentityStatus.MODEL_NOT_FOUND_OFFICIALLY
        rec.identity_confidence = 0.0
    return rec
