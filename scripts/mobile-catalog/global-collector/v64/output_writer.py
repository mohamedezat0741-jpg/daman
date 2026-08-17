"""V6.4 output writer — reuses the V6.3 atomic/append helpers + saves validated original images (real format + PNG
derivative + saved-hash==evidence)."""
from __future__ import annotations

import hashlib
import os

from v63.output_writer import write_jsonl, write_json, append_jsonl, read_jsonl  # noqa: F401 (re-exported)


def save_image(out_dir: str, data: bytes, fmt: str, evidence_sha: str = "") -> dict:
    from PIL import Image
    import io
    orig_dir = os.path.join(out_dir, "official_images", "original")
    excel_dir = os.path.join(out_dir, "official_images", "excel")
    os.makedirs(orig_dir, exist_ok=True)
    os.makedirs(excel_dir, exist_ok=True)
    sha = hashlib.sha256(data).hexdigest()
    if evidence_sha and evidence_sha != sha:
        raise ValueError(f"IMAGE_HASH_MISMATCH: {evidence_sha} != {sha}")
    ext = "." + {"JPEG": "jpg"}.get((fmt or "PNG").upper(), (fmt or "png").lower())
    orig = os.path.join(orig_dir, sha + ext)
    with open(orig, "wb") as f:
        f.write(data)
    if hashlib.sha256(open(orig, "rb").read()).hexdigest() != sha:
        raise ValueError("IMAGE_HASH_MISMATCH: saved original hash != evidence")
    im = Image.open(io.BytesIO(data))
    excel = os.path.join(excel_dir, sha + ".png")
    im.convert("RGB").save(excel, "PNG")
    return {"original_path": orig, "excel_path": excel, "image_sha256": sha, "dimensions": f"{im.width}x{im.height}", "format": fmt}
