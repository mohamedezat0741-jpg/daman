"""V6.6 source adapter contract. Every adapter yields NORMALIZED source records (never writes final catalog files);
they feed the reconciliation layer. A record carries field-level provenance and confidence signals.

Normalized source record shape:
  source_id, source_type, source_tier, fetched_at, source_url, brand, commercial_model, family, generation, variant,
  region, specifications{}, colors[], storage_options[], ram_options[], model_codes[], part_numbers[], media[],
  raw_identity_text, field_provenance{}, confidence_signals{}
"""
from __future__ import annotations

import re

from v66 import evidence_tiers as T
from v66 import field_provenance as FP
from v66 import model_identity as MI

# spec fields carried through with per-field provenance
SPEC_FIELDS = ("display_size", "display_type", "resolution", "chipset", "cpu", "gpu", "battery", "charging",
               "rear_camera", "front_camera", "os", "dimensions", "weight", "sim", "network", "connector",
               "protection", "launch_date", "status")


def _fv(value, tier, url, conf="medium"):
    return FP.make(value, tier, url, conf) if value not in (None, "", [], ()) else None


def normalize_record(source_id: str, source_type: str, source_tier: str, fetched_at: str, source_url: str,
                     raw: dict, region: str = "global") -> dict | None:
    """Turn a raw source dict into a normalized, provenance-carrying source record. Returns None if not a phone."""
    ident = MI.identity(raw.get("brand", ""), raw.get("commercial_model") or raw.get("model") or raw.get("name", ""), region)
    if not ident:
        return None
    specs = {k: raw.get(k) for k in SPEC_FIELDS if raw.get(k) not in (None, "", [], ())}
    colors = _as_list(raw.get("colors"))
    storage = _as_list(raw.get("storage_options") or raw.get("storage"))
    ram = _as_list(raw.get("ram_options") or raw.get("ram"))
    model_codes = _as_list(raw.get("model_codes") or raw.get("model_code"))
    part_numbers = raw.get("part_numbers") or []
    media = raw.get("media") or []

    # field-level provenance: identity fields from this source's tier, each spec its own entry
    prov = {}
    for f in FP.IDENTITY_FIELDS:
        prov[f] = FP.make(ident[f], source_tier, source_url, "high" if source_tier == T.TIER_1 else "medium")
    for k, v in specs.items():
        prov[k] = FP.make(v, source_tier, source_url, "medium")
    if colors:
        prov["colors"] = FP.make(colors, source_tier, source_url, "medium")
    if storage:
        prov["storage_options"] = FP.make(storage, source_tier, source_url, "medium")
    if ram:
        prov["ram_options"] = FP.make(ram, source_tier, source_url, "medium")

    return {
        "source_id": source_id, "source_type": source_type, "source_tier": source_tier,
        "fetched_at": fetched_at, "source_url": source_url,
        **{k: ident[k] for k in ("brand", "commercial_model", "family", "generation", "variant", "region", "canonical_key", "catalog_row_id")},
        "specifications": specs, "colors": colors, "storage_options": storage, "ram_options": ram,
        "model_codes": model_codes, "part_numbers": part_numbers, "media": media,
        "raw_identity_text": (raw.get("commercial_model") or raw.get("model") or raw.get("name") or "")[:200],
        "field_provenance": prov,
        "confidence_signals": {"tier": source_tier, "has_specs": bool(specs), "has_media": bool(media),
                                "identity_confidence": "high" if source_tier == T.TIER_1 else "medium"},
    }


def _as_list(v):
    if v is None:
        return []
    if isinstance(v, (list, tuple)):
        return [str(x).strip() for x in v if str(x).strip()]
    return [p.strip() for p in re.split(r"[;,/|]", str(v)) if p.strip()]
