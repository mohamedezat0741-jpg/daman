"""V6.3 Redmi adapter (separate canonical brand; reuses Xiaomi infra)."""
from .xiaomi_family import XiaomiFamilyAdapter
from ..brand_registry import brand_by_key


class RedmiAdapter(XiaomiFamilyAdapter):
    brand_name = "Redmi"
    brand_key = "redmi"
    supported_regions = ("global", "us")
    official_domains = brand_by_key("redmi")["official_domains"]
    collects = True
    listing_urls = ("https://www.mi.com/global/product/list/redmi/", "https://www.mi.com/global/")


ADAPTER = RedmiAdapter()
