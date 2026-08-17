"""V6.3 Huawei adapter — REGISTERED, not yet collecting. Never fabricates models."""
from ..brand_adapter import BrandAdapter
from ..brand_registry import brand_by_key


class HuaweiAdapter(BrandAdapter):
    brand_name = "Huawei"
    brand_key = "huawei"
    official_domains = brand_by_key("huawei")["official_domains"]
    collects = False

    def discover_models(self, region="us", offline=True, fetch=None):
        return []   # ADAPTER_REGISTERED_NOT_YET_COLLECTED — no fabricated models


ADAPTER = HuaweiAdapter()
