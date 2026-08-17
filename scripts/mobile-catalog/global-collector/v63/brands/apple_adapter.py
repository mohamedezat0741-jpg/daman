"""V6.3 Apple adapter — consumes the completed Apple V6 / V6.1 / V6.2 evidence (no recollection, no browser)."""
from __future__ import annotations

import json
import os
import re

from ..brand_adapter import BrandAdapter
from ..brand_registry import brand_by_key

_V6 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-apple")


def _jsonl(name):
    p = os.path.join(_V6, name)
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


class AppleAdapter(BrandAdapter):
    brand_name = "Apple"
    brand_key = "apple"
    supported_regions = ("us",)
    official_domains = brand_by_key("apple")["official_domains"]
    collects = True

    def discovery_sources(self, region="us"):
        return ["preserved:V5/V5.1/V6/V6.1/V6.2"]

    def validate_model_exactness(self, url, commercial_model):
        try:
            from multi_source_media_resolver import score_model_exactness
            return score_model_exactness(url, commercial_model)
        except Exception:
            return 1 if re.sub(r"[^a-z0-9]", "", commercial_model.lower()) in re.sub(r"[^a-z0-9]", "", (url or "").lower()) else 0

    def discover_models(self, region="us", offline=True, fetch=None):
        canon = _jsonl("canonical_devices.jsonl")
        if not canon:
            return []
        primaries = {p["commercial_model"]: p for p in _jsonl("primary_images.jsonl")}
        colors, storage, parts, gallery = {}, {}, {}, {}
        for c in _jsonl("colors.jsonl"):
            colors.setdefault(c["commercial_model"], []).append(c["color"])
        for s in _jsonl("storage_options.jsonl"):
            storage.setdefault(s["commercial_model"], []).append(s["storage"])
        for p in _jsonl("optional_part_numbers.jsonl"):
            parts.setdefault(p["commercial_model"], []).append(p)
        for g in _jsonl("additional_gallery_images.jsonl"):
            gallery.setdefault(g.get("commercial_model"), []).append(g)
        out = []
        for c in canon:
            m = c["commercial_model"]
            p = primaries.get(m)
            out.append({
                "commercial_model": m, "region": c.get("region", "us"), "official_source_url": c.get("official_source_url", ""),
                "colors": colors.get(m, []), "storage": storage.get(m, []), "optional_part_numbers": parts.get(m, []),
                "primary_image": p, "gallery": gallery.get(m, []),
                "provenance": [{"commercial_model": m, "official_source_url": c.get("official_source_url", ""),
                                "source_type": (p or {}).get("source_type", "APPLE_V6")}],
                "brand_metadata": {"v6_catalog_status": c.get("catalog_status"), "v6_image_status": c.get("image_status")},
            })
        for a in _jsonl("auto_discovered_candidates.jsonl"):
            out.append({"commercial_model": a["commercial_model"], "auto_discovered": True,
                        "discovered_from": "apple_v5.1_variant_resolution", "evidence_sources": a.get("evidence_sources", []),
                        "confidence": "high"})
        return out


ADAPTER = AppleAdapter()
