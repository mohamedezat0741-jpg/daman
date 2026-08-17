"""Production bulk parsers for real local files: CSV/TSV/XLSX/JSON/JSONL/saved-HTML/ZIP. Encoding-robust
(UTF-8 / UTF-8-BOM / Windows-1256 Arabic / Windows-1252 where safely detectable). Multi-sheet XLSX, merged/repeated
headers, blank/footer rows, delimiter sniffing, streaming, row-level error quarantine. PDF -> REVIEW (no fabrication).
"""
from __future__ import annotations

import csv
import io
import json
import os
import re
import zipfile

from adapters import mobizil_adapter as MZ


def detect_text(raw: bytes) -> str:
    if raw.startswith(b"\xef\xbb\xbf"):
        return raw.decode("utf-8-sig", "strict")
    for enc in ("utf-8", "cp1256", "cp1252"):
        try:
            return raw.decode(enc, "strict")
        except Exception:
            continue
    return raw.decode("utf-8", "replace")


def _read_text(path):
    with open(path, "rb") as f:
        return detect_text(f.read())


def parse_csv(path, delimiter=None):
    """Yield (row_dict, error). Sniffs delimiter; skips blank/footer rows; quarantines malformed rows."""
    text = _read_text(path)
    if delimiter is None:
        lines = [l for l in text.splitlines() if l.strip()][:20]
        sample = "\n".join(lines)
        try:
            delimiter = csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
        except Exception:
            header = lines[0] if lines else ""           # fallback: pick the delimiter that actually appears most
            counts = {d: header.count(d) for d in (",", ";", "\t", "|")}
            delimiter = max(counts, key=counts.get) if max(counts.values()) > 0 else ("\t" if path.lower().endswith(".tsv") else ",")
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    header = None
    for i, row in enumerate(reader):
        if not any((c or "").strip() for c in row):
            continue                                      # blank/footer row
        if header is None:
            header = [str(c).strip() for c in row]
            continue
        if row == header:
            continue                                      # repeated header row
        try:
            if len(row) > len(header):
                row = row[:len(header)]
            d = {header[j]: (row[j] if j < len(row) else "") for j in range(len(header)) if header[j]}
            yield d, None
        except Exception as e:                            # noqa: BLE001
            yield None, {"row_index": i, "error": str(e)[:120]}


def parse_xlsx(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    for ws in wb.worksheets:
        rows = ws.iter_rows(values_only=True)
        header = None
        for r in rows:
            vals = ["" if v is None else str(v).strip() for v in r]
            if not any(vals):
                continue
            if header is None:
                header = vals
                continue
            if vals == header:
                continue
            d = {header[j]: (vals[j] if j < len(vals) else "") for j in range(len(header)) if header[j]}
            yield {**d, "_sheet": ws.title}, None
    wb.close()


def parse_json(path):
    data = json.loads(_read_text(path))
    if isinstance(data, dict):
        for k in ("records", "rows", "models", "devices", "data", "products"):
            if isinstance(data.get(k), list):
                data = data[k]; break
        else:
            data = [data]
    for r in (data if isinstance(data, list) else []):
        yield (r if isinstance(r, dict) else {"value": r}), None


def parse_jsonl(path):
    for i, line in enumerate(_read_text(path).splitlines()):
        line = line.strip()
        if not line:
            continue
        try:
            yield json.loads(line), None
        except Exception as e:                            # noqa: BLE001
            yield None, {"row_index": i, "error": str(e)[:120]}


def parse_html(path, source_url=""):
    """Saved HTML: extract visible spec fields via the Mobizil Tier-2 adapter (works for mobizil pages); returns one
    device-spec 'row' with raw + normalized fields. Non-mobizil HTML with no parsable specs -> review."""
    html = _read_text(path)
    specs = MZ.parse_specs(html)
    title = MZ.page_title(html)
    if not specs:
        return None, {"error": "no_parsable_spec_fields", "title": title[:120]}
    row = {"raw_title": title, "source_url": source_url, **{k: v["value"] for k, v in specs.items()}}
    return row, None


def parse_zip(path, workdir):
    """Extract a ZIP source pack and return the list of extracted supported files."""
    os.makedirs(workdir, exist_ok=True)
    out = []
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if name.endswith("/") or os.path.splitext(name)[1].lower() not in (".csv", ".tsv", ".xlsx", ".json", ".jsonl", ".html", ".htm"):
                continue
            dest = os.path.join(workdir, os.path.basename(name))
            with z.open(name) as src, open(dest, "wb") as f:
                f.write(src.read())
            out.append(dest)
    return out


def parse_file(path, source_url="", workdir=None):
    """Dispatch by extension. Returns {rows, errors, skipped, reason}. PDF -> skipped/REVIEW (never fabricated)."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".pdf":
        return {"rows": [], "errors": [], "skipped": True, "reason": "PDF text/table extraction not reliable offline -> REVIEW_REQUIRED"}
    rows, errors = [], []
    try:
        if ext in (".csv", ".tsv"):
            it = parse_csv(path)
        elif ext in (".xlsx", ".xlsm"):
            it = parse_xlsx(path)
        elif ext == ".json":
            it = parse_json(path)
        elif ext in (".jsonl", ".ndjson"):
            it = parse_jsonl(path)
        elif ext in (".html", ".htm"):
            r, e = parse_html(path, source_url)
            return {"rows": ([r] if r else []), "errors": ([e] if e else []), "skipped": False, "reason": ""}
        elif ext == ".zip":
            files = parse_zip(path, workdir or (path + "_extracted"))
            for fp in files:
                sub = parse_file(fp)
                rows += sub["rows"]; errors += sub["errors"]
            return {"rows": rows, "errors": errors, "skipped": False, "reason": "", "zip_files": len(files)}
        else:
            return {"rows": [], "errors": [], "skipped": True, "reason": f"unsupported extension {ext}"}
        for r, e in it:
            (rows.append(r) if r is not None else errors.append(e))
    except Exception as e:                                # noqa: BLE001 — whole-file failure
        return {"rows": [], "errors": [{"error": str(e)[:200]}], "skipped": False, "reason": "parser_exception"}
    return {"rows": rows, "errors": errors, "skipped": False, "reason": ""}
