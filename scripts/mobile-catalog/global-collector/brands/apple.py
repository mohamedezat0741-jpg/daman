"""Apple official adapter. Official hosts: apple.com + Apple product media CDN (store.storeimages.cdn-apple.com,
mlocdn.apple.com). iPhone product + compare pages expose official product renders bound to the model."""
from __future__ import annotations

import re
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from collector_core import BrandAdapter, DeviceInput, FieldEvidence, CollectionMode
from specification_normalizer import normalize


class AppleAdapter(BrandAdapter):
    brand_key = "apple"
    official_hosts = ("apple.com", "cdn-apple.com", "mzstatic.com", "storeimages.cdn-apple.com")
    # Apple exact media lives behind the official store flow; supervised store mode is the sanctioned escalation.
    supported_modes = (CollectionMode.DIRECT_OFFICIAL, CollectionMode.BROWSER_OFFICIAL, CollectionMode.USER_SUPERVISED_APPLE_STORE)

    def target_urls(self, device: DeviceInput) -> list[str]:
        urls: list[str] = []
        slug = re.sub(r"[^a-z0-9]+", "-", (device.commercial_model or "").lower()).strip("-")
        if slug:
            urls.append(f"https://www.apple.com/{slug}/")
            urls.append(f"https://www.apple.com/shop/buy-iphone/{slug}")
        if device.official_source_url and self.is_official_host(device.official_source_url):
            urls.append(device.official_source_url)
        return urls

    def extract_identity(self, html: str, url: str, device: DeviceInput) -> dict:
        """Confirm identity ONLY if the loaded page is model-specific — its canonical/og:url must exact-bind the model.
        Apple consolidates many models onto shared overview pages; a redirect there must NOT confirm (fail closed)."""
        from identity import identity_match_strength
        from collector_core import IdentityMatchStrength
        canon = re.search(r'<link[^>]+rel="canonical"[^>]+href="([^"]+)"', html, re.IGNORECASE)
        ogurl = re.search(r'<meta[^>]+property="og:url"[^>]+content="([^"]+)"', html, re.IGNORECASE)
        page_id = (canon.group(1) if canon else "") or (ogurl.group(1) if ogurl else "") or url
        s, _ = identity_match_strength(device.commercial_model, page_id)
        if s in (IdentityMatchStrength.EXACT_CANONICAL_VARIANT, IdentityMatchStrength.EXACT_MODEL_CODE):
            return {"product_url": url, "official_name": device.commercial_model, "evidence_text": page_id}
        # shared/overview page -> not a model-specific PDP
        return {"product_url": page_id, "evidence_text": page_id}

    def image_candidate_ok(self, url: str) -> bool:
        u = (url or "").lower()
        if not self.is_official_host(u):
            return False
        if any(b in u for b in ("/logo", "/icon", ".svg", "sprite", "favicon", "chip", "compare_icon")):
            return False
        return any(k in u for k in ("iphone", "product", "hero", "gallery", "colors")) and u.endswith((".jpg", ".jpeg", ".png", ".webp"))

    def extract_specs(self, html: str, device: DeviceInput, source_url: str) -> list[FieldEvidence]:
        out: list[FieldEvidence] = []
        patterns = {
            "display_size_inches": r"([0-9]\.[0-9])\s*[-‑]?inch",
            "operating_system": r"(iOS\s*[0-9]{1,2})",
        }
        for key, pat in patterns.items():
            m = re.search(pat, html, re.IGNORECASE)
            if m:
                fe = normalize(key, m.group(1), source_url, evidence_excerpt=m.group(0), extraction_method="apple_official_dom")
                if fe:
                    out.append(fe)
        return out


ADAPTER = AppleAdapter()
