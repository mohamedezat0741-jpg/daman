"""V6.3 brand registry — the authoritative list of supported brands, their official domains, and adapter status.

Brand names in the unified catalog MUST come from this registry. Redmi and POCO are SEPARATE brands even though they
reuse Xiaomi infrastructure. Adapters not yet collecting are ADAPTER_REGISTERED_NOT_YET_COLLECTED and must never
fabricate models or output fake readiness.
"""
from __future__ import annotations

ADAPTER_REGISTERED_NOT_YET_COLLECTED = "ADAPTER_REGISTERED_NOT_YET_COLLECTED"
ADAPTER_COLLECTED = "ADAPTER_COLLECTED"

# order is deterministic; official_domains are the ONLY hosts an adapter may fetch/accept media from
BRANDS = [
    {"brand": "Apple", "key": "apple", "official_domains": ("apple.com", "support.apple.com", "cdn-apple.com", "mzstatic.com", "storeimages.cdn-apple.com"), "collects": True},
    {"brand": "Samsung", "key": "samsung", "official_domains": ("samsung.com", "images.samsung.com", "img.samsung.com"), "collects": True},
    {"brand": "Xiaomi", "key": "xiaomi", "official_domains": ("mi.com", "xiaomi.com", "i01.appmifile.com", "cdn.cnbj1.fds.api.mi-img.com", "fdn.mi.com"), "collects": True},
    {"brand": "Redmi", "key": "redmi", "official_domains": ("mi.com", "xiaomi.com", "i01.appmifile.com", "fdn.mi.com"), "collects": True},
    {"brand": "POCO", "key": "poco", "official_domains": ("poco.net", "mi.com", "xiaomi.com", "i01.appmifile.com"), "collects": True},
    {"brand": "OPPO", "key": "oppo", "official_domains": ("oppo.com",), "collects": False},
    {"brand": "realme", "key": "realme", "official_domains": ("realme.com",), "collects": False},
    {"brand": "vivo", "key": "vivo", "official_domains": ("vivo.com",), "collects": False},
    {"brand": "Honor", "key": "honor", "official_domains": ("honor.com",), "collects": False},
    {"brand": "Huawei", "key": "huawei", "official_domains": ("huawei.com", "consumer.huawei.com"), "collects": False},
    {"brand": "OnePlus", "key": "oneplus", "official_domains": ("oneplus.com",), "collects": False},
    {"brand": "Motorola", "key": "motorola", "official_domains": ("motorola.com",), "collects": False},
    {"brand": "Nokia", "key": "nokia", "official_domains": ("nokia.com",), "collects": False},
    {"brand": "Google Pixel", "key": "google_pixel", "official_domains": ("store.google.com", "google.com"), "collects": False},
    {"brand": "Nothing", "key": "nothing", "official_domains": ("nothing.tech",), "collects": False},
]

_BY_KEY = {b["key"]: b for b in BRANDS}
_BY_NAME = {b["brand"].lower(): b for b in BRANDS}


def all_brand_keys() -> list[str]:
    return [b["key"] for b in BRANDS]


def brand_by_key(key: str) -> dict | None:
    return _BY_KEY.get((key or "").lower())


def resolve_brand(name_or_key: str) -> dict | None:
    n = (name_or_key or "").strip().lower()
    return _BY_KEY.get(n) or _BY_NAME.get(n)


def is_registered_brand(name: str) -> bool:
    return (name or "").strip().lower() in _BY_NAME or (name or "").strip().lower() in _BY_KEY


def official_domains(key: str) -> tuple:
    b = brand_by_key(key)
    return b["official_domains"] if b else ()


def is_official_host_for(key: str, url: str) -> bool:
    u = (url or "").lower()
    return any(d in u for d in official_domains(key))
