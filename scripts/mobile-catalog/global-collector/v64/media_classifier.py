"""V6.4 media classifier — brand-agnostic packshot-class classification + rejection of non-product assets."""
from __future__ import annotations

import re

_REJECT_TOKENS = ("/compare", "compare_", "carrier", "trade-in", "tradein", "financing", "payment", "applecare",
                  "/support", "chip", "logo", "icon", "badge", "sprite", "nav_", "feature", "lifestyle",
                  "magsafe", "airpod", "earbud", "buds", "watch", "/band", "-band", "ipad", "tablet", "macbook",
                  "case", "cover", "charger", "cable", "adapter", "accessor", "banner", "hero-lifestyle")
_PRIMARY_CLASSES = ("FRONT", "BACK", "FRONT_BACK_COMPOSITION", "HERO_RENDER", "GALLERY_RENDER", "OFFICIAL_PRODUCT_RENDER")


def _wid_hei(url):
    w = re.search(r"[?&](?:wid|w)=(\d+)", url or "")
    h = re.search(r"[?&](?:hei|h)=(\d+)", url or "")
    return (int(w.group(1)) if w else 0, int(h.group(1)) if h else 0)


def classify(url: str) -> dict:
    u = (url or "").lower()
    reasons = []
    if any(t in u for t in _REJECT_TOKENS):
        reasons.append("non-product / accessory / logo / feature / lifestyle asset")
    if not (re.search(r"\.(png|jpg|jpeg|webp|avif)", u) or "image" in u or "/is/image/" in u):
        reasons.append("not an image asset")
    wid, hei = _wid_hei(url)
    if "front-back" in u or "frontback" in u:
        klass = "FRONT_BACK_COMPOSITION"
    elif "-front" in u or "_front" in u:
        klass = "FRONT"
    elif "-back" in u or "_back" in u:
        klass = "BACK"
    elif "hero" in u:
        klass = "HERO_RENDER"
    elif ("gallery" in u or "finish-select" in u or "storage-select" in u):
        klass = "SWATCH" if (0 < max(wid, hei) < 400) else "GALLERY_RENDER"
    elif "/is/image/" in u or "product" in u or "kv" in u:
        klass = "OFFICIAL_PRODUCT_RENDER"
    else:
        klass = "GALLERY_RENDER"
    if klass == "SWATCH":
        reasons.append("swatch is not a primary packshot")
    return {"candidate_class": klass, "hint_wid": wid, "hint_hei": hei, "rejection_reasons": reasons,
            "is_primary_class": klass in _PRIMARY_CLASSES and not reasons}
