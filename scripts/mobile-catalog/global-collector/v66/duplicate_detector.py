"""V6.6 duplicate detector — canonical-key collision detection + cross-model image-SHA reuse.

Two source records with the same canonical key are the SAME device (merge, field-level). A same key with materially
conflicting IDENTITY evidence is an identity collision -> REVIEW_REQUIRED. Cross-model image SHA reuse is routed to
duplicate review (handled in media_normalizer via the shared seen_shas map)."""
from __future__ import annotations

from v66 import field_provenance as FP


def key_of(record: dict) -> tuple:
    return tuple(record.get("canonical_key", []))


def group_by_key(records: list) -> dict:
    groups = {}
    for r in records:
        groups.setdefault(key_of(r), []).append(r)
    return groups


def identity_collision(a: dict, b: dict) -> dict | None:
    """Detect a materially conflicting identity between two records sharing a canonical key. Returns a conflict or None."""
    for f in FP.IDENTITY_FIELDS:
        va, vb = (a.get(f) or ""), (b.get(f) or "")
        if va and vb and str(va).strip().lower() != str(vb).strip().lower():
            return {"field": f, "is_identity": True, "canonical_key": list(key_of(a)),
                    "value_a": va, "value_b": vb, "reason": "identity_collision"}
    return None
