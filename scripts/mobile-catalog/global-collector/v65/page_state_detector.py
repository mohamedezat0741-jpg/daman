"""V6.5 page-state detector — extract official SSR/JSON page state from public HTML. Supports __NEXT_DATA__, __NUXT__,
window.__INITIAL_STATE__ / __PRELOADED_STATE__, application/ld+json, application/json script tags, and escaped JSON in
inline scripts. No auth/CAPTCHA bypass; reads only what the public page source contains."""
from __future__ import annotations

import re

from .json_blob_extractor import try_load, extract_after_assignment, extract_balanced

_SCRIPT_JSON = re.compile(r'<script[^>]*\bid="__NEXT_DATA__"[^>]*>(.*?)</script>', re.DOTALL | re.IGNORECASE)
_LDJSON = re.compile(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', re.DOTALL | re.IGNORECASE)
_APPJSON = re.compile(r'<script[^>]*type="application/json"[^>]*>(.*?)</script>', re.DOTALL | re.IGNORECASE)
_ASSIGNS = ("window.__INITIAL_STATE__", "window.__PRELOADED_STATE__", "__INITIAL_STATE__", "__PRELOADED_STATE__", "window.__NUXT__", "__NUXT__")


def detect_states(html: str) -> list:
    """Return [{state_type, data}] for every recognized public page-state blob (data = parsed JSON when possible)."""
    out = []
    html = html or ""
    for m in _SCRIPT_JSON.finditer(html):
        obj = try_load(m.group(1).strip())
        if obj is not None:
            out.append({"state_type": "__NEXT_DATA__", "data": obj})
    for m in _LDJSON.finditer(html):
        obj = try_load(m.group(1).strip())
        if obj is not None:
            out.append({"state_type": "ld+json", "data": obj})
    for m in _APPJSON.finditer(html):
        raw = m.group(1).strip()
        if raw.startswith("{") or raw.startswith("["):
            obj = try_load(raw)
            if obj is not None:
                out.append({"state_type": "application/json", "data": obj})
    for marker in _ASSIGNS:
        obj = extract_after_assignment(html, marker)
        if obj is not None:
            out.append({"state_type": marker.replace("window.", ""), "data": obj})
    # escaped JSON in inline scripts referencing product state
    for m in re.finditer(r'"(?:pageData|productList|goodsList|spuList|products)"\s*:\s*(\[)', html):
        blob = extract_balanced(html, m.start(1), "[", "]")
        obj = try_load(blob)
        if obj is not None:
            out.append({"state_type": "inline_product_array", "data": obj})
    return out


def safe_state_summary(states: list) -> dict:
    """Metadata only (no cookies/tokens/full payloads) for the append-only page-state log."""
    return {"state_types": [s["state_type"] for s in states], "count": len(states)}
