"""V6.3 Xiaomi adapter (separate canonical brand)."""
from .xiaomi_family import XiaomiFamilyAdapter
from ..brand_registry import brand_by_key


class XiaomiAdapter(XiaomiFamilyAdapter):
    brand_name = "Xiaomi"
    brand_key = "xiaomi"
    supported_regions = ("global", "us")
    official_domains = brand_by_key("xiaomi")["official_domains"]
    collects = True
    listing_urls = ("https://www.mi.com/global/phone/", "https://www.mi.com/global/")


ADAPTER = XiaomiAdapter()
