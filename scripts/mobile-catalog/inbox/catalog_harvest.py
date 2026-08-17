"""SCALE-02C public-catalog candidate model + fail-closed validators.

A catalog may be intaken ONLY if it is publicly accessible (no login/paywall/private-API/credential bypass), the file
type is one the pipeline already supports, and its public-access is evidenced. Marketplace listings and protected
cloud-machine template databases are never treated as importable public catalogs. No Dev DB writes.
"""
from __future__ import annotations

SUPPORTED_FILE_TYPES = ("XLSX", "XLSM", "CSV", "TSV", "JSON", "JSONL", "NDJSON", "ZIP", "HTML", "PDF",
                        "SHOPIFY_PRODUCTS_JSON", "WOOCOMMERCE_STORE_API")
DOWNLOAD_STATES = ("DISCOVERED", "ACCESS_VERIFIED", "DOWNLOADED", "VERIFIED", "IMPORTED", "REJECTED", "QUARANTINED")
REQUIRED = ("organization", "catalog_url", "file_type", "category", "public_access_evidence",
            "usage_licensing_note", "download_status", "verification_result")


def validate_catalog(rec: dict) -> list:
    problems = []
    for k in REQUIRED:
        if rec.get(k) in (None, ""):
            problems.append(f"missing:{k}")
    url = str(rec.get("catalog_url", ""))
    if url and not url.startswith(("http://", "https://")):
        problems.append("catalog_url_not_a_url")
    ft = rec.get("file_type")
    if ft and ft not in SUPPORTED_FILE_TYPES:
        problems.append(f"unsupported_file_type:{ft}")
    ds = rec.get("download_status")
    if ds and ds not in DOWNLOAD_STATES:
        problems.append(f"unknown_download_status:{ds}")
    # fail-closed access rules — any bypass flag disqualifies the catalog
    if rec.get("requires_login"):
        problems.append("requires_login_not_public")
    if rec.get("paywalled"):
        problems.append("paywalled_not_public")
    if rec.get("private_api") or rec.get("credential_used"):
        problems.append("private_or_credentialed_access_forbidden")
    if not rec.get("public_access_evidence"):
        problems.append("no_public_access_evidence")
    return problems


def is_importable(rec: dict) -> bool:
    return not validate_catalog(rec) and not any((rec.get("requires_login"), rec.get("paywalled"),
                                                  rec.get("private_api"), rec.get("credential_used")))


def validate_catalogs(records) -> dict:
    per = [{"index": i, "org": r.get("organization"), "problems": p}
           for i, r in enumerate(records) if (p := validate_catalog(r))]
    importable = [r for r in records if is_importable(r)]
    return {"count": len(records), "invalid": len(per), "importable": len(importable), "problems": per}
