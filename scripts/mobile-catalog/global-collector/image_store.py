"""GMC Global Collector — image storage (Issue 6).

Saves an accepted image by its REAL detected format (never a fake `.img`): `original/<sha>.<ext>`, plus a PNG derivative
`excel/<sha>.png` for embedding. Verifies the saved file's hash + dimensions equal the evidence; any failure raises so
the engine can drop READY state. WebP/AVIF originals are kept and a PNG derivative is recorded with derived_from_sha256.
"""
from __future__ import annotations

import io
import os
from collector_core import sha256_hex

_EXT = {"JPEG": "jpg", "JPG": "jpg", "PNG": "png", "WEBP": "webp", "GIF": "gif", "AVIF": "avif", "BMP": "bmp"}
_CT = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif", "avif": "image/avif", "bmp": "image/bmp"}


def detect_format(data: bytes) -> tuple[str, tuple[int, int]]:
    """Return (ext, (w,h)) by decoding real bytes with Pillow. Raises if not a decodable image."""
    from PIL import Image
    with Image.open(io.BytesIO(data)) as im:
        fmt = (im.format or "").upper()
        ext = _EXT.get(fmt)
        if not ext:
            raise ValueError(f"unsupported/undecodable image format: {fmt!r}")
        return ext, (im.width, im.height)


def save_accepted_image(image_dir: str, catalog_row_id: str, image_ev, data: bytes) -> dict:
    if not data:
        raise ValueError("no image bytes to save")
    sha = sha256_hex(data)
    if image_ev.image_sha256 and image_ev.image_sha256 != sha:
        raise ValueError(f"sha mismatch: evidence {image_ev.image_sha256} != bytes {sha}")
    ext, (w, h) = detect_format(data)
    if image_ev.width and image_ev.height and (image_ev.width, image_ev.height) != (w, h):
        raise ValueError(f"dimension mismatch: evidence {image_ev.width}x{image_ev.height} != file {w}x{h}")

    orig_dir = os.path.join(image_dir, "original")
    excel_dir = os.path.join(image_dir, "excel")
    os.makedirs(orig_dir, exist_ok=True)
    os.makedirs(excel_dir, exist_ok=True)
    orig_path = os.path.join(orig_dir, f"{sha}.{ext}")
    with open(orig_path, "wb") as f:
        f.write(data)
    # verify the saved original round-trips to the exact evidence hash
    with open(orig_path, "rb") as f:
        if sha256_hex(f.read()) != sha:
            raise ValueError("saved original hash does not match evidence")

    # PNG derivative for Excel embedding (always PNG; derived from the verified original)
    from PIL import Image
    excel_path = os.path.join(excel_dir, f"{sha}.png")
    with Image.open(io.BytesIO(data)) as im:
        im.convert("RGB").save(excel_path, format="PNG")

    return {"original_path": orig_path, "excel_path": excel_path, "content_type": _CT.get(ext, "application/octet-stream"), "derived_from_sha256": sha, "ext": ext}
