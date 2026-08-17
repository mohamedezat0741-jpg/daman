"""V6.4 candidate extractor — pull official brand-CDN packshot URLs from a source's HTML/JSON/JS + DOM images."""
from __future__ import annotations

import re

from apple_response_extract import normalize_media_url
from .brand_media_registry import is_official_cdn
from .media_classifier import classify
from .exactness_validator import validate

_URL_RE = re.compile(r'https?://[^\s"\'<>\\]+', re.IGNORECASE)


def extract(brand: str, model: str, html: str, image_urls: list) -> list:
    """Return candidate dicts {asset_url, candidate_class, exactness} — official CDN + packshot class + exact model."""
    out, seen = [], set()

    def add(u):
        u = normalize_media_url(u)
        if not u or u in seen or not is_official_cdn(brand, u):
            return
        cls = classify(u)
        if not cls["is_primary_class"]:
            return
        ex = validate(brand, model, u)
        if ex <= 0:
            return
        seen.add(u)
        out.append({"asset_url": u, "candidate_class": cls["candidate_class"], "exactness": ex})

    for m in _URL_RE.finditer(html or ""):
        add(m.group(0))
    for u in image_urls or []:
        add(u)
    out.sort(key=lambda c: (-c["exactness"], c["asset_url"]))
    return out
