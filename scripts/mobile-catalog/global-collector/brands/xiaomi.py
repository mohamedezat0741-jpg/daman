"""Xiaomi / Redmi / POCO official adapter. Official hosts: mi.com + Xiaomi product CDN (i01.appmifile.com,
cdn.cnbj*.fds.api.mi-img.com). One adapter serves the Xiaomi family (Redmi/POCO are Xiaomi sub-brands)."""
from __future__ import annotations

import re
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from collector_core import BrandAdapter, DeviceInput, FieldEvidence, CollectionMode
from specification_normalizer import normalize


class XiaomiAdapter(BrandAdapter):
    brand_key = "xiaomi"
    official_hosts = ("mi.com", "appmifile.com", "mi-img.com", "fds.api.mi-img.com")
    # mi.com anti-bots automated access; a human-supervised headed session is the only sanctioned escalation (no bypass).
    supported_modes = (CollectionMode.DIRECT_OFFICIAL, CollectionMode.BROWSER_OFFICIAL, CollectionMode.USER_SUPERVISED_BROWSER)

    def matches(self, brand: str) -> bool:
        return brand.strip().lower() in ("xiaomi", "redmi", "poco")

    def target_urls(self, device: DeviceInput) -> list[str]:
        urls: list[str] = []
        if device.official_source_url and self.is_official_host(device.official_source_url):
            urls.append(device.official_source_url)
        slug = re.sub(r"[^a-z0-9]+", "-", (device.commercial_model or "").lower()).strip("-")
        if slug:
            urls.append(f"https://www.mi.com/global/product/{slug}/")
        return urls

    def image_candidate_ok(self, url: str) -> bool:
        u = (url or "").lower()
        if not self.is_official_host(u):
            return False
        if any(b in u for b in ("/logo", "/icon", ".svg", "sprite", "favicon", "banner", "activity")):
            return False
        return any(k in u for k in ("product", "pms", "gallery", "phone", "device")) and u.endswith((".jpg", ".jpeg", ".png", ".webp"))

    def extract_specs(self, html: str, device: DeviceInput, source_url: str) -> list[FieldEvidence]:
        out: list[FieldEvidence] = []
        patterns = {
            "battery_mah": r"([0-9]{3,5})\s*mAh",
            "display_refresh_rate_hz": r"([0-9]{2,3})\s*Hz",
        }
        for key, pat in patterns.items():
            m = re.search(pat, html, re.IGNORECASE)
            if m:
                fe = normalize(key, m.group(1), source_url, evidence_excerpt=m.group(0), extraction_method="xiaomi_official_dom")
                if fe:
                    out.append(fe)
        return out


ADAPTER = XiaomiAdapter()
