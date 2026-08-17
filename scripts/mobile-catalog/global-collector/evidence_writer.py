"""GMC Global Collector — evidence writer.

Appends per-device records + evidence to the batch output tree (JSONL/CSV). All outputs live under a gitignored
data/ directory; nothing here touches the Dev DB. Every row keeps governance flags false.
"""
from __future__ import annotations

import csv
import json
import os
from collector_core import DeviceRecord


class EvidenceWriter:
    def __init__(self, out_dir: str) -> None:
        self.out_dir = out_dir
        os.makedirs(out_dir, exist_ok=True)
        self.records_path = os.path.join(out_dir, "device_records.jsonl")
        self.specs_path = os.path.join(out_dir, "specifications.csv")
        self.image_ev_path = os.path.join(out_dir, "image_evidence.csv")
        self.field_ev_path = os.path.join(out_dir, "field_evidence.csv")
        self._ensure_headers()

    def _ensure_headers(self) -> None:
        if not os.path.exists(self.specs_path):
            self._write_row(self.specs_path, ["catalog_row_id", "brand", "commercial_model", "field_key", "normalized_value", "unit", "confidence", "review_status"])
        if not os.path.exists(self.image_ev_path):
            self._write_row(self.image_ev_path, ["catalog_row_id", "commercial_model", "image_status", "source_url", "collection_method", "image_sha256", "perceptual_hash", "width", "height", "model_match_evidence", "duplicate_cluster", "local_path", "reject_reason"])
        if not os.path.exists(self.field_ev_path):
            self._write_row(self.field_ev_path, ["catalog_row_id", "field_key", "raw_value", "normalized_value", "unit", "source_url", "evidence_hash", "extraction_method", "confidence", "review_status"])

    @staticmethod
    def _write_row(path: str, row: list) -> None:
        with open(path, "a", newline="", encoding="utf-8") as f:
            csv.writer(f).writerow(row)

    def write(self, rec: DeviceRecord) -> None:
        with open(self.records_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec.to_json(), ensure_ascii=False) + "\n")
        for im in rec.images:
            self._write_row(self.image_ev_path, [rec.catalog_row_id, rec.commercial_model, im.image_status.value if hasattr(im.image_status, "value") else im.image_status, im.source_url, im.collection_method, im.image_sha256, im.perceptual_hash, im.width, im.height, im.model_match_evidence, im.duplicate_cluster, im.local_path, im.reject_reason])
        for fl in rec.fields:
            self._write_row(self.specs_path, [rec.catalog_row_id, rec.brand, rec.commercial_model, fl.field_key, fl.normalized_value, fl.unit, fl.confidence, fl.review_status])
            self._write_row(self.field_ev_path, [rec.catalog_row_id, fl.field_key, fl.raw_value, fl.normalized_value, fl.unit, fl.source_url, fl.evidence_hash, fl.extraction_method, fl.confidence, fl.review_status])
