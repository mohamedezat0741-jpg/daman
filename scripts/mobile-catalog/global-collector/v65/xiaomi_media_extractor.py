"""V6.5 Xiaomi-family media extractor — collect official-CDN packshot URLs for a model from SSR/JSON state, DOM images
and page HTML/JS. Binds by exact brand + model + variant; storage/SKU are never used for acceptance."""
from __future__ import annotations

import re

from apple_response_extract import normalize_media_url
from v64.brand_media_registry import is_official_cdn
from v64.media_classifier import classify
from v64.exactness_validator import validate

_URL_RE = re.compile(r'https?://[^\s"\'<>\\)]+', re.IGNORECASE)


def _iter_state_urls(states):
    from .ssr_model_discovery import walk
    for st in states or []:
        for node in walk(st.get("data")):
            for v in node.values():
                if isinstance(v, str) and v.startswith("http"):
                    yield v
                elif isinstance(v, list):
                    for x in v:
                        if isinstance(x, str) and x.startswith("http"):
                            yield x


def extract_media(brand: str, model: str, states: list, html: str, image_urls: list) -> list:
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

    for u in _iter_state_urls(states):
        add(u)
    for m in _URL_RE.finditer(html or ""):
        add(m.group(0))
    for u in image_urls or []:
        add(u)
    out.sort(key=lambda c: (-c["exactness"], c["asset_url"]))
    return out
