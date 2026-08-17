"""V6.3 Xiaomi-family shared infrastructure. Xiaomi / Redmi / POCO are SEPARATE canonical brands but share discovery
plumbing. Official Xiaomi domains only. Never merges 4G/5G, Pro/Pro+, or materially-different regional models. Fully
headless; if no official model is discovered from the source, returns [] (never fabricates)."""
from __future__ import annotations

import re

from ..brand_adapter import BrandAdapter
from ..brand_registry import brand_by_key
from apple_response_extract import _APPLE_CDN_URL  # generic CDN URL finder (host filtered per brand below)

_MODEL_PATTERNS = {
    "Xiaomi": re.compile(r"\bXiaomi\s+\d{1,2}[A-Za-z]?(?:\s+(?:Ultra|Pro\+?|Pro\s*Plus|Pro|Lite|T\s*Pro|T|S))?\b", re.IGNORECASE),
    "Redmi": re.compile(r"\bRedmi\s+(?:Note\s+)?\d{1,3}[A-Za-z]?(?:\s+(?:Pro\+|Pro\s*Plus|Pro|Ultra|Turbo|Lite|S|5G|4G|NFC))*\b", re.IGNORECASE),
    "POCO": re.compile(r"\bPOCO\s+[A-Za-z]\d{1,2}[A-Za-z]?(?:\s+(?:Ultra|Pro\+?|Pro|GT|Turbo|5G))?\b", re.IGNORECASE),
}


def _clean(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip())


class XiaomiFamilyAdapter(BrandAdapter):
    """Base for Xiaomi / Redmi / POCO. Subclasses set brand_name/key + listing_urls."""
    listing_urls: tuple = ()
    _did_network = False

    def discovery_sources(self, region="us"):
        return list(self.listing_urls)

    def validate_model_exactness(self, url, commercial_model):
        u = re.sub(r"[^a-z0-9]", "", (url or "").lower())
        n = re.sub(r"[^a-z0-9]", "", (commercial_model or "").lower())
        if not self.is_official_host(url):
            return -3
        return 3 if n and n in u else 0

    def _extract_models(self, html: str) -> list[str]:
        pat = _MODEL_PATTERNS.get(self.brand_name)
        if not pat:
            return []
        seen, out = set(), []
        for m in pat.finditer(html or ""):
            name = _clean(m.group(0))
            if name.lower() not in seen:
                seen.add(name.lower())
                out.append(name)
        return out

    def discover_models(self, region="us", offline=True, fetch=None):
        if offline or fetch is None:
            return []           # no fabrication when offline / no transport
        raws, seen = [], set()
        for url in self.listing_urls:
            try:
                ok, html, image_urls = fetch(url)
            except Exception:
                continue
            self._did_network = True
            if not ok:
                continue
            for name in self._extract_models(html or ""):
                if name.lower() in seen:
                    continue
                seen.add(name.lower())
                # official CDN images for this brand present on the page (host-filtered)
                imgs = [u for u in (image_urls or []) if self.is_official_host(u)]
                raws.append({"commercial_model": name, "region": region, "official_source_url": url,
                             "colors": [], "storage": [], "optional_part_numbers": [],
                             "primary_image": None, "gallery": [],
                             "provenance": [{"commercial_model": name, "official_source_url": url, "source_type": "OFFICIAL_LISTING"}],
                             "brand_metadata": {"discovered_from": url, "official_image_refs": imgs[:5]}})
        return raws
