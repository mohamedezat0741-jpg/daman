"""V6.3 cross-brand reconciliation — detect (never silently merge) duplicate canonical keys, image SHA reuse across
different models, wrong-brand images, same commercial model assigned to multiple brands, and Xiaomi/Redmi/POCO merge
errors. Conflicts go to duplicate_conflicts.jsonl; records whose identity/image ownership is unsafe become REVIEW."""
from __future__ import annotations

from .media_resolver import wrong_brand_image


def reconcile(records: list[dict], official_domains_by_brand: dict) -> tuple:
    """Return (conflicts, conflicted_row_ids). Records are unified canonical dicts."""
    conflicts = []
    bad = set()

    # 1. duplicate canonical keys
    by_key = {}
    for r in records:
        k = tuple(r["canonical_key"])
        by_key.setdefault(k, []).append(r)
    for k, group in by_key.items():
        if len(group) > 1:
            for r in group:
                bad.add(r["catalog_row_id"])
            conflicts.append({"type": "DUPLICATE_CANONICAL_KEY", "canonical_key": list(k),
                              "rows": [r["catalog_row_id"] for r in group], "state": "REVIEW_REQUIRED"})

    # 2. same commercial model assigned to multiple DIFFERENT brands (alias/family confusion)
    by_model = {}
    for r in records:
        by_model.setdefault(r["commercial_model"].lower(), set()).add(r["brand"])
    for m, brands in by_model.items():
        if len(brands) > 1:
            rows = [r["catalog_row_id"] for r in records if r["commercial_model"].lower() == m]
            for rid in rows:
                bad.add(rid)
            conflicts.append({"type": "MODEL_ACROSS_MULTIPLE_BRANDS", "commercial_model": m,
                              "brands": sorted(brands), "rows": rows, "state": "REVIEW_REQUIRED"})

    # 3. image SHA reused by different models (cross-model duplicate image)
    by_sha = {}
    for r in records:
        p = r.get("primary_image")
        sha = p.get("image_sha256") if p else None
        if sha:
            by_sha.setdefault(sha, []).append(r)
    for sha, group in by_sha.items():
        distinct = {(g["brand"], g["commercial_model"]) for g in group}
        if len(distinct) > 1:
            for r in group:
                bad.add(r["catalog_row_id"])
            conflicts.append({"type": "IMAGE_SHA_REUSED_ACROSS_MODELS", "image_sha256": sha,
                              "models": sorted(f"{b}:{m}" for b, m in distinct), "state": "REVIEW_REQUIRED"})

    # 4. wrong-brand image (primary hosted on a non-official domain for that brand)
    for r in records:
        p = r.get("primary_image")
        if p and wrong_brand_image(p, official_domains_by_brand.get(r["brand"], ())):
            bad.add(r["catalog_row_id"])
            conflicts.append({"type": "WRONG_BRAND_IMAGE", "brand": r["brand"], "commercial_model": r["commercial_model"],
                              "row": r["catalog_row_id"], "state": "REVIEW_REQUIRED"})

    return conflicts, bad
