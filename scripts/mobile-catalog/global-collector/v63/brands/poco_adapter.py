"""V6.3 POCO adapter (separate canonical brand; reuses Xiaomi infra)."""
from .xiaomi_family import XiaomiFamilyAdapter
from ..brand_registry import brand_by_key


class PocoAdapter(XiaomiFamilyAdapter):
    brand_name = "POCO"
    brand_key = "poco"
    supported_regions = ("global",)
    official_domains = brand_by_key("poco")["official_domains"]
    collects = True
    listing_urls = ("https://www.poco.net/global/product/", "https://www.mi.com/global/")


ADAPTER = PocoAdapter()
