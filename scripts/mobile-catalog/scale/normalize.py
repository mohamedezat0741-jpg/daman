"""Workstream C — normalization with field-level provenance.

Turns raw records into normalized dataset rows (JSONL). Every normalized field keeps: source_id, source_url,
source_tier, raw_value, normalized_value, confidence, extraction_method, collected_at, parser_version. Reuses V7.0
measurement units + V6.6 identity so normalization is consistent with the compatibility engines.
"""
from __future__ import annotations

import json
import os

from v66 import model_identity as MI
from v70 import measurement_units as U

NORM_ROOT = os.path.join("data", "mobile-catalog-normalized")

DATASETS = ("device_identity_candidates", "device_specifications", "model_codes", "aliases", "parts",
            "supplier_fitment_claims", "display_cross_references", "protector_templates", "case_fitment_claims",
            "workshop_verifications")

_LEN_FIELDS = ("body_height_mm", "body_width_mm", "body_thickness_mm", "front_glass_height_mm", "front_glass_width_mm")


def prov(raw, norm, rec, method):
    return {"source_id": rec.get("source_id"), "source_url": rec.get("source_url", ""),
            "source_tier": rec.get("source_tier"), "raw_value": raw, "normalized_value": norm,
            "confidence": rec.get("_confidence", "medium"), "extraction_method": method,
            "collected_at": rec.get("collected_at", ""), "parser_version": rec.get("parser_version", "")}


def normalize_field(field: str, raw, rec) -> dict:
    if field in _LEN_FIELDS or field.endswith("_mm"):
        return prov(raw, U.parse_length_mm(raw), rec, "length_mm")
    if field == "body_weight_g":
        return prov(raw, U.parse_mass_g(raw), rec, "mass_g")
    if field == "display_size_inch":
        return prov(raw, U.parse_inches(raw), rec, "inch")
    return prov(raw, (str(raw).strip() if raw is not None else None), rec, "verbatim")


def device_identity_from_raw(rec: dict) -> dict | None:
    f = rec.get("raw_fields", {})
    ident = MI.identity(f.get("brand", ""), f.get("commercial_model") or f.get("model") or rec.get("raw_title", ""), f.get("region", "global"))
    if not ident:
        return None
    return {**ident, "model_codes": _as_list(f.get("model_codes") or f.get("model_code")),
            "provenance": {"commercial_model": prov(rec.get("raw_title"), ident["commercial_model"], rec, "identity_normalize")},
            "source_id": rec.get("source_id"), "source_tier": rec.get("source_tier"), "raw_record_id": rec.get("raw_record_id")}


def _as_list(v):
    if v is None:
        return []
    if isinstance(v, (list, tuple)):
        return [str(x).strip() for x in v if str(x).strip()]
    import re
    return [p.strip() for p in re.split(r"[;,/|]", str(v)) if p.strip()]


def write_dataset(name: str, rows: list, root: str = NORM_ROOT):
    if name not in DATASETS:
        raise ValueError("unknown dataset " + name)
    os.makedirs(root, exist_ok=True)
    tmp = os.path.join(root, name + ".jsonl.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(tmp, os.path.join(root, name + ".jsonl"))


def read_dataset(name: str, root: str = NORM_ROOT):
    p = os.path.join(root, name + ".jsonl")
    if not os.path.exists(p):
        return
    for line in open(p, encoding="utf-8"):
        if line.strip():
            yield json.loads(line)
