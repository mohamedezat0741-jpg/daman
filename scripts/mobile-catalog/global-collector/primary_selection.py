"""GMC Global Collector V4.1 — primary image selection + variant recovery (PURE).

Each canonical device gets EXACTLY 0 or 1 primary packshot; the rest are additional gallery images. Priority:
front+back > front > back > exact variant render. When the requested SKU has no exact primary, a packshot from ANOTHER
SKU of the SAME modelCode stem may be used ONLY with provenance (relationship SAME_CANONICAL_DIFFERENT_VARIANT); a
feature/lifestyle image is never a primary. If nothing exact exists -> OFFICIAL_PRIMARY_PACKSHOT_MISSING.
"""
from __future__ import annotations

from image_validator import selection_score

_ACCEPTED = ("EXACT_OFFICIAL_PACKSHOT", "OFFICIAL_PRODUCT_GALLERY")


def _url(i) -> str:
    return i.get("source_url", "") if isinstance(i, dict) else getattr(i, "source_url", "")


def _status(i):
    s = i.get("image_status") if isinstance(i, dict) else getattr(i, "image_status", "")
    return s.value if hasattr(s, "value") else s


def _accepted(images) -> list:
    return [i for i in (images or []) if _status(i) in _ACCEPTED]


def select_primary(images) -> dict:
    """Return {primary, additional, primary_count}. primary_count is always 0 or 1 (assertion-friendly)."""
    acc = _accepted(images)
    if not acc:
        return {"primary": None, "additional": [], "primary_count": 0}
    ranked = sorted(acc, key=lambda i: (selection_score(_url(i)), (i.get("width", 0) if isinstance(i, dict) else getattr(i, "width", 0) or 0)), reverse=True)
    return {"primary": ranked[0], "additional": ranked[1:], "primary_count": 1}


def recover_primary_from_variants(model_code_stem: str, variant_accepted_by_sku: dict) -> dict | None:
    """variant_accepted_by_sku: {sku: [accepted image dicts]} for OTHER SKUs of the SAME canonical (same stem).
    Returns a primary image dict tagged with the source SKU + relationship, or None. Never borrows across stems."""
    for sku, imgs in variant_accepted_by_sku.items():
        sel = select_primary(imgs)
        if sel["primary"] is not None:
            p = dict(sel["primary"]) if isinstance(sel["primary"], dict) else {"source_url": _url(sel["primary"])}
            p["image_sku"] = sku
            p["variant_relationship"] = "SAME_CANONICAL_DIFFERENT_VARIANT"
            p["model_code_stem"] = model_code_stem
            return p
    return None


def assert_single_primary(devices_primary_counts: list[int]) -> bool:
    """Governance assertion: no canonical device may have more than one primary image."""
    return all(c <= 1 for c in devices_primary_counts)
