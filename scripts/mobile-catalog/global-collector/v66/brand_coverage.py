"""V6.6 brand coverage — per-brand aggregate stats that must reconcile with the global catalog totals."""
from __future__ import annotations

from collections import Counter

from v66 import readiness_engine as R


def brand_report(brand: str, records: list) -> dict:
    rs = [r for r in records if r["brand"] == brand]
    by_state = Counter(r.get("readiness") for r in rs)
    by_tier = Counter(r.get("identity_tier") for r in rs)
    with_images = sum(1 for r in rs if r.get("primary_image"))
    with_specs = sum(1 for r in rs if r.get("specifications"))
    return {
        "brand": brand,
        "canonical_models": len(rs),
        "catalog_complete": by_state.get(R.CATALOG_COMPLETE, 0),
        "catalog_usable": by_state.get(R.CATALOG_USABLE, 0),
        "catalog_usable_with_gaps": by_state.get(R.CATALOG_USABLE_WITH_GAPS, 0),
        "identity_only": by_state.get(R.IDENTITY_ONLY, 0),
        "review_required": by_state.get(R.REVIEW_REQUIRED, 0),
        "with_images": with_images,
        "without_images": len(rs) - with_images,
        "with_specifications": with_specs,
        "by_tier": {k: v for k, v in by_tier.items() if k},
    }


def all_brand_reports(records: list) -> list:
    brands = sorted({r["brand"] for r in records})
    return [brand_report(b, records) for b in brands]
