"""V6.3 canonical normalization — model-level identity across brands.

canonical_key = (brand, region, generation, variant, normalized_name). Colours/storage are NEVER part of the key.
Variant extraction is deterministic and never merges materially-different commercial models: Pro Max != Pro,
Ultra != Plus != base, Pro+ != Pro, 4G != 5G, FE != base, T Pro != T, mini/Air/e kept distinct.
"""
from __future__ import annotations

import hashlib
import re

# longest-match-first variant markers (checked in order)
_VARIANT_PATTERNS = [
    (r"\bpro\s*max\b", "Pro Max"),
    (r"\bultra\b", "Ultra"),
    (r"\bpro\s*\+|\bpro\s*plus\b", "Pro+"),
    (r"\bt\s*pro\b", "T Pro"),
    (r"\bpro\b", "Pro"),
    (r"\bplus\b|\+\s*$|\d\+\b", "Plus"),
    (r"\bmax\b", "Max"),
    (r"\bair\b", "Air"),
    (r"\bedge\b", "Edge"),
    (r"\bfe\b", "FE"),
    (r"\blite\b", "Lite"),
    (r"\bneo\b", "Neo"),
    (r"\bmini\b", "mini"),
    (r"\d+e\b", "e"),
]
_NETWORK = [(r"\b5g\b", "5G"), (r"\b4g\b", "4G")]


def _brand_key(brand: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (brand or "").strip().lower()).strip("_")


def extract_generation(model: str) -> str:
    m = re.search(r"(\d{1,4})", (model or ""))
    return m.group(1) if m else ""


def extract_variant(brand: str, model: str) -> str:
    n = (model or "").lower()
    parts = []
    for pat, label in _VARIANT_PATTERNS:
        if re.search(pat, n):
            parts.append(label)
            break
    for pat, label in _NETWORK:
        if re.search(pat, n):
            parts.append(label)
            break
    return " ".join(parts) if parts else "base"


def normalized_name(model: str) -> str:
    return re.sub(r"\s+", " ", (model or "").strip())


def canonical_key(brand: str, model: str, region: str) -> tuple:
    return ("V6_3", _brand_key(brand), (region or "us").lower(),
            extract_generation(model), extract_variant(brand, model), normalized_name(model).lower())


def row_id(key: tuple) -> str:
    import json
    return "v63:" + hashlib.sha256(json.dumps(list(key), ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


def normalize(brand: str, raw: dict, region_default: str = "us") -> dict:
    """Return a unified canonical record skeleton (identity fields + namespaced brand_metadata). Media/options/skus are
    filled by the orchestrator from the adapter outputs."""
    model = normalized_name(raw.get("commercial_model", ""))
    region = raw.get("region", region_default)
    key = canonical_key(brand, model, region)
    bk = _brand_key(brand)
    return {
        "brand": brand, "commercial_model": model, "generation": extract_generation(model),
        "variant": extract_variant(brand, model), "region": region,
        "canonical_key": list(key), "catalog_row_id": row_id(key),
        "official_source_url": raw.get("official_source_url", ""),
        "brand_metadata": {bk: raw.get("brand_metadata", {}) or {k: v for k, v in raw.items()
                                                                   if k not in ("commercial_model", "region", "official_source_url", "colors", "storage", "optional_part_numbers", "primary_image", "gallery", "provenance")}},
    }
