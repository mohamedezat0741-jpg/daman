"""V6.3 Google Pixel adapter — REGISTERED, not yet collecting. Never fabricates models."""
from ..brand_adapter import BrandAdapter
from ..brand_registry import brand_by_key


class GooglePixelAdapter(BrandAdapter):
    brand_name = "Google Pixel"
    brand_key = "google_pixel"
    official_domains = brand_by_key("google_pixel")["official_domains"]
    collects = False

    def discover_models(self, region="us", offline=True, fetch=None):
        return []   # ADAPTER_REGISTERED_NOT_YET_COLLECTED — no fabricated models


ADAPTER = GooglePixelAdapter()
