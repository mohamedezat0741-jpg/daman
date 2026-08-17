"""V6.7 review-queue builder — split the reconciled catalog into the five reviewer buckets by readiness."""
from __future__ import annotations

from v67 import readiness_engine as R


def build(records: list) -> dict:
    ready = [r for r in records if r["readiness"] in (R.CATALOG_COMPLETE, R.CATALOG_USABLE)]
    gaps = [r for r in records if r["readiness"] == R.CATALOG_USABLE_WITH_GAPS]
    id_corr = [r for r in records if r["readiness"] == R.IDENTITY_ONLY_CORROBORATED]
    id_uncorr = [r for r in records if r["readiness"] == R.IDENTITY_ONLY_UNCORROBORATED]
    review = [r for r in records if r["readiness"] == R.REVIEW_REQUIRED]
    return {"ready_for_review": ready, "usable_with_gaps": gaps, "identity_only_corroborated": id_corr,
            "identity_only_uncorroborated": id_uncorr, "review_required": review}
