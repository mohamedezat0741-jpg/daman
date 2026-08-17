"""V6.6 readiness engine — assign a readiness state from evidence layers.

States: CATALOG_COMPLETE / CATALOG_USABLE / CATALOG_USABLE_WITH_GAPS / IDENTITY_ONLY / REVIEW_REQUIRED
        (+ AUTO_DISCOVERED_CANONICAL_CANDIDATE / AUTO_DISCOVERED_BRAND_CANDIDATE assigned upstream).

Hard rule: a missing image / SKU / colour / storage ALONE never yields REVIEW_REQUIRED. REVIEW_REQUIRED comes only
from an identity collision, duplicate ambiguity, wrong brand/generation/variant, unresolvable source conflict, or
unsafe image ownership.
"""
from __future__ import annotations

from v66 import evidence_tiers as T

CATALOG_COMPLETE = "CATALOG_COMPLETE"
CATALOG_USABLE = "CATALOG_USABLE"
CATALOG_USABLE_WITH_GAPS = "CATALOG_USABLE_WITH_GAPS"
IDENTITY_ONLY = "IDENTITY_ONLY"
REVIEW_REQUIRED = "REVIEW_REQUIRED"

# a small set of "useful core" spec fields; presence of a few makes a record more than identity-only
_CORE = ("display_size", "chipset", "battery", "rear_camera", "os", "resolution", "display_type")


def _has_useful_specs(specs: dict) -> int:
    return sum(1 for f in _CORE if specs.get(f))


def assess(record: dict) -> dict:
    """Return {readiness, reasons[]}. `record` is a reconciled catalog record."""
    reasons = []
    # REVIEW is driven ONLY by hard blockers set upstream
    if record.get("review_reasons"):
        return {"readiness": REVIEW_REQUIRED, "reasons": list(record["review_reasons"])}

    identity_ok = bool(record.get("brand") and record.get("commercial_model") and record.get("variant"))
    if not identity_ok:
        return {"readiness": REVIEW_REQUIRED, "reasons": ["identity_incomplete"]}

    specs = record.get("specifications", {})
    n_specs = _has_useful_specs(specs)
    primary = record.get("primary_image")
    has_media = bool(primary)
    media_tier = (primary or {}).get("media_tier")
    strong_identity = record.get("identity_tier") in (T.TIER_1, T.TIER_2)

    if has_media and n_specs >= 3 and strong_identity and media_tier in (T.TIER_1, T.TIER_2):
        return {"readiness": CATALOG_COMPLETE, "reasons": []}
    if n_specs >= 3 and (media_tier in (T.TIER_1, T.TIER_2) or has_media):
        return {"readiness": CATALOG_USABLE, "reasons": ["optional_sku_gaps_allowed"]}
    # any enrichment beyond bare identity (a verified image OR at least one useful spec) -> usable with gaps
    if n_specs >= 1 or (has_media and media_tier in (T.TIER_1, T.TIER_2)):
        gaps = []
        if not has_media:
            gaps.append("image_missing")
        if n_specs == 0:
            gaps.append("specifications_missing")
        if not record.get("storage_options"):
            gaps.append("storage_missing")
        return {"readiness": CATALOG_USABLE_WITH_GAPS, "reasons": gaps or ["partial_specs"]}
    return {"readiness": IDENTITY_ONLY, "reasons": ["enrichment_incomplete"]}
