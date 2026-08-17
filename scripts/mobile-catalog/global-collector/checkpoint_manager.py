"""GMC Global Collector — checkpoint manager.

Persists per-device outcome after EVERY device so a run can --resume (skip done) or --retry-failed. A single device
failure never aborts the batch; it is recorded and the loop continues. Pure filesystem JSON under the batch tree.
"""
from __future__ import annotations

import json
import os
from collector_core import CollectionStatus

_DONE = {CollectionStatus.COLLECTED.value, CollectionStatus.MISSING.value}   # terminal for a normal run
_RETRYABLE = {CollectionStatus.BLOCKED.value, CollectionStatus.REVIEW_REQUIRED.value}


class CheckpointManager:
    def __init__(self, ckpt_dir: str) -> None:
        self.dir = ckpt_dir
        os.makedirs(ckpt_dir, exist_ok=True)
        self.index_path = os.path.join(ckpt_dir, "index.json")
        self.index: dict[str, dict] = {}
        if os.path.exists(self.index_path):
            try:
                with open(self.index_path, encoding="utf-8") as f:
                    self.index = json.load(f)
            except Exception:
                self.index = {}

    def status_of(self, catalog_row_id: str) -> str | None:
        entry = self.index.get(catalog_row_id)
        return entry.get("status") if entry else None

    def should_skip(self, catalog_row_id: str, resume: bool, retry_failed: bool) -> bool:
        st = self.status_of(catalog_row_id)
        if st is None:
            return False
        if retry_failed:
            return st not in _RETRYABLE   # only re-run blocked/review; skip the rest
        if resume:
            return True                    # resume skips anything already attempted
        return False

    def record(self, catalog_row_id: str, status: str, detail: dict | None = None) -> None:
        self.index[catalog_row_id] = {"status": status, **(detail or {})}
        # write per-device checkpoint + refresh the index atomically-ish
        with open(os.path.join(self.dir, f"{catalog_row_id}.json"), "w", encoding="utf-8") as f:
            json.dump(self.index[catalog_row_id], f, ensure_ascii=False, indent=2)
        tmp = self.index_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.index, f, ensure_ascii=False, indent=2)
        os.replace(tmp, self.index_path)

    def summary(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for e in self.index.values():
            out[e.get("status", "unknown")] = out.get(e.get("status", "unknown"), 0) + 1
        return out
