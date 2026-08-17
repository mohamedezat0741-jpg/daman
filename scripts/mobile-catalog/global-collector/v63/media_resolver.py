"""V6.3 media resolver — model-level media validation. Media binds to brand + commercial_model (+ optional colour);
NEVER storage / SKU / configuration id / manual selection. Reuses the V6.1/V6.2 acceptance rules where a live fetch
is needed; for preserved evidence it validates the existing image (host + sha) without re-downloading.
"""
from __future__ import annotations

import hashlib
import os


def validate_primary(primary: dict, official_domains: tuple) -> str:
    """Return MODEL_IMAGE_VALIDATED / MODEL_IMAGE_OFFICIAL_EVIDENCE / MODEL_IMAGE_MISSING for a candidate primary."""
    if not primary:
        return "MODEL_IMAGE_MISSING"
    path = primary.get("original_path", "")
    sha = primary.get("image_sha256", "")
    if path and sha and os.path.exists(path) and hashlib.sha256(open(path, "rb").read()).hexdigest() == sha:
        return "MODEL_IMAGE_VALIDATED"
    url = (primary.get("asset_url") or primary.get("source_url") or "").lower()
    if url and any(d in url for d in official_domains):
        return "MODEL_IMAGE_OFFICIAL_EVIDENCE"
    if primary.get("validation") == "MODEL_IMAGE_VALIDATED" and sha:
        return "MODEL_IMAGE_VALIDATED"
    if primary.get("validation") == "MODEL_IMAGE_OFFICIAL_EVIDENCE":
        return "MODEL_IMAGE_OFFICIAL_EVIDENCE"
    return "MODEL_IMAGE_MISSING"


def wrong_brand_image(primary: dict, official_domains: tuple) -> bool:
    """True if the image's host is NOT one of this brand's official domains (and it is a URL, not a local path)."""
    if not primary:
        return False
    url = (primary.get("asset_url") or primary.get("source_url") or "")
    if not url or primary.get("original_path"):
        return False
    return not any(d in url.lower() for d in official_domains)
