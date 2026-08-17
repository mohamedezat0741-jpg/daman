"""V6.6 source registry — the configured sources feeding the aggregator, and the supported-brand universe.

Sources are declared with their evidence tier so provenance is explicit end-to-end. Two always-available sources:
  * PRESERVED_EVIDENCE  (TIER_1) — reuses all prior verified project evidence (Apple V5-V6.5, Samsung V4-V6.4,
    POCO V6.3 identities, images/options/SKUs). Never fabricated; carried forward verbatim.
  * STRUCTURED_IDENTITY_SEED (TIER_2) — a curated set of real, publicly-known 2020+ commercial model IDENTITIES
    across the supported brands. Identity-only (brand + model + family + generation + variant); NO fabricated specs.
    Explicitly labelled TIER_2 — never represented as manufacturer evidence.

Local dataset inputs (distributor/supplier feeds) are registered at run time as TIER_3 sources via bulk_ingestion.
"""
from __future__ import annotations

from v66 import evidence_tiers as T

# extended supported-brand universe (registry brands + V6.6 additions). Unknown brands seen in sources become
# AUTO_DISCOVERED_BRAND_CANDIDATE and are never silently activated for production.
SUPPORTED_BRANDS = [
    "Apple", "Samsung", "Xiaomi", "Redmi", "POCO", "OPPO", "realme", "vivo", "Honor", "Huawei", "OnePlus",
    "Motorola", "Nokia", "Google Pixel", "Nothing", "Tecno", "Infinix", "itel", "ZTE", "nubia", "ASUS", "Sony",
    "Lenovo", "Meizu",
]

# a stable public reference note travels with every seed field as its source_url (no secrets / no live scrape)
_SEED_REF = "structured-reference://public-mobile-device-identity-catalog"

# curated real 2020+ commercial model identities per brand (identity only — specs left to Tier 1/2 enrichment).
_IDENTITY_SEED = {
    "Samsung": ["Galaxy S20", "Galaxy S20+", "Galaxy S20 Ultra", "Galaxy S21", "Galaxy S21+", "Galaxy S21 Ultra",
                "Galaxy S22", "Galaxy S22+", "Galaxy S22 Ultra", "Galaxy S23", "Galaxy S23+", "Galaxy S23 Ultra",
                "Galaxy S24", "Galaxy S24+", "Galaxy S24 Ultra", "Galaxy S25", "Galaxy S25+", "Galaxy S25 Ultra",
                "Galaxy S21 FE", "Galaxy S23 FE", "Galaxy S24 FE",
                "Galaxy Z Fold3", "Galaxy Z Fold4", "Galaxy Z Fold5", "Galaxy Z Fold6",
                "Galaxy Z Flip3", "Galaxy Z Flip4", "Galaxy Z Flip5", "Galaxy Z Flip6",
                "Galaxy A54 5G", "Galaxy A55 5G", "Galaxy A34 5G", "Galaxy A35 5G", "Galaxy A15", "Galaxy A25 5G",
                "Galaxy A05s", "Galaxy A14", "Galaxy A73 5G", "Galaxy M34 5G", "Galaxy A06"],
    "Xiaomi": ["Xiaomi 11", "Xiaomi 11T", "Xiaomi 11T Pro", "Xiaomi 12", "Xiaomi 12 Pro", "Xiaomi 12T",
               "Xiaomi 12T Pro", "Xiaomi 13", "Xiaomi 13 Pro", "Xiaomi 13T", "Xiaomi 13T Pro", "Xiaomi 14",
               "Xiaomi 14 Ultra", "Xiaomi 14T", "Xiaomi 14T Pro", "Xiaomi 15", "Xiaomi 15 Ultra"],
    "Redmi": ["Redmi Note 10 Pro", "Redmi Note 11", "Redmi Note 11 Pro", "Redmi Note 12", "Redmi Note 12 Pro",
              "Redmi Note 13", "Redmi Note 13 Pro", "Redmi Note 13 Pro+ 5G", "Redmi Note 14", "Redmi Note 14 Pro",
              "Redmi Note 14 Pro+ 5G", "Redmi 12", "Redmi 13", "Redmi 13C", "Redmi 14C", "Redmi A3"],
    "OPPO": ["OPPO Find X5", "OPPO Find X5 Pro", "OPPO Find X6 Pro", "OPPO Find X7 Ultra", "OPPO Find N3",
             "OPPO Find N3 Flip", "OPPO Reno 8", "OPPO Reno 8 Pro", "OPPO Reno 10", "OPPO Reno 10 Pro",
             "OPPO Reno 11", "OPPO Reno 12", "OPPO Reno 12 Pro", "OPPO A78", "OPPO A98", "OPPO A3 Pro"],
    "realme": ["realme GT 2 Pro", "realme GT 3", "realme GT 5", "realme GT 6", "realme 11 Pro", "realme 11 Pro+",
               "realme 12 Pro", "realme 12 Pro+", "realme 12+", "realme C55", "realme C67", "realme Narzo 70 Pro"],
    "vivo": ["vivo X80 Pro", "vivo X90 Pro", "vivo X100", "vivo X100 Pro", "vivo V27", "vivo V29", "vivo V30",
             "vivo V30 Pro", "vivo Y36", "vivo Y100", "iQOO 12", "iQOO Neo9 Pro"],
    "Honor": ["Honor Magic4 Pro", "Honor Magic5 Pro", "Honor Magic6 Pro", "Honor 90", "Honor 90 Pro",
              "Honor X9b", "Honor X8b", "Honor Magic V2", "Honor 200 Pro"],
    "Huawei": ["Huawei P40 Pro", "Huawei P50 Pro", "Huawei P60 Pro", "Huawei Mate 40 Pro", "Huawei Mate 50 Pro",
               "Huawei Mate 60 Pro", "Huawei Nova 11", "Huawei Nova 12", "Huawei Pura 70 Pro"],
    "OnePlus": ["OnePlus 9", "OnePlus 9 Pro", "OnePlus 10 Pro", "OnePlus 11", "OnePlus 12", "OnePlus 12R",
                "OnePlus 13", "OnePlus Nord 3", "OnePlus Nord 4", "OnePlus Nord CE 3"],
    "Motorola": ["Motorola Edge 30", "Motorola Edge 40", "Motorola Edge 40 Pro", "Motorola Edge 50 Pro",
                 "Motorola Razr 40", "Motorola Razr 40 Ultra", "Moto G84", "Moto G54", "Moto G14"],
    "Nokia": ["Nokia G21", "Nokia G42", "Nokia XR21", "Nokia C32", "Nokia G22"],
    "Google Pixel": ["Google Pixel 6", "Google Pixel 6 Pro", "Google Pixel 6a", "Google Pixel 7", "Google Pixel 7 Pro",
                     "Google Pixel 7a", "Google Pixel 8", "Google Pixel 8 Pro", "Google Pixel 8a", "Google Pixel 9",
                     "Google Pixel 9 Pro", "Google Pixel 9 Pro XL"],
    "Nothing": ["Nothing Phone 1", "Nothing Phone 2", "Nothing Phone 2a", "Nothing Phone 3a", "Nothing Phone 3a Pro"],
    "Tecno": ["Tecno Camon 20", "Tecno Camon 30", "Tecno Spark 20", "Tecno Spark 10", "Tecno Phantom V Fold",
              "Tecno Pova 6 Pro"],
    "Infinix": ["Infinix Note 30", "Infinix Note 40", "Infinix Hot 40", "Infinix Zero 30", "Infinix Smart 8"],
    "itel": ["itel A70", "itel P55", "itel S23"],
    "ZTE": ["ZTE Blade V50", "ZTE Axon 50 Ultra"],
    "nubia": ["nubia Z50", "nubia Z60 Ultra", "nubia Neo 2"],
    "ASUS": ["ASUS Zenfone 10", "ASUS Zenfone 11 Ultra", "ASUS ROG Phone 7", "ASUS ROG Phone 8 Pro"],
    "Sony": ["Sony Xperia 1 V", "Sony Xperia 5 V", "Sony Xperia 10 V", "Sony Xperia 1 VI"],
    "Lenovo": ["Lenovo Legion Y70", "Lenovo Legion Phone Duel 2"],
    "Meizu": ["Meizu 20", "Meizu 21"],
    "Apple": ["iPhone 12", "iPhone 12 Pro", "iPhone 12 Pro Max", "iPhone 13", "iPhone 13 Pro", "iPhone 13 Pro Max",
              "iPhone SE 2022", "iPhone 14", "iPhone 14 Plus", "iPhone 14 Pro", "iPhone 14 Pro Max", "iPhone 15",
              "iPhone 15 Plus", "iPhone 15 Pro", "iPhone 15 Pro Max", "iPhone 16", "iPhone 16 Plus", "iPhone 16 Pro",
              "iPhone 16 Pro Max"],
}


def registered_sources() -> list:
    """Declared always-available sources (excludes run-time local dataset inputs)."""
    return [
        {"source_id": "preserved_evidence_v6", "source_type": "PRESERVED_PROJECT_EVIDENCE", "source_tier": T.TIER_1,
         "note": "prior verified Apple/Samsung/POCO evidence carried forward verbatim"},
        {"source_id": "structured_identity_seed", "source_type": "STRUCTURED_IDENTITY_SEED", "source_tier": T.TIER_2,
         "note": "curated real 2020+ commercial model identities; identity-only; TIER_2, not manufacturer evidence"},
    ]


def seed_rows(brands: set | None = None, since_year: int | None = None) -> list:
    """Yield raw identity rows for the structured identity seed (optionally brand-filtered)."""
    rows = []
    for brand, models in _IDENTITY_SEED.items():
        if brands and brand not in brands:
            continue
        for m in models:
            # pass the raw model; identity normalization decides brand prefixing (Apple/Samsung are self-identifying)
            rows.append({"brand": brand, "commercial_model": m})
    return rows


def seed_source_url() -> str:
    return _SEED_REF
