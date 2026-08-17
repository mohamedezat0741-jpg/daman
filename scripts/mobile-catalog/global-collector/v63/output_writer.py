"""V6.3 output writer — atomic unified-catalog snapshots + append-only attempt history."""
from __future__ import annotations

import json
import os


def _atomic(path: str, text: str):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def write_jsonl(out_dir: str, name: str, rows: list):
    _atomic(os.path.join(out_dir, name), "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))


def write_json(out_dir: str, name: str, obj):
    _atomic(os.path.join(out_dir, name), json.dumps(obj, ensure_ascii=False, indent=2))


def append_jsonl(out_dir: str, name: str, rows: list):
    if not rows:
        return
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, name), "a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


def read_jsonl(path: str) -> list:
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]
