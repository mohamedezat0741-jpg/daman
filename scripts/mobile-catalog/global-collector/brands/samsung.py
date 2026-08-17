"""Samsung official adapter (V3). Two-stage exact resolver:
  Stage A — browse the official SERIES family-listing page (e.g. /eg/smartphones/galaxy-a/) whose PDP hrefs embed the
            full SKU (…-sm-a266bzijmea/). Match the requested model by its modelCode -> exact confirmed PDP URL + SKU.
  Stage B — from that PDP, the P6PIM gallery assets carry the SKU in the URL (…/p6pim/eg/<sku>/gallery/…) and bind at
            EXACT_SKU. No slug invention; the category /all-smartphones/ page is never treated as a PDP.
"""
from __future__ import annotations

import re
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from collector_core import BrandAdapter, DeviceInput, FieldEvidence
from specification_normalizer import normalize

_SERIES = [("galaxy-z", ("fold", "flip", "sm-f")), ("galaxy-s", ("galaxy s", "sm-s")), ("galaxy-a", ("galaxy a", "sm-a")),
           ("galaxy-m", ("galaxy m", "sm-m")), ("galaxy-f", ("galaxy f", "sm-e"))]


def _region(url: str) -> str:
    m = re.search(r"samsung\.com/([a-z]{2,6})/", url or "")
    return m.group(1) if m else "eg"


def _series_slug(device: DeviceInput) -> str:
    hay = f"{device.commercial_model} {device.model_family_code}".lower()
    for slug, keys in _SERIES:
        if any(k in hay for k in keys):
            return slug
    return "galaxy-a"


class SamsungAdapter(BrandAdapter):
    brand_key = "samsung"
    official_hosts = ("samsung.com", "images.samsung.com", "img.samsung.com")

    def is_dedicated_pdp(self, url: str) -> bool:
        return bool(re.search(r"/smartphones/galaxy-(?:s\d+(?:-(?:ultra|plus|edge|fe))?|z-fold\d+|z-flip\d+)/?$", url or "", re.IGNORECASE))

    def target_urls(self, device: DeviceInput) -> list[str]:
        # V4 fast path: discovery already resolved the exact PDP (SKU-in-url OR dedicated model PDP). Collect from it
        # PLUS the (cached) series listing whose P6PIM gallery assets bind at EXACT_SKU / EXACT_CANONICAL_VARIANT.
        if self.is_pdp_url(device.official_source_url) or self.is_dedicated_pdp(device.official_source_url):
            region = _region(device.official_source_url) or "eg"
            series = "galaxy-z" if "galaxy-z" in device.official_source_url.lower() else (re.search(r"/smartphones/(galaxy-[a-z])", device.official_source_url) or [None, "galaxy-s"])[1]
            listing = f"https://www.samsung.com/{region}/smartphones/{series}/"
            return [device.official_source_url, listing]
        region = _region(device.official_source_url) or "eg"
        series = _series_slug(device)
        urls = [f"https://www.samsung.com/{region}/smartphones/{series}/"]
        if region != "levant":
            urls.append(f"https://www.samsung.com/levant/smartphones/{series}/")
        return urls

    def is_pdp_url(self, url: str) -> bool:
        return bool(re.search(r"/smartphones/galaxy-[a-z]/[a-z0-9-]+-sm-[a-z0-9]+/?$", url or "", re.IGNORECASE))

    def image_candidate_ok(self, url: str) -> bool:
        u = (url or "").lower()
        if not self.is_official_host(u):
            return False
        if any(b in u for b in ("/logo", "/icon", "/sprite", ".svg", "/favicon", "pf_main-category", "pf_nav", "maincategory")):
            return False
        return "p6pim" in u or ("/gallery/" in u and "is/image/samsung" in u)

    def extract_identity(self, html: str, url: str, device: DeviceInput) -> dict:
        """Stage A: find the PDP href whose SLUG EXACT-binds the requested commercial model, then read its SKU/modelCode
        from the href (the catalog often has no modelCode, so the commercial-model variant binding is the anchor)."""
        from identity import identity_match_strength
        from collector_core import IdentityMatchStrength
        # V4 fast path: the url IS the exact PDP (from discovery) -> read its SKU/modelCode directly.
        if self.is_pdp_url(url):
            sku_m = re.search(r"-(sm-[a-z0-9]+)/?$", url, re.IGNORECASE)
            if sku_m:
                sku = sku_m.group(1).upper()
                mc_m = re.match(r"(SM-[A-Z][0-9]+[A-Z]?)", sku)
                return {"product_url": url, "sku": sku, "model_code": mc_m.group(1) if mc_m else "",
                        "official_name": device.commercial_model, "evidence_text": f"{url} {sku}"}
        # dedicated model PDP (no SKU in url) -> confirm identity by exact-variant binding to the url itself.
        if self.is_dedicated_pdp(url):
            s, _ = identity_match_strength(device.commercial_model, url)
            if s == IdentityMatchStrength.EXACT_CANONICAL_VARIANT:
                return {"product_url": url, "sku": "", "model_code": "", "official_name": device.commercial_model, "evidence_text": url}
        hrefs = re.findall(r'href="(/[a-z]{2,6}/smartphones/galaxy-[a-z]/[a-z0-9-]+-sm-[a-z0-9]+)/?(?:[#?][^"]*)?"', html, re.IGNORECASE)
        for href in dict.fromkeys(hrefs):
            sku_m = re.search(r"-(sm-[a-z0-9]+)$", href, re.IGNORECASE)
            if not sku_m:
                continue
            sku = sku_m.group(1).upper()
            model_code_m = re.match(r"(SM-[A-Z][0-9]+[A-Z]?)", sku)
            model_code = model_code_m.group(1) if model_code_m else ""
            # bind the requested commercial model to the PDP slug (strip the trailing sku so it does not pollute tokens)
            slug = re.sub(r"-sm-[a-z0-9]+$", "", href, flags=re.IGNORECASE)
            s, _ = identity_match_strength(device.commercial_model, slug, "", model_code)
            if s in (IdentityMatchStrength.EXACT_MODEL_CODE, IdentityMatchStrength.EXACT_CANONICAL_VARIANT):
                full = "https://www.samsung.com" + href + "/"
                return {"product_url": full, "sku": sku, "model_code": model_code,
                        "official_name": device.commercial_model, "evidence_text": f"{full} {sku}"}
        return {"product_url": url, "evidence_text": ""}

    def extract_specs(self, html: str, device: DeviceInput, source_url: str) -> list[FieldEvidence]:
        out: list[FieldEvidence] = []
        for key, pat in {"battery_mah": r"([0-9]{3,5})\s*mAh", "display_refresh_rate_hz": r"([0-9]{2,3})\s*Hz", "weight_g": r"([0-9]{2,3}(?:\.[0-9])?)\s*g\b"}.items():
            m = re.search(pat, html, re.IGNORECASE)
            if m:
                fe = normalize(key, m.group(1), source_url, evidence_excerpt=m.group(0), extraction_method="samsung_official_dom")
                if fe:
                    out.append(fe)
        return out


ADAPTER = SamsungAdapter()
