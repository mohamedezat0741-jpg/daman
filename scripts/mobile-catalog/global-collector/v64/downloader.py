"""V6.4 downloader — validate downloaded bytes (MIME + valid image + minimum dimensions + SHA256). Uses the injected
browser-context downloader; never urllib for CDN assets that need the session."""
from __future__ import annotations

import hashlib
import io

MIN_DIM = 500

CODE_DOWNLOAD_FAILED = "IMAGE_DOWNLOAD_FAILED"
CODE_MIME = "IMAGE_CONTENT_TYPE_INVALID"
CODE_BYTES = "IMAGE_BYTES_INVALID"
CODE_DIMS = "IMAGE_DIMENSIONS_TOO_SMALL"


def fetch_and_validate(url: str, downloader, min_dim: int = MIN_DIM) -> dict:
    """Return {ok, data, sha256, width, height, format, code}."""
    try:
        data, ctype = downloader(url)
    except Exception as e:
        return {"ok": False, "code": CODE_DOWNLOAD_FAILED, "error": str(e)[:80]}
    if not data:
        return {"ok": False, "code": CODE_DOWNLOAD_FAILED}
    if not (ctype or "").startswith("image/"):
        return {"ok": False, "code": CODE_MIME, "mime": ctype}
    try:
        im = __import__("PIL.Image", fromlist=["Image"]).open(io.BytesIO(data))
        w, h = im.size
        fmt = (im.format or "PNG").upper()
    except Exception:
        return {"ok": False, "code": CODE_BYTES}
    if w < min_dim or h < min_dim:
        return {"ok": False, "code": CODE_DIMS, "width": w, "height": h}
    return {"ok": True, "data": data, "sha256": hashlib.sha256(data).hexdigest(), "width": w, "height": h, "format": fmt, "mime": ctype}
