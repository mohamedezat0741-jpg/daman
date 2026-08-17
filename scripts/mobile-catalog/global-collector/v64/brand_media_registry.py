"""V6.4 brand media registry — per-brand official CDN domains + brand identity token. Official manufacturer hosts
ONLY; no retailers / marketplaces / social / blogs / mirrors."""
from __future__ import annotations

BRAND_MEDIA = {
    "Apple": {"cdn_domains": ("store.storeimages.cdn-apple.com", "cdn-apple.com", "mzstatic.com", "apple.com", "support.apple.com"),
              "brand_token": "iphone"},
    "Samsung": {"cdn_domains": ("images.samsung.com", "img.samsung.com", "samsung.com"), "brand_token": "galaxy"},
    "POCO": {"cdn_domains": ("i01.appmifile.com", "cdn.cnbj1.fds.api.mi-img.com", "poco.net", "mi.com"), "brand_token": "poco"},
    "Xiaomi": {"cdn_domains": ("i01.appmifile.com", "fdn.mi.com", "cdn.cnbj1.fds.api.mi-img.com", "mi.com", "xiaomi.com"), "brand_token": "xiaomi"},
    "Redmi": {"cdn_domains": ("i01.appmifile.com", "fdn.mi.com", "cdn.cnbj1.fds.api.mi-img.com", "mi.com", "xiaomi.com"), "brand_token": "redmi"},
}


def cdn_domains(brand: str) -> tuple:
    return BRAND_MEDIA.get(brand, {}).get("cdn_domains", ())


def brand_token(brand: str) -> str:
    return BRAND_MEDIA.get(brand, {}).get("brand_token", "")


def is_official_cdn(brand: str, url: str) -> bool:
    u = (url or "").lower()
    return any(d in u for d in cdn_domains(brand))


def supported_backfill_brands() -> list:
    return list(BRAND_MEDIA.keys())
