"""GMC Global Collector — FAIL-CLOSED image validator.

An image is ACCEPTED only when it is provably an exact official packshot / official product-gallery asset bound to the
device's model/SKU. Everything else is rejected or flagged. When in doubt -> reject (fail closed). No image is ever
fabricated; hashes are computed from real bytes only.
"""
from __future__ import annotations

import io
import re
from dataclasses import dataclass

from collector_core import ImageEvidence, ImageStatus, IdentityMatchStrength, ACCEPTING_STRENGTHS, WEAK_STRENGTHS, sha256_hex
from identity import identity_match_strength

# tokens that mark a NON-packshot marketing/editorial asset (URL or alt text) -> reject.
_LIFESTYLE_TOKENS = (
    "lifestyle", "campaign", "kv", "hero", "banner", "feature", "ambient", "people", "person", "hand",
    "model-shot", "editorial", "story", "promo", "teaser", "wallpaper", "background", "environment",
    "chapternav", "nav_", "navigation", "screenshot", "screen-", "-ui-", "accessor", "icon", "logo", "sprite", "swatch",
)
_CAMERA_SAMPLE_TOKENS = ("camera-sample", "photo-sample", "shot-on", "sample-photo", "dxomark", "imagesample", "gallery-photo")
# tokens that positively indicate a product packshot / product image.
_PACKSHOT_TOKENS = ("packshot", "product", "gallery", "front", "back", "device", "pdp", "sku", "render", "-p6pim", "pim")

_MIN_DIM = 200          # official packshots are not thumbnails
_MAX_ASPECT = 2.4       # banners/lifestyle are wide; packshots are near-square/portrait


@dataclass
class ImageCandidate:
    source_url: str
    collection_method: str
    data: bytes | None = None
    alt_text: str = ""


def _decode_dims(data: bytes | None) -> tuple[int | None, int | None]:
    if not data:
        return (None, None)
    try:
        from PIL import Image
        with Image.open(io.BytesIO(data)) as im:
            return (im.width, im.height)
    except Exception:
        return (None, None)


def _phash(data: bytes | None) -> str | None:
    if not data:
        return None
    try:
        from PIL import Image
        import imagehash
        with Image.open(io.BytesIO(data)) as im:
            return str(imagehash.phash(im.convert("RGB")))
    except Exception:
        return None


def _has_token(hay: str, tokens: tuple[str, ...]) -> str | None:
    for t in tokens:
        if t in hay:
            return t
    return None


def selection_score(url: str, status: "ImageStatus | None" = None) -> int:
    """Phase 5 ordering (provenance stays mandatory; this only ranks among ACCEPTED assets)."""
    u = (url or "").lower()
    if any(k in u for k in ("front-back", "combination", "frontback")):
        return 100
    if "front" in u:
        return 90
    if "back" in u:
        return 80
    if any(k in u for k in ("color", "finish", "colour")):
        return 70
    if "gallery" in u:
        return 60
    return 50


def classify_image(
    candidate: ImageCandidate,
    device_model: str,
    resolved_sku: str = "",
    resolved_model_code: str = "",
    seen_sha: dict[str, str] | None = None,
    seen_phash: dict[str, str] | None = None,
    this_device_id: str = "",
    prefer_packshot: bool = True,
    pdp_asset: bool = False,
    identity_confirmed: bool = False,
    discovery_method: str = "",
    manifest_ref: str = "",
    pdp_url: str = "",
) -> ImageEvidence:
    """Classify one candidate image with EXACT variant binding. Only EXACT_SKU / EXACT_MODEL_CODE /
    EXACT_CANONICAL_VARIANT can be accepted; FAMILY_ONLY / NUMERIC_ONLY become WEAK_MATCH_REVIEW_REQUIRED (never
    COLLECTED). `seen_sha`/`seen_phash` map hash -> device already accepting it, so a reused asset across DIFFERENT
    devices is flagged DUPLICATE_IMAGE_REVIEW_REQUIRED (fail closed)."""
    url = candidate.source_url or ""
    hay = f"{url} {candidate.alt_text}".lower()
    ev = ImageEvidence(source_url=url, collection_method=candidate.collection_method, image_status=ImageStatus.MISSING_EXACT_IMAGE)

    # 1) editorial / lifestyle / camera-sample -> reject outright
    lt = _has_token(hay, _LIFESTYLE_TOKENS)
    if lt:
        ev.image_status = ImageStatus.REJECTED_LIFESTYLE_IMAGE
        ev.reject_reason = f"lifestyle/editorial token: {lt}"
        return ev
    ct = _has_token(hay, _CAMERA_SAMPLE_TOKENS)
    if ct:
        ev.image_status = ImageStatus.REJECTED_LIFESTYLE_IMAGE
        ev.reject_reason = f"camera-sample token: {ct}"
        return ev

    # 2) EXACT variant binding (fail closed). Weak/no matches never reach acceptance UNLESS the asset carries a full
    #    confirmed-PDP provenance chain (Phase 2/3): an exact-confirmed PDP whose media manifest lists this asset.
    strength, evidence = identity_match_strength(device_model, f"{url} {candidate.alt_text}", resolved_sku, resolved_model_code)
    ev.model_match_evidence = evidence
    ev.match_strength = strength.value
    if strength == IdentityMatchStrength.NO_MATCH:
        # a DIFFERENT-numbered asset is never rescued by PDP provenance (it's shared/wrong-model).
        ev.image_status = ImageStatus.REJECTED_MODEL_MISMATCH
        ev.reject_reason = evidence
        return ev
    if strength in WEAK_STRENGTHS:
        if pdp_asset and identity_confirmed and discovery_method and manifest_ref:
            strength = IdentityMatchStrength.EXACT_CONFIRMED_PDP_ASSET
            ev.match_strength = strength.value
            ev.asset_discovery_method = discovery_method
            ev.asset_manifest_ref = manifest_ref
            ev.resolved_pdp_url = pdp_url
            ev.model_match_evidence = f"confirmed-PDP media asset ({evidence})"
        else:
            ev.image_status = ImageStatus.WEAK_MATCH_REVIEW_REQUIRED
            ev.reject_reason = evidence + " (no confirmed-PDP provenance)"
            return ev

    # 3) real bytes required to accept (compute true hashes + dims)
    if candidate.data:
        ev.image_sha256 = sha256_hex(candidate.data)
        ev.perceptual_hash = _phash(candidate.data)
        ev.width, ev.height = _decode_dims(candidate.data)
        if ev.width and ev.height:
            if ev.width < _MIN_DIM or ev.height < _MIN_DIM:
                ev.image_status = ImageStatus.MISSING_EXACT_IMAGE
                ev.reject_reason = f"below minimum dimension {ev.width}x{ev.height}"
                return ev
            aspect = max(ev.width, ev.height) / max(1, min(ev.width, ev.height))
            if aspect > _MAX_ASPECT:
                ev.image_status = ImageStatus.REJECTED_LIFESTYLE_IMAGE
                ev.reject_reason = f"banner-like aspect ratio {aspect:.2f}"
                return ev
        # 4) duplicate across DIFFERENT devices -> review required (unless a proven variant of the same device)
        if seen_sha is not None and ev.image_sha256 in seen_sha and seen_sha[ev.image_sha256] != this_device_id:
            ev.image_status = ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED
            ev.duplicate_cluster = seen_sha[ev.image_sha256]
            ev.reject_reason = f"identical bytes already accepted for {seen_sha[ev.image_sha256]}"
            return ev
        if seen_phash is not None and ev.perceptual_hash and ev.perceptual_hash in seen_phash and seen_phash[ev.perceptual_hash] != this_device_id:
            ev.image_status = ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED
            ev.duplicate_cluster = seen_phash[ev.perceptual_hash]
            ev.reject_reason = f"near-identical (phash) to {seen_phash[ev.perceptual_hash]}"
            return ev

    # 5) accept ONLY with real, verifiable bytes (fail closed: no bytes -> cannot verify -> not accepted)
    if not candidate.data:
        ev.image_status = ImageStatus.MISSING_EXACT_IMAGE
        ev.reject_reason = "no image bytes to verify (download failed/absent)"
        return ev
    is_packshot = _has_token(hay, _PACKSHOT_TOKENS) is not None
    ev.image_status = ImageStatus.EXACT_OFFICIAL_PACKSHOT if (is_packshot and prefer_packshot) else ImageStatus.OFFICIAL_PRODUCT_GALLERY
    ev.selection_score = selection_score(url)
    if pdp_asset and not ev.resolved_pdp_url:
        ev.asset_discovery_method = ev.asset_discovery_method or discovery_method
        ev.asset_manifest_ref = ev.asset_manifest_ref or manifest_ref
        ev.resolved_pdp_url = pdp_url
    # record the winning image into the seen maps so later devices can detect reuse
    if candidate.data:
        if seen_sha is not None and ev.image_sha256:
            seen_sha.setdefault(ev.image_sha256, this_device_id)
        if seen_phash is not None and ev.perceptual_hash:
            seen_phash.setdefault(ev.perceptual_hash, this_device_id)
    return ev


def choose_best(images: list[ImageEvidence]) -> ImageEvidence | None:
    """Best accepted image: exact packshot > official gallery; largest area wins ties."""
    accepted = [i for i in images if i.image_status in (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY)]
    if not accepted:
        return None
    def score(i: ImageEvidence) -> tuple[int, int, int]:
        rank = 2 if i.image_status == ImageStatus.EXACT_OFFICIAL_PACKSHOT else 1
        area = (i.width or 0) * (i.height or 0)
        return (i.selection_score, rank, area)
    return sorted(accepted, key=score, reverse=True)[0]
