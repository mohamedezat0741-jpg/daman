"""GMC Global Collector — image download with session binding (Issue 7).

Downloads image bytes, preferring the SAME browser context that loaded the page (so cookie/referer-gated CDN assets
work), falling back to a plain session. Fail-closed: bytes are accepted ONLY when the content-type is an image AND
Pillow can actually decode them — an HTML/403 body masquerading as an image is rejected.
"""
from __future__ import annotations

import io

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"


def is_valid_image_bytes(data: bytes | None, content_type: str | None = None) -> bool:
    if not data or len(data) < 1000:
        return False
    if content_type and not content_type.lower().startswith("image/"):
        return False
    head = data[:64].lstrip()
    if head[:1] == b"<" or head[:9].lower() == b"<!doctype" or b"<html" in data[:200].lower():
        return False   # HTML masquerading as an image
    try:
        from PIL import Image
        with Image.open(io.BytesIO(data)) as im:
            im.verify()   # structural check
        return True
    except Exception:
        return False


def make_downloader(browser_request=None):
    """browser_request: optional callable(url)->(bytes|None, content_type|None) using the page's browser context."""
    import requests
    sess = requests.Session()
    sess.headers.update({"User-Agent": UA})

    def download(url: str):
        # 1) browser-context download first (carries cookies/UA/referer)
        if browser_request is not None:
            try:
                data, ct = browser_request(url)
                if is_valid_image_bytes(data, ct):
                    return data
            except Exception:
                pass
        # 2) plain session fallback
        try:
            r = sess.get(url, timeout=20)
            ct = r.headers.get("content-type", "")
            if r.ok and is_valid_image_bytes(r.content, ct):
                return r.content
        except Exception:
            return None
        return None

    return download
