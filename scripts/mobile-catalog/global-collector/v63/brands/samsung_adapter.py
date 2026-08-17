"""V6.3 Samsung adapter — consumes the completed Samsung V4 / V4.3 aggregate evidence (no recollection, no browser).

Samsung V4.3 canonical devices carry per-variant identity (colour/storage already folded as variants). At the V6.3
model level each canonical device is one model; its SKU stem is optional enrichment and its accepted primary packshot
(when present in V4.3 primary_images) is the model image.
"""
from __future__ import annotations

import json
import os

from ..brand_adapter import BrandAdapter
from ..brand_registry import brand_by_key

_V43 = os.path.join("data", "mobile-catalog-research", "global-collector-v4-3-samsung")


def _jsonl(name):
    p = os.path.join(_V43, name)
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


class SamsungAdapter(BrandAdapter):
    brand_name = "Samsung"
    brand_key = "samsung"
    supported_regions = ("eg", "levant")
    official_domains = brand_by_key("samsung")["official_domains"]
    collects = True

    def discovery_sources(self, region="us"):
        return ["preserved:V4/V4.3"]

    def discover_models(self, region="us", offline=True, fetch=None):
        canon = _jsonl("samsung_current_canonical_devices.jsonl")
        if not canon:
            return []
        primaries = {}
        for p in _jsonl("samsung_primary_images.jsonl"):
            primaries.setdefault(p.get("commercial_model"), p)
        # colour/storage from the preserved SKU variants (optional lists), grouped by canonical name
        colors, storage, parts = {}, {}, {}
        for v in _jsonl("samsung_current_sku_variants.jsonl"):
            name = v.get("canonical") or v.get("commercial_model") or ""
            if v.get("color"):
                colors.setdefault(name, set()).add(v["color"])
            if v.get("storage"):
                storage.setdefault(name, set()).add(v["storage"])
            if v.get("sku"):
                parts.setdefault(name, []).append({"part_number": v["sku"], "region": v.get("region", ""), "binding": "OPTIONAL_ENRICHMENT"})
        out = []
        for c in canon:
            m = c.get("canonical_name")
            if not m:
                continue
            p = primaries.get(m)
            pimg = None
            if p and p.get("image_sha256"):
                pimg = {"commercial_model": m, "image_sha256": p.get("image_sha256"),
                        "asset_url": p.get("source_url", ""), "validation": "MODEL_IMAGE_VALIDATED",
                        "match_strength": p.get("match_strength", ""), "candidate_class": "OFFICIAL_PRODUCT_RENDER"}
            out.append({
                "commercial_model": m, "region": c.get("region", "eg"), "official_source_url": c.get("primary_pdp_url", ""),
                "colors": sorted(colors.get(m, set())), "storage": sorted(storage.get(m, set())),
                "optional_part_numbers": parts.get(m, []) or ([{"part_number": c.get("model_code_stem", ""), "binding": "OPTIONAL_ENRICHMENT"}] if c.get("model_code_stem") else []),
                "primary_image": pimg, "gallery": [],
                "provenance": [{"commercial_model": m, "official_source_url": c.get("primary_pdp_url", ""), "source_type": "SAMSUNG_V4_3"}],
                "brand_metadata": {"model_code_stem": c.get("model_code_stem", ""), "series": c.get("series", ""), "v43_region": c.get("region", "")},
            })
        return out


ADAPTER = SamsungAdapter()
