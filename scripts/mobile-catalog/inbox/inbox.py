"""Inbox registration + processing-state model + source-pack manifests.

Each real file gets an inbox_file_id, SHA-256, detected format/record-type, and a processing state. Files never move
to processed unless all gates pass. Unknown source identity -> QUARANTINED/REVIEW_REQUIRED (never silently tiered).
All inbox data is runtime (gitignored); no Dev DB writes.
"""
from __future__ import annotations

import hashlib
import json
import os

INBOX_ROOT = os.path.join("data", "mobile-catalog-inbox")
FOLDERS = ("official-device-evidence", "supplier-display-catalogs", "supplier-case-catalogs", "protector-catalogs",
           "hydrogel-template-lists", "spare-parts-catalogs", "workshop-verifications", "saved-html", "pdf-catalogs",
           "rejected", "processed")

STATES = ("RECEIVED", "HASHED", "SOURCE_IDENTIFIED", "PARSED", "NORMALIZED", "QUARANTINED", "IMPORTED", "REPLAYED",
          "REVIEW_REQUIRED", "REJECTED")

_FMT = {".csv": "CSV", ".tsv": "TSV", ".xlsx": "XLSX", ".xlsm": "XLSX", ".json": "JSON", ".jsonl": "JSONL",
        ".ndjson": "JSONL", ".html": "HTML", ".htm": "HTML", ".zip": "ZIP", ".pdf": "PDF"}

# folder -> default record type
_RTYPE = {"official-device-evidence": "DEVICE_IDENTITY", "supplier-display-catalogs": "DISPLAY_MODULE",
          "supplier-case-catalogs": "CASE_PRODUCT", "protector-catalogs": "PROTECTOR_TEMPLATE",
          "hydrogel-template-lists": "HYDROGEL_TEMPLATE", "spare-parts-catalogs": "SUPPLIER_FITMENT",
          "workshop-verifications": "WORKSHOP_VERIFICATION", "saved-html": "DEVICE_SPECIFICATION",
          "pdf-catalogs": "SUPPLIER_FITMENT"}


def ensure_inbox(root=INBOX_ROOT):
    for f in FOLDERS:
        os.makedirs(os.path.join(root, f), exist_ok=True)
    return root


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def detect_format(path):
    return _FMT.get(os.path.splitext(path)[1].lower(), "UNKNOWN")


def register_file(path, folder, source_pack, received_at, root=INBOX_ROOT):
    """Register one real file. Returns a manifest entry (RECEIVED->HASHED->SOURCE_IDENTIFIED)."""
    sha = sha256_file(path)
    fmt = detect_format(path)
    rtype = _RTYPE.get(folder, "UNKNOWN")
    tier = source_pack.get("source_tier", "UNKNOWN")
    state = "SOURCE_IDENTIFIED" if tier != "UNKNOWN" and source_pack.get("source_pack_id") else "REVIEW_REQUIRED"
    return {
        "inbox_file_id": "inf:" + hashlib.sha1((sha + "|" + os.path.basename(path)).encode()).hexdigest()[:16],
        "original_filename": os.path.basename(path), "sha256": sha, "received_at": received_at,
        "source_organization": source_pack.get("organization", ""), "declared_source_tier": tier,
        "detected_format": fmt, "detected_record_type": rtype, "processing_state": state,
        "parser_version": "scale02", "records_extracted": 0, "records_rejected": 0,
        "destination_dataset": None, "source_pack_id": source_pack.get("source_pack_id", ""),
        "evidence_manifest": {"source_urls": source_pack.get("source_urls", []), "local_file": path},
    }


def validate_source_pack(pack: dict) -> list:
    """Return problems. Unknown identity / marketplace-as-Tier1/2 -> problems (caller quarantines)."""
    problems = []
    for req in ("source_pack_id", "organization", "source_tier", "record_types"):
        if not pack.get(req):
            problems.append(f"missing:{req}")
    tier = pack.get("source_tier")
    if tier not in ("TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "TIER_2_TRUSTED_REPAIR_REFERENCE",
                    "TIER_3_SUPPLIER_FITMENT_CLAIM", "TIER_4_WORKSHOP_VERIFICATION"):
        problems.append("unknown_or_invalid_tier")
    if pack.get("official_manufacturer") and tier != "TIER_1_MANUFACTURER_SERVICE_EVIDENCE":
        problems.append("official_manufacturer_flag_requires_tier1")
    org = (pack.get("organization") or "").lower()
    if any(m in org for m in ("marketplace", "aliexpress", "amazon", "noon", "ebay")) and tier in ("TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "TIER_2_TRUSTED_REPAIR_REFERENCE"):
        problems.append("marketplace_cannot_be_tier1_or_tier2")
    return problems


def write_inbox_manifest(entries, packs, root=INBOX_ROOT):
    ensure_inbox(root)
    with open(os.path.join(root, "inbox_manifest.jsonl"), "w", encoding="utf-8") as f:
        for e in entries:
            f.write(json.dumps(e, ensure_ascii=False) + "\n")
    with open(os.path.join(root, "source_packs.json"), "w", encoding="utf-8") as f:
        json.dump(packs, f, ensure_ascii=False, indent=2)
