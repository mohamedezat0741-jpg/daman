"""V6.3 BrandAdapter contract. Every brand adapter returns COMMON normalized structures; brand-specific data is
namespaced under brand_metadata.<key>. No brand-specific field may leak into the unified catalog otherwise.
"""
from __future__ import annotations

CATALOG_READY = "CATALOG_READY"
CATALOG_READY_WITH_OPTIONAL_GAPS = "CATALOG_READY_WITH_OPTIONAL_GAPS"
REVIEW_REQUIRED = "REVIEW_REQUIRED"
AUTO_DISCOVERED_CANONICAL_CANDIDATE = "AUTO_DISCOVERED_CANONICAL_CANDIDATE"

MEDIA_CLASSES = ("FRONT", "BACK", "FRONT_BACK_COMPOSITION", "HERO_RENDER", "GALLERY_RENDER", "OFFICIAL_PRODUCT_RENDER", "GALLERY", "COMPOSITION", "HERO")


class BrandAdapter:
    """Strict interface. Subclasses set brand_name/key/official_domains and implement discover/normalize/options/media."""
    brand_name = ""
    brand_key = ""
    supported_regions = ("us",)
    official_domains: tuple = ()
    collects = False        # False => ADAPTER_REGISTERED_NOT_YET_COLLECTED

    # ── discovery ──
    def discovery_sources(self, region: str = "us") -> list:
        return []

    def discover_models(self, region: str = "us", offline: bool = True, fetch=None) -> list:
        """Return a list of raw model dicts: {commercial_model, region, official_source_url, brand_metadata, ...}.
        A pending adapter (collects=False) returns [] and NEVER fabricates models."""
        return []

    # ── normalization ──
    def normalize_model(self, raw: dict) -> dict:
        from .canonical_normalizer import normalize
        return normalize(self.brand_name, raw)

    def known_variant_rules(self) -> dict:
        return {}

    def validate_model_exactness(self, url: str, commercial_model: str) -> int:
        """>0 if the asset URL exactly matches the model (brand/generation/variant); <=0 otherwise."""
        return 0

    # ── options / media / skus ──
    def extract_options(self, raw: dict) -> dict:
        return {"colors": raw.get("colors", []), "storage": raw.get("storage", [])}

    def build_media_sources(self, model: str, region: str = "us") -> list:
        return []

    def classify_media_asset(self, url: str, model: str) -> dict:
        from apple_response_extract import classify_media_asset as _c
        return _c(url, model, "")

    def extract_optional_skus(self, raw: dict) -> list:
        return raw.get("optional_part_numbers", [])

    def produce_provenance(self, model: str, source_url: str, source_type: str = "") -> dict:
        return {"commercial_model": model, "brand": self.brand_name, "official_source_url": source_url, "source_type": source_type}

    def is_official_host(self, url: str) -> bool:
        u = (url or "").lower()
        return any(d in u for d in self.official_domains)
