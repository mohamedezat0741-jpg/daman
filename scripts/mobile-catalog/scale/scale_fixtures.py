"""Workstream J — synthetic fixtures for PERFORMANCE testing ONLY. Deterministic (seedless: derived from index).
Synthetic data must NEVER enter real research outputs — callers write it to a scratch dir only.
"""
from __future__ import annotations

import hashlib

_BRANDS = ["Samsung", "Xiaomi", "OPPO", "realme", "vivo", "Honor", "Infinix", "Tecno", "Apple", "Redmi"]
_VARIANTS = ["", " 5G", " 4G", " Pro", " Pro+", " Ultra", " Plus", " Lite"]


def gen_devices(n: int):
    for i in range(n):
        b = _BRANDS[i % len(_BRANDS)]
        model = f"{b} SynthModel {i // len(_VARIANTS)}{_VARIANTS[i % len(_VARIANTS)]}".strip()
        yield {"brand": b, "commercial_model": model, "variant": _VARIANTS[i % len(_VARIANTS)].strip() or "base",
               "canonical_key": ["SYN", b.lower(), model.lower(), (_VARIANTS[i % len(_VARIANTS)].strip() or "base").lower()],
               "catalog_row_id": "syn:" + hashlib.sha1(f"{b}|{model}".encode()).hexdigest()[:14],
               "model_codes": [f"SYN-{i:05d}"], "aliases": [], "strongest_tier": "SYNTHETIC"}


def gen_parts(n: int, device_count: int):
    for i in range(n):
        yield {"part_id": "synpart:" + f"{i:07d}", "part_type": "DISPLAY_ASSEMBLY", "source_id": f"syn_sup_{i % 50}",
               "source_tier": "TIER_3_SUPPLIER_FITMENT_CLAIM", "manufacturer_part_number": "",
               "claimed_compatible_models": [f"{_BRANDS[(i + k) % len(_BRANDS)]} SynthModel {(i + k) % (device_count // len(_VARIANTS) + 1)}" for k in range(1 + (i % 3))]}


def gen_claims(n: int):
    """Raw claim rows (with intentional ~10% duplicates to exercise content-hash dedup)."""
    for i in range(n):
        j = i - 1 if (i % 10 == 0 and i > 0) else i          # every 10th duplicates the previous -> ~10% dup
        yield {"raw_title": f"claim-{j}", "raw_text": f"supplier fitment claim number {j}",
               "raw_fields": {"part_id": f"synpart:{j:07d}", "model": f"Model {j % 1500}"},
               "collected_at": "2026-07-29T00:00:00Z", "record_type": "SUPPLIER_FITMENT", "parse_status": "OK"}
