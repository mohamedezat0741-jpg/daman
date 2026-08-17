"""V6.6 media normalizer — tier-aware media selection. Media is OPTIONAL for catalog usability; still validated when
downloaded. Each accepted asset is explicitly marked with its evidence tier. One primary image maximum per canonical
model; gallery optional. Reuses V6.4 classify / exactness / dedup.
"""
from __future__ import annotations

from v64 import media_classifier as MC
from v64 import exactness_validator as EX
from v64.brand_media_registry import is_official_cdn
from v64.deduplicator import is_cross_model_duplicate, claim, CROSS_MODEL_DUPLICATE
from v66 import evidence_tiers as T

# deterministic primary preference by class
_CLASS_RANK = {"FRONT_BACK_COMPOSITION": 0, "FRONT": 1, "BACK": 2, "HERO_RENDER": 3, "GALLERY_RENDER": 4,
               "OFFICIAL_PRODUCT_RENDER": 5, "GALLERY": 6}


def media_tier(brand: str, url: str, source_tier: str) -> str:
    """A manufacturer-CDN asset is Tier 1 regardless of the record's other fields; otherwise it inherits the source tier."""
    if is_official_cdn(brand, url):
        return T.TIER_1
    return source_tier or T.TIER_3


def candidate(brand: str, model: str, url: str, source_tier: str) -> dict | None:
    """Build a media candidate if the URL is a plausible primary-class packshot for this model."""
    if not url:
        return None
    cls = MC.classify(url)
    if not cls.get("is_primary_class"):
        return None
    ex = EX.validate(brand, model, url)
    tier = media_tier(brand, url, source_tier)
    # official-CDN media requires positive exactness; non-official (tier 2/3) media is accepted but explicitly tiered
    if tier == T.TIER_1 and ex <= 0:
        return None
    return {"asset_url": url, "candidate_class": cls.get("candidate_class", "GALLERY_RENDER"),
            "exactness": ex, "media_tier": tier, "width": cls.get("hint_wid"), "height": cls.get("hint_hei")}


def _rank(c: dict):
    return (_CLASS_RANK.get(c.get("candidate_class"), 9), T.rank(c.get("media_tier", T.TIER_4)), -(c.get("exactness") or 0),
            -((c.get("width") or 0) * (c.get("height") or 0)))


def select_primary(brand: str, model: str, candidates: list, downloader=None, seen_shas: dict | None = None,
                   max_assets: int = 8) -> dict:
    """Pick at most one primary (validate bytes when a downloader is supplied). Returns
    {primary, gallery, media_rows, failures}. Cross-model SHA duplicates are routed to review, never bound."""
    seen_shas = seen_shas if seen_shas is not None else {}
    ranked = sorted([c for c in candidates if c], key=_rank)[:max_assets]
    primary, gallery, failures, media_rows = None, [], [], []

    for c in ranked:
        row = {"brand": brand, "commercial_model": model, **c}
        if downloader is not None and c.get("media_tier") == T.TIER_1:
            from v64.downloader import fetch_and_validate
            res = fetch_and_validate(c["asset_url"], downloader)
            if not res.get("ok"):
                failures.append({"brand": brand, "commercial_model": model, "asset_url": c["asset_url"], "code": res.get("code", "FETCH_FAILED")})
                continue
            sha = res["sha256"]
            dup = is_cross_model_duplicate(sha, brand, model, seen_shas)
            if dup:
                failures.append({"brand": brand, "commercial_model": model, "asset_url": c["asset_url"], "code": CROSS_MODEL_DUPLICATE, "owner": dup})
                continue
            claim(sha, brand, model, seen_shas)
            row.update({"image_sha256": sha, "_data": res["data"], "format": res.get("format", "png"),
                        "width": res.get("width"), "height": res.get("height"), "validation": "MODEL_IMAGE_VALIDATED"})
        else:
            row["validation"] = "MODEL_IMAGE_TIER_EVIDENCE" if c.get("media_tier") != T.TIER_1 else "MODEL_IMAGE_OFFICIAL_EVIDENCE"
        if primary is None:
            primary = row
        else:
            gallery.append(row)
        media_rows.append({k: v for k, v in row.items() if k != "_data"})
    return {"primary": primary, "gallery": gallery, "media_rows": media_rows, "failures": failures}
