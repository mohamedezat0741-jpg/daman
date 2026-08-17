"""V6.5 script manifest parser — pull official product/media data referenced by PUBLIC page JS manifests (no auth,
no private undocumented APIs unless the endpoint is directly referenced in public page code)."""
from __future__ import annotations

import re

from .json_blob_extractor import try_load

_MANIFEST_RE = re.compile(r'https?://[^\s"\'<>]+\.(?:json|js)(?:\?[^\s"\'<>]*)?', re.IGNORECASE)


def find_manifest_urls(html: str, official_domains: tuple) -> list:
    out, seen = [], set()
    for m in _MANIFEST_RE.finditer(html or ""):
        u = m.group(0)
        if u in seen or not any(d in u.lower() for d in official_domains):
            continue
        seen.add(u)
        out.append(u)
    return out


def parse_manifest(text: str):
    """Best-effort parse of a public JSON manifest body."""
    return try_load((text or "").strip())
