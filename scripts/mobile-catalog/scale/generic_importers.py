"""Workstream E — generic file importers -> raw records for the lake.

Reuses V6.6 bulk ingestion (JSON / JSONL / CSV / XLSX / directory). PDF/local-exported-web are declared but stubbed
(no reliable offline parser here) and reported honestly rather than fabricated. Each imported row becomes a raw
record carrying source identity + a content hash (dedup happens in raw_lake).
"""
from __future__ import annotations

import os

from v66 import bulk_ingestion as BULK

SUPPORTED = (".json", ".jsonl", ".ndjson", ".csv", ".xlsx", ".xlsm")


def rows_from_file(path: str) -> list:
    return BULK.load_file(path)


def to_raw_records(rows: list, source_url: str, record_type: str, collected_at: str) -> list:
    out = []
    is_file = source_url.startswith(("file", "local", "/")) or os.path.exists(source_url)
    for i, r in enumerate(rows, 1):
        title = str(r.get("commercial_model") or r.get("model") or r.get("name") or r.get("raw_title") or "")[:200]
        rec = {"raw_title": title, "raw_text": "", "raw_fields": r,
               "collected_at": collected_at, "record_type": record_type, "parse_status": "OK", "parse_errors": []}
        if is_file:
            # a local file row: identity = source_file + a stable per-row key (so distinct rows are distinct evidence
            # identities even when visible content is identical). Prefer a natural key, else the 1-based row index.
            rec["source_url"] = ""
            rec["source_file"] = source_url
            rec["row_identity"] = str(r.get("part_id") or r.get("supplier_part_number")
                                      or (f"{r.get('brand')}|{r.get('commercial_model')}" if (r.get("brand") or r.get("commercial_model")) else "")
                                      or f"row{i}")
        else:                                            # a web page/document: identity = its URL
            rec["source_url"] = source_url
            rec["source_file"] = ""
        out.append(rec)
    return out


def import_file(path: str, record_type: str, collected_at: str) -> dict:
    ext = os.path.splitext(path)[1].lower()
    if ext == ".pdf":
        return {"records": [], "skipped": True, "reason": "PDF parsing not available offline (declared, not fabricated)"}
    if ext not in SUPPORTED:
        return {"records": [], "skipped": True, "reason": f"unsupported extension {ext}"}
    rows = rows_from_file(path)
    return {"records": to_raw_records(rows, path, record_type, collected_at), "skipped": False, "reason": ""}


def import_directory(dir_path: str, record_type: str, collected_at: str) -> dict:
    recs, files = [], []
    if os.path.isdir(dir_path):
        for root, _d, fs in os.walk(dir_path):
            for fn in sorted(fs):
                if os.path.splitext(fn)[1].lower() in SUPPORTED:
                    p = os.path.join(root, fn)
                    recs += import_file(p, record_type, collected_at)["records"]; files.append(p)
    return {"records": recs, "files": files}
