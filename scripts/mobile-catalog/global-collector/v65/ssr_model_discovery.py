"""V6.5 SSR model discovery — walk official SSR/JSON page state to discover Xiaomi-family commercial models. Model
identity REQUIRES an official textual/structured name field (never an image filename alone)."""
from __future__ import annotations

import re

from .xiaomi_name_normalizer import normalize

_NAME_KEYS = ("name", "title", "productname", "goodsname", "spuname", "displayname", "modelname", "productName")
_URL_KEYS = ("url", "link", "href", "producturl", "detailurl", "path")
_COLOR_KEYS = ("color", "colorname", "colors", "colorlist")
_STORAGE_KEYS = ("storage", "capacity", "rom", "memory", "spec")
_STORAGE_RE = re.compile(r"\b(\d+)\s?(gb|tb)\b", re.IGNORECASE)


def walk(obj, depth=0, budget=None):
    if budget is None:
        budget = [200000]
    if depth > 20 or budget[0] <= 0:
        return
    budget[0] -= 1
    if isinstance(obj, dict):
        yield obj
        for v in obj.values():
            yield from walk(v, depth + 1, budget)
    elif isinstance(obj, list):
        for v in obj:
            yield from walk(v, depth + 1, budget)


def _norm_key(k):
    return re.sub(r"[^a-z0-9]", "", str(k).lower())


def discover_models(states: list, restrict_brand: str | None = None) -> list:
    """Return [{brand, commercial_model, official_source_url, colors, storage, evidence}] from SSR states."""
    seen, out = set(), []
    for st in states or []:
        for node in walk(st.get("data")):
            name = None
            for k, v in node.items():
                if _norm_key(k) in _NAME_KEYS and isinstance(v, str) and len(v) < 80:
                    nm = normalize(v)
                    if nm:
                        name = nm
                        break
            if not name:
                continue
            if restrict_brand and name["brand"] != restrict_brand:
                continue
            key = (name["brand"], name["commercial_model"].lower())
            if key in seen:
                continue
            seen.add(key)
            url = ""
            colors, storage = [], []
            for k, v in node.items():
                nk = _norm_key(k)
                if not url and nk in _URL_KEYS and isinstance(v, str) and v.startswith(("http", "/")):
                    url = v if v.startswith("http") else "https://www.mi.com" + v
                if nk in _COLOR_KEYS:
                    if isinstance(v, str) and len(v) < 40:
                        colors.append(v)
                    elif isinstance(v, list):
                        colors += [c if isinstance(c, str) else (c.get("name") or c.get("color") or "") for c in v if isinstance(c, (str, dict))]
                if nk in _STORAGE_KEYS and isinstance(v, str):
                    m = _STORAGE_RE.search(v)
                    if m:
                        storage.append(f"{m.group(1)}{m.group(2).upper()}")
            out.append({"brand": name["brand"], "commercial_model": name["commercial_model"],
                        "official_source_url": url, "colors": [c for c in colors if c], "storage": storage,
                        "evidence": "SSR_STRUCTURED_NAME", "state_type": st.get("state_type")})
    return out
