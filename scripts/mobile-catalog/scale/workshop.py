"""Workstream I — workshop verification schema + import CONTRACT (preview only; never writes production/Dev DB).

A workshop result proves observed fit under recorded conditions, not manufacturer equivalence. Only FULL_SUCCESS /
FULL functional success may raise a display/case/protector edge toward VERIFIED_COMPATIBLE; partial success never
becomes fully-verified. Reuses V7.0 workshop status logic.
"""
from __future__ import annotations

import hashlib
import json
import re

FIELDS = ("verification_id", "branch_id", "technician_id", "tested_at", "device_id", "part_id", "result",
          "display_output", "touch_status", "fingerprint_status", "proximity_status", "brightness_status",
          "frame_fit", "case_fit", "camera_alignment", "button_alignment", "notes", "photo_evidence",
          "repeated_test_count", "confidence")

RESULTS = ("FULL_SUCCESS", "PARTIAL_SUCCESS", "FAILED_FIT", "FAILED_ELECTRICAL", "FAILED_TOUCH",
           "FAILED_FINGERPRINT", "FAILED_FRAME", "INCONCLUSIVE")

_SECRET = ("password", "token", "secret", "credential", "cookie", "session")
_ID_FIELDS = ("branch_id", "technician_id", "tested_at", "device_id", "part_id", "result")
_VALID_ID = re.compile(r"^wsv:[0-9a-f]{40}$")            # only our own SHA-1(hex)-formatted ids may be preserved


def _norm(v) -> str:
    return " ".join(str(v if v is not None else "").split()).strip()


def deterministic_verification_id(row: dict) -> str:
    """Stable across processes: SHA-256 over canonical JSON of the identity fields (sorted keys, normalized strings,
    stable unicode). NO secrets in the material. Same input -> same id; any differing field -> different id."""
    material = {k: _norm(row.get(k)) for k in _ID_FIELDS}
    blob = json.dumps(material, sort_keys=True, ensure_ascii=False)
    return "wsv:" + hashlib.sha256(blob.encode("utf-8")).hexdigest()[:40]


def normalize(row: dict) -> dict:
    rec = {k: row.get(k) for k in FIELDS if row.get(k) not in (None, "")}
    for k in list(rec):
        if any(s in k.lower() for s in _SECRET):
            rec.pop(k, None)                              # never persist credentials
    # caller-supplied verification_id kept ONLY if it matches our format; otherwise recomputed deterministically
    supplied = str(row.get("verification_id") or "")
    rec["verification_id"] = supplied if _VALID_ID.match(supplied) else deterministic_verification_id(row)
    if rec.get("result") not in RESULTS:
        rec["result"] = "INCONCLUSIVE"
    rec["promotes_to_verified"] = rec["result"] == "FULL_SUCCESS"
    rec["partial_never_verified_exact"] = True
    return rec


def import_contract(rows: list) -> dict:
    """PREVIEW-ONLY contract: enumerate what a human COULD promote; writes nothing."""
    recs = [normalize(r) for r in rows]
    promotable = [r for r in recs if r["promotes_to_verified"]]
    return {"preview_only": True, "would_write_production": False, "human_import_approved": False,
            "dev_db_writes": 0, "verifications": len(recs),
            "promotable_to_verified_compatible": len(promotable),
            "results_distribution": {r: sum(1 for x in recs if x["result"] == r) for r in RESULTS},
            "records": recs}
