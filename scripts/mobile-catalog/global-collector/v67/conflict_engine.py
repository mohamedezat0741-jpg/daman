"""V6.7 conflict engine — classify merge conflicts into identity conflicts (force REVIEW_REQUIRED) vs specification
conflicts (surface only; the disputed field is excluded until review). Also flags cross-model duplicate images.
"""
from __future__ import annotations

from v66 import field_provenance as FP


def split_conflicts(field_conflicts: list, brand: str, model: str) -> dict:
    """Split merged field conflicts into identity vs specification, tagged with brand/model."""
    identity, spec = [], []
    for c in field_conflicts:
        row = {**c, "brand": brand, "commercial_model": model}
        (identity if c.get("is_identity") else spec).append(row)
    return {"identity": identity, "specification": spec, "excluded_fields": sorted({c["field"] for c in spec})}


def is_identity_conflict(field_conflicts: list) -> bool:
    return any(c.get("is_identity") for c in field_conflicts)


def duplicate_image_conflict(sha: str, brand: str, model: str, seen: dict) -> dict | None:
    """Return a duplicate-image conflict if `sha` already belongs to a DIFFERENT canonical model."""
    owner = seen.get(sha)
    if owner and owner != (brand, model):
        return {"type": "CROSS_MODEL_DUPLICATE", "image_sha256": sha, "owner_brand": owner[0],
                "owner_model": owner[1], "brand": brand, "commercial_model": model, "reason": "duplicate_image"}
    return None
