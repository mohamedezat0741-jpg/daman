"""V7.0 workshop verification — normalize technician installation results. Proves OBSERVED fit under recorded
conditions, NOT manufacturer equivalence. Partial function never becomes a fully-verified/exact result. No
credentials/tokens are stored.
"""
from __future__ import annotations

import hashlib

from v70 import physical_schema as PS

_FIELDS = ("verification_id", "technician_id", "workshop_id", "verification_date", "part_id", "target_device",
           "installation_attempted", "installation_successful", "power_on_successful", "touch_test_passed",
           "display_test_passed", "fingerprint_test_passed", "camera_test_passed", "earpiece_test_passed",
           "proximity_test_passed", "charging_test_passed", "button_test_passed", "case_fit_observation",
           "protector_fit_observation", "required_modification", "failure_reason", "notes", "photo_references",
           "reviewer_status")
_SECRET_KEYS = ("password", "token", "secret", "credential", "cookie", "session")


def _b(v):
    return str(v).strip().lower() in ("true", "yes", "1", "pass", "passed", "success")


def normalize(row: dict) -> dict:
    rec = {k: row.get(k) for k in _FIELDS if row.get(k) not in (None, "")}
    for k in list(rec):
        if any(s in k.lower() for s in _SECRET_KEYS):
            rec.pop(k, None)                      # never store credentials
    rec.setdefault("verification_id", "wsv:" + hashlib.sha1("|".join(str(row.get(k, "")) for k in ("technician_id", "part_id", "target_device", "verification_date")).encode()).hexdigest()[:16])
    rec["status"] = classify(rec)
    return rec


def classify(rec: dict) -> str:
    if not _b(rec.get("installation_attempted", True)):
        return "UNREVIEWED"
    if not _b(rec.get("installation_successful")):
        return "VERIFIED_INSTALL_FAILURE"
    func = ("power_on_successful", "touch_test_passed", "display_test_passed")
    present = [k for k in func if rec.get(k) not in (None, "")]
    if present and all(_b(rec.get(k)) for k in present):
        # full functional success only if the tested functions all passed
        extra = ("fingerprint_test_passed", "camera_test_passed", "earpiece_test_passed", "charging_test_passed", "button_test_passed")
        extra_present = [k for k in extra if rec.get(k) not in (None, "")]
        if extra_present and not all(_b(rec.get(k)) for k in extra_present):
            return "VERIFIED_PARTIAL_FUNCTION"
        return "VERIFIED_FUNCTIONAL_SUCCESS"
    if present and any(_b(rec.get(k)) for k in present):
        return "VERIFIED_PARTIAL_FUNCTION"
    return "VERIFIED_PHYSICAL_FIT"


def is_success(status: str) -> bool:
    return status in ("VERIFIED_INSTALL_SUCCESS", "VERIFIED_FUNCTIONAL_SUCCESS")


def is_failure(status: str) -> bool:
    return status == "VERIFIED_INSTALL_FAILURE"


def is_partial(status: str) -> bool:
    return status == "VERIFIED_PARTIAL_FUNCTION"
