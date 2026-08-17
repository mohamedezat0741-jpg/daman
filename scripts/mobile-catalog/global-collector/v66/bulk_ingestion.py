"""V6.6 bulk ingestion — read local structured datasets (JSON / JSONL / CSV / XLSX / directory) into raw rows.

Lets future distributor / supplier feeds be merged WITHOUT writing a new parser. Ingestion is read-only, offline,
and performs no network. Each returned row is a plain dict handed to source_adapter.normalize_record().
"""
from __future__ import annotations

import csv
import json
import os


def _rows_json(path: str) -> list:
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, dict):
        # accept {"records": [...]} or {"models": [...]} wrappers, else a single record
        for k in ("records", "models", "devices", "data", "rows"):
            if isinstance(data.get(k), list):
                return data[k]
        return [data]
    return data if isinstance(data, list) else []


def _rows_jsonl(path: str) -> list:
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _rows_csv(path: str) -> list:
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [dict(r) for r in csv.DictReader(f)]


def _rows_xlsx(path: str) -> list:
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    it = ws.iter_rows(values_only=True)
    header = [str(h).strip() if h is not None else "" for h in next(it, [])]
    rows = []
    for r in it:
        rows.append({header[i]: r[i] for i in range(min(len(header), len(r))) if header[i]})
    wb.close()
    return rows


_LOADERS = {".json": _rows_json, ".jsonl": _rows_jsonl, ".ndjson": _rows_jsonl, ".csv": _rows_csv,
            ".xlsx": _rows_xlsx, ".xlsm": _rows_xlsx}


def load_file(path: str) -> list:
    """Return raw dict rows from one dataset file (by extension). Unknown/missing -> []."""
    if not path or not os.path.isfile(path):
        return []
    ext = os.path.splitext(path)[1].lower()
    loader = _LOADERS.get(ext)
    if not loader:
        return []
    try:
        return loader(path)
    except Exception:
        return []


def load_directory(path: str) -> list:
    """Recursively load every supported dataset file under a directory (deterministic order)."""
    rows = []
    if not path or not os.path.isdir(path):
        return rows
    for root, _dirs, files in os.walk(path):
        for name in sorted(files):
            if os.path.splitext(name)[1].lower() in _LOADERS:
                rows += load_file(os.path.join(root, name))
    return rows


def load_inputs(*, input_json=None, input_jsonl=None, input_csv=None, input_xlsx=None, input_directory=None) -> list:
    """Aggregate rows from any combination of local dataset inputs."""
    rows = []
    for p in (input_json, input_jsonl, input_csv, input_xlsx):
        if p:
            rows += load_file(p)
    if input_directory:
        rows += load_directory(input_directory)
    return rows
