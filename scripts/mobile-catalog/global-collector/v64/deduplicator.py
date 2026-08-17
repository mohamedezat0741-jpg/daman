"""V6.4 deduplicator — an image SHA reused by a DIFFERENT (brand, model) is an unsafe cross-model duplicate -> review."""
from __future__ import annotations

CROSS_MODEL_DUPLICATE = "CROSS_MODEL_DUPLICATE"


def is_cross_model_duplicate(sha: str, brand: str, model: str, seen_shas: dict) -> str | None:
    owner = seen_shas.get(sha)
    if owner and owner != (brand, model):
        return f"{CROSS_MODEL_DUPLICATE}:{owner[0]}:{owner[1]}"
    return None


def claim(sha: str, brand: str, model: str, seen_shas: dict):
    seen_shas.setdefault(sha, (brand, model))
