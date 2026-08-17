"""V7.0 geometry normalizer — normalize raw geometry dicts into canonical mm/g/inch values with FIELD-LEVEL
provenance. Never fabricates: absent inputs stay absent; unparseable numeric inputs are dropped (not guessed).
"""
from __future__ import annotations

from v66 import field_provenance as FP
from v70 import measurement_units as U
from v70 import physical_schema as PS


def normalize_geometry(raw: dict, tier: str, source_url: str = "", confidence: str = "medium",
                       length_fields=PS.LENGTH_MM_FIELDS, source_id: str = "") -> dict:
    """Return {values: {field: normalized}, provenance: {field: FieldValue}}. Only fields actually present survive.
    Each provenance entry carries source_id + source_url + source_tier (evidence tier) for per-field traceability."""
    values, prov = {}, {}
    for f, v in (raw or {}).items():
        if v in (None, "", []):
            continue
        if f in length_fields:
            n = U.parse_length_mm(v)
            if n is None:
                continue                       # unparseable numeric -> dropped, never fabricated
            values[f] = n
        elif f == "body_weight_g":
            n = U.parse_mass_g(v)
            if n is None:
                continue
            values[f] = n
        elif f == "display_size_inch":
            n = U.parse_inches(v)
            if n is None:
                continue
            values[f] = n
        else:
            values[f] = v if not isinstance(v, str) else v.strip()
        pv = FP.make(values[f], tier, source_url, confidence)
        if source_id:
            pv["source_id"] = source_id
        prov[f] = pv
    return {"values": values, "provenance": prov}
