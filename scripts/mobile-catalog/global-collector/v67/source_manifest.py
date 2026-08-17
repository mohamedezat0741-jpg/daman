"""V6.7 source manifest — load + validate external source declarations (source_manifest.json).

External inputs (Tier 1/2/3 feeds) MUST be declared here; a feed with no valid manifest entry is treated as an
untrusted attempt (recorded, isolated) and cannot corroborate anything. The manifest never declares the internal
seed as external.
"""
from __future__ import annotations

import json
import os

from v67 import external_source_validator as ESV


def load(path: str) -> list:
    """Load raw source declarations from a manifest file. Accepts a bare list or {"sources": [...]}."""
    if not path or not os.path.isfile(path):
        return []
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return []
    if isinstance(data, dict):
        data = data.get("sources") or data.get("source_registry") or []
    return data if isinstance(data, list) else []


def validate_all(declarations: list) -> dict:
    """Return {valid: [normalized...], invalid: [{decl, reasons}...], by_id: {id: normalized}}."""
    valid, invalid, by_id = [], [], {}
    for decl in declarations:
        res = ESV.validate(decl)
        if res["ok"]:
            valid.append(res["normalized"])
            by_id[res["normalized"]["source_id"]] = res["normalized"]
        else:
            invalid.append({"source_id": decl.get("source_id", ""), "reasons": res["reasons"]})
    return {"valid": valid, "invalid": invalid, "by_id": by_id}
