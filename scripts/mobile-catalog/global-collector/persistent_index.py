"""GMC Global Collector — persistent duplicate index (Issue 4).

Before a run, rebuild the accepted-image index from ALL prior evidence in the batch dir (across sessions, resumes and
retries) so a reused image is detected even between runs and between brands. Only ACCEPTED images seed the index; a
device re-accepting its OWN prior image is not a duplicate.
"""
from __future__ import annotations

import csv
import glob
import json
import os

_ACCEPTED = {"EXACT_OFFICIAL_PACKSHOT", "OFFICIAL_PRODUCT_GALLERY"}


def load_persistent_image_index(out_dir: str) -> dict:
    """Returns {'sha':{sha->row_id}, 'phash':{phash->row_id}, 'url':{url->row_id}, 'sku':{sku->sha}}."""
    seen_sha: dict[str, str] = {}
    seen_phash: dict[str, str] = {}
    seen_url: dict[str, str] = {}
    seen_sku: dict[str, str] = {}
    if not out_dir or not os.path.isdir(out_dir):
        return {"sha": seen_sha, "phash": seen_phash, "url": seen_url, "sku": seen_sku}

    for path in glob.glob(os.path.join(out_dir, "*image_evidence*.csv")):
        try:
            with open(path, encoding="utf-8") as f:
                for row in csv.DictReader(f):
                    if row.get("image_status") not in _ACCEPTED:
                        continue
                    rid = row.get("catalog_row_id") or ""
                    sha = row.get("image_sha256") or ""
                    ph = row.get("perceptual_hash") or ""
                    url = row.get("source_url") or ""
                    if sha:
                        seen_sha.setdefault(sha, rid)
                    if ph:
                        seen_phash.setdefault(ph, rid)
                    if url:
                        seen_url.setdefault(url, rid)
        except Exception:
            continue

    for path in glob.glob(os.path.join(out_dir, "*device_records*.jsonl")):
        try:
            with open(path, encoding="utf-8") as f:
                for line in f:
                    if not line.strip():
                        continue
                    rec = json.loads(line)
                    rid = rec.get("catalog_row_id") or ""
                    ident = rec.get("identity") or {}
                    sku = (ident.get("resolved_sku") or "").strip()
                    for im in rec.get("images", []):
                        if im.get("image_status") in _ACCEPTED and im.get("image_sha256"):
                            seen_sha.setdefault(im["image_sha256"], rid)
                            if im.get("perceptual_hash"):
                                seen_phash.setdefault(im["perceptual_hash"], rid)
                            if sku:
                                seen_sku.setdefault(sku, im["image_sha256"])
        except Exception:
            continue

    return {"sha": seen_sha, "phash": seen_phash, "url": seen_url, "sku": seen_sku}
