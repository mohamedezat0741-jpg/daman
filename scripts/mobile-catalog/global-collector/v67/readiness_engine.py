"""V6.7 readiness engine — corroboration-gated final readiness.

States: CATALOG_COMPLETE / CATALOG_USABLE / CATALOG_USABLE_WITH_GAPS / IDENTITY_ONLY_CORROBORATED /
        IDENTITY_ONLY_UNCORROBORATED / REVIEW_REQUIRED.

Hard rules:
  * an identity conflict / unsafe duplicate / material-variant conflict -> REVIEW_REQUIRED (only these).
  * missing image / SKU / colours / storage ALONE never yields REVIEW_REQUIRED.
  * an UNCORROBORATED record (internal-seed-only or single-supplier) can NEVER be CATALOG_* — it stays
    IDENTITY_ONLY_UNCORROBORATED regardless of how much seed/supplier enrichment it carries.
"""
from __future__ import annotations

from v66 import evidence_tiers as T
from v67 import corroboration_engine as CORR

CATALOG_COMPLETE = "CATALOG_COMPLETE"
CATALOG_USABLE = "CATALOG_USABLE"
CATALOG_USABLE_WITH_GAPS = "CATALOG_USABLE_WITH_GAPS"
IDENTITY_ONLY_CORROBORATED = "IDENTITY_ONLY_CORROBORATED"
IDENTITY_ONLY_UNCORROBORATED = "IDENTITY_ONLY_UNCORROBORATED"
REVIEW_REQUIRED = "REVIEW_REQUIRED"

_CORE = ("display_size", "chipset", "battery", "rear_camera", "os", "resolution", "display_type")

# readiness states considered import-review-ready
IMPORT_REVIEW_READY = (CATALOG_COMPLETE, CATALOG_USABLE)


def _n_specs(specs: dict) -> int:
    return sum(1 for f in _CORE if specs.get(f))


def assess(record: dict) -> dict:
    """record needs: trust_state/corroboration_level, specifications{}, colors/storage/ram lists, primary_image,
    review_reasons[]. Returns {readiness, reasons[]}."""
    if record.get("review_reasons"):
        return {"readiness": REVIEW_REQUIRED, "reasons": list(record["review_reasons"])}

    level = record.get("corroboration_level")
    corroborated = level in CORR.CORROBORATED_LEVELS
    if not corroborated:
        # internal-seed-only OR single-supplier: never import-review-ready
        return {"readiness": IDENTITY_ONLY_UNCORROBORATED,
                "reasons": ["internal_seed_only" if level == CORR.INTERNAL_SEED_UNCORROBORATED else "single_supplier_uncorroborated"]}

    specs = record.get("specifications", {})
    n = _n_specs(specs)
    prim = record.get("primary_image")
    has_options = bool(record.get("colors") or record.get("storage_options") or record.get("ram_options"))
    media_tier = (prim or {}).get("media_tier")
    strong_prov = record.get("strongest_tier") in (T.TIER_1, T.TIER_2)

    if prim and n >= 3 and strong_prov and media_tier in (T.TIER_1, T.TIER_2):
        return {"readiness": CATALOG_COMPLETE, "reasons": []}
    if n >= 3:
        return {"readiness": CATALOG_USABLE, "reasons": ["image_optional", "sku_optional"]}
    if n >= 1 or has_options:
        gaps = []
        if n == 0:
            gaps.append("specifications_partial")
        if not prim:
            gaps.append("image_missing")
        return {"readiness": CATALOG_USABLE_WITH_GAPS, "reasons": gaps or ["partial_enrichment"]}
    return {"readiness": IDENTITY_ONLY_CORROBORATED, "reasons": ["enrichment_incomplete"]}
