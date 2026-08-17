"""GMC Global Collector — resume/report reconciliation (Issue 5).

Every device outcome is appended to collection_attempts.jsonl (append-only history). Reconciliation collapses the
history to ONE current record per catalog_row_id (latest attempt wins) and rewrites the current_* snapshots + Excel
source, so a resumed/retried run reports the WHOLE batch — not just this session — and never duplicates rows.
"""
from __future__ import annotations

import csv
import json
import os

ATTEMPTS = "collection_attempts.jsonl"
CUR_RECORDS = "current_device_records.jsonl"
CUR_IMAGES = "current_image_evidence.csv"
CUR_FIELDS = "current_field_evidence.csv"
REPORT = "reconciliation_report.json"


def append_attempt(out_dir: str, record_json: dict, at_iso: str) -> None:
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, ATTEMPTS), "a", encoding="utf-8") as f:
        f.write(json.dumps({"at": at_iso, "record": record_json}, ensure_ascii=False) + "\n")


def reconcile_all(out_dir: str) -> dict:
    """Collapse attempt history to current-per-device, rewrite snapshots, return the reconciliation report."""
    attempts_path = os.path.join(out_dir, ATTEMPTS)
    current: dict[str, dict] = {}     # catalog_row_id -> latest record
    attempt_counts: dict[str, int] = {}
    if os.path.exists(attempts_path):
        with open(attempts_path, encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                obj = json.loads(line)
                rec = obj.get("record", {})
                rid = rec.get("catalog_row_id")
                if not rid:
                    continue
                current[rid] = rec              # latest attempt wins (file order is chronological)
                attempt_counts[rid] = attempt_counts.get(rid, 0) + 1

    # rewrite current snapshots (deduped by catalog_row_id)
    with open(os.path.join(out_dir, CUR_RECORDS), "w", encoding="utf-8") as f:
        for rec in current.values():
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    with open(os.path.join(out_dir, CUR_IMAGES), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["catalog_row_id", "commercial_model", "image_status", "source_url", "image_sha256", "perceptual_hash", "width", "height", "match_strength", "duplicate_cluster"])
        for rec in current.values():
            for im in rec.get("images", []):
                w.writerow([rec.get("catalog_row_id"), rec.get("commercial_model"), im.get("image_status"), im.get("source_url"), im.get("image_sha256"), im.get("perceptual_hash"), im.get("width"), im.get("height"), im.get("match_strength"), im.get("duplicate_cluster")])
    with open(os.path.join(out_dir, CUR_FIELDS), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["catalog_row_id", "field_key", "normalized_value", "unit", "confidence", "review_status"])
        for rec in current.values():
            for fl in rec.get("fields", []):
                w.writerow([rec.get("catalog_row_id"), fl.get("field_key"), fl.get("normalized_value"), fl.get("unit"), fl.get("confidence"), fl.get("review_status")])

    by_status: dict[str, int] = {}
    for rec in current.values():
        s = rec.get("collection_status", "unknown")
        by_status[s] = by_status.get(s, 0) + 1
    report = {
        "current_devices": len(current),
        "total_attempts": sum(attempt_counts.values()),
        "by_status": by_status,
        "ready_candidates": sum(1 for r in current.values() if r.get("collection_status") == "collected" and r.get("images") and any(i.get("image_status") in ("EXACT_OFFICIAL_PACKSHOT", "OFFICIAL_PRODUCT_GALLERY") for i in r["images"])),
        "human_approvals": 0,
        "actual_imports": 0,
    }
    with open(os.path.join(out_dir, REPORT), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    return report


def current_records(out_dir: str) -> list[dict]:
    path = os.path.join(out_dir, CUR_RECORDS)
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                out.append(json.loads(line))
    return out
