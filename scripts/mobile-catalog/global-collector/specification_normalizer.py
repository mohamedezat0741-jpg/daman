"""GMC Global Collector — specification normalizer (PURE).

Normalizes officially-extracted spec values into (normalized_value, unit, confidence). NEVER guesses a missing value:
an absent/blank raw value returns None. Deterministic; no network.
"""
from __future__ import annotations

import re
from collector_core import FieldEvidence, sha256_hex

# canonical field keys the collector understands (superset; a device fills only what the official source exposes).
FIELD_KEYS = (
    "brand", "commercial_model", "model_code", "family", "release_year", "region", "network_generation",
    "form_factor", "display_size_inches", "display_type", "display_resolution", "display_refresh_rate_hz",
    "chipset", "operating_system", "ram_gb", "storage_gb", "battery_mah", "charging_wattage", "rear_camera",
    "front_camera", "dimensions_mm", "weight_g", "connector_type", "usb_standard", "bluetooth_version",
    "nfc_supported", "sim_configuration", "water_resistance", "colors",
)

_BIDI = re.compile(r"[‎‏‪-‮⁦-⁩]")


def _clean(s: str) -> str:
    return _BIDI.sub("", str(s)).replace("\xa0", " ").strip()


def _num(s: str) -> str | None:
    m = re.search(r"-?\d+(?:\.\d+)?", s.replace(",", ""))
    return m.group(0) if m else None


def normalize(field_key: str, raw_value, source_url: str, evidence_excerpt: str = "", extraction_method: str = "official_dom") -> FieldEvidence | None:
    """Return a FieldEvidence, or None when the value is missing (never invented). review_status stays 'review_required'."""
    if raw_value is None:
        return None
    raw = _clean(raw_value)
    if raw == "" or raw.lower() in ("n/a", "na", "-", "none", "null"):
        return None

    unit = ""
    norm = raw
    conf = 0.9

    if field_key == "battery_mah":
        n = _num(raw)
        if not n:
            return None
        norm, unit = n, "mAh"
    elif field_key == "weight_g":
        n = _num(raw)
        if not n:
            return None
        norm, unit = n, "g"
    elif field_key == "display_size_inches":
        n = _num(raw)
        if not n:
            return None
        norm, unit = n, "inch"
    elif field_key == "display_refresh_rate_hz":
        n = _num(raw)
        if not n:
            return None
        norm, unit = n, "Hz"
    elif field_key == "charging_wattage":
        n = _num(raw)
        if not n:
            return None
        norm, unit = n, "W"
    elif field_key in ("ram_gb", "storage_gb"):
        # keep option list as-is but normalized separators; official pages list e.g. "8 GB / 12 GB"
        opts = [o for o in re.split(r"[\/,]| or ", raw) if o.strip()]
        nums = [x for x in (_num(o) for o in opts) if x]
        if not nums:
            return None
        norm, unit = ",".join(nums), "GB"
    elif field_key == "release_year":
        m = re.search(r"(19|20)\d{2}", raw)
        if not m:
            return None
        norm = m.group(0)
    elif field_key == "nfc_supported":
        low = raw.lower()
        if any(k in low for k in ("yes", "supported", "nfc", "true", "متوفر", "نعم")):
            norm = "true"
        elif any(k in low for k in ("no", "not", "false", "غير")):
            norm = "false"
        else:
            return None
    else:
        # free-text official fields (display_type, chipset, os, cameras, dims, colors, connector, bluetooth, sim, water)
        norm = re.sub(r"\s+", " ", raw)
        conf = 0.8

    return FieldEvidence(
        field_key=field_key,
        raw_value=raw,
        normalized_value=norm,
        unit=unit,
        source_url=source_url,
        evidence_excerpt=(evidence_excerpt or raw)[:400],
        evidence_hash=sha256_hex(f"{field_key}|{norm}|{unit}|{source_url}"),
        extraction_method=extraction_method,
        confidence=conf,
        review_status="review_required",
    )
