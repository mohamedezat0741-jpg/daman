"""Catalog value estimator: given a source-pack path (file or folder+manifest), project how much real catalog value
it would contribute toward the SCALE-02 real-data gates, plus a priority score for acquisition sequencing.

Projections are PLANNING ESTIMATES ONLY — they are never imported and never counted as real data. Exits nonzero when
the pack is invalid / unsupported / unparseable (nothing to estimate). No Dev DB writes.
"""
from __future__ import annotations

import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from inbox import bulk_parsers as BP, model_expansion as ME, run_acquisition as RA

_SUPPORTED = (".csv", ".tsv", ".xlsx", ".xlsm", ".json", ".jsonl", ".ndjson", ".html", ".htm", ".zip", ".pdf")
_MANIFEST_NAMES = ("source_pack.json", "manifest.json", "source_pack_manifest.json")
_CLAIM_COLS = ("claimed_compatible_models", "claimed_compatible_model", "compatible_models", "fits_models", "models")
_PART_COLS = ("supplier_part_number", "part_id", "sku", "part_number", "item_code")
_CODE_COLS = ("model_codes", "model_code")
_FLEX_COLS = ("connector", "flex", "flex_code", "oem_code", "pin_count", "pinout", "ffc")
_EG_BRANDS = ("samsung", "xiaomi", "redmi", "poco", "oppo", "realme", "vivo", "infinix", "tecno", "honor", "huawei")
_TEMPLATE_HINTS = ("hydrogel", "template", "cutting", "protector", "plotter")


def _find_files(path):
    if os.path.isfile(path):
        return [path]
    out = []
    for r, _d, fs in os.walk(path):
        for fn in sorted(fs):
            if fn.lower() in _MANIFEST_NAMES:
                continue
            if os.path.splitext(fn)[1].lower() in _SUPPORTED:
                out.append(os.path.join(r, fn))
    return out


def _find_manifest(path):
    base = path if os.path.isdir(path) else os.path.dirname(path)
    for cand in _MANIFEST_NAMES:
        for actual in os.listdir(base) if os.path.isdir(base) else []:
            if actual.lower() == cand:
                try:
                    return json.load(open(os.path.join(base, actual), encoding="utf-8"))
                except Exception:
                    return {}
    return None


def estimate(path):
    files = _find_files(path)
    manifest = _find_manifest(path) or {}
    cat_hint = " ".join(str(x).lower() for x in (manifest.get("catalog_categories", []) or []) + [manifest.get("source_category", "")])
    is_template = any(h in (cat_hint + " " + path.lower()) for h in _TEMPLATE_HINTS)

    rows_total = pdf_files = review_rows = parts = codes_present = flex_present = 0
    model_claims = 0
    part_ids, canonical, brands = set(), set(), set()
    parseable = False
    for f in files:
        ext = os.path.splitext(f)[1].lower()
        if ext == ".pdf":
            pdf_files += 1
            continue
        try:
            out = BP.parse_file(f)
        except Exception:
            continue
        if out.get("skipped"):
            pdf_files += 1
            continue
        rows = out.get("rows", [])
        if rows:
            parseable = True
        rows_total += len(rows)
        for row in rows:
            low = {str(k).lower(): v for k, v in row.items()}
            pid = next((low[c] for c in _PART_COLS if low.get(c)), None)
            if pid:
                part_ids.add(str(pid)); parts += 1
            if any(low.get(c) for c in _CODE_COLS):
                codes_present += 1
            if any(c in low for c in _FLEX_COLS):
                flex_present += 1
            if low.get("brand"):
                brands.add(str(low["brand"]).lower())
            claim = next((low[c] for c in _CLAIM_COLS if low.get(c)), None)
            has_identity = bool(claim or low.get("commercial_model") or low.get("brand"))
            if not has_identity:
                review_rows += 1
            if claim:
                exp = ME.expand_claim(str(claim)).get("expanded_models", []) or [str(claim)]
                model_claims += len(exp)
                for m in exp:
                    canonical.add(m.strip().lower())

    if not parseable and pdf_files == 0:
        return {"path": path, "valid": False, "reason": "no_parseable_or_supported_files", "priority_score": 0}, 12

    # ----- estimates (planning only) -----
    est_parts = len(part_ids) or parts or rows_total
    est_claims = model_claims or rows_total
    resolved_frac = (codes_present / rows_total) if rows_total else 0.0
    est_resolved = int(round(est_claims * max(resolved_frac, 0.25)))   # >=25% baseline resolvability
    est_canonical = len(canonical) or est_resolved
    est_edges = est_resolved                                          # one part<->resolved-model edge each
    review_burden = review_rows + pdf_files * 50                     # PDF pages cost heavy manual review

    contribution = {
        "supplier_fitment_claims": est_claims, "compatibility_edges": est_edges,
        "resolved_model_claims": est_resolved, "device_identity_candidates": est_canonical,
        "parts": est_parts, "normalized_records": rows_total, "evidence_identities": rows_total,
    }

    # ----- priority score (0..100) -----
    score = 0.0
    fmts = {os.path.splitext(f)[1].lower() for f in files}
    if fmts & {".xlsx", ".xlsm", ".csv", ".tsv", ".json", ".jsonl", ".ndjson", ".zip"}:
        score += 15
    if is_template or (rows_total and est_claims / max(rows_total, 1) >= 3):
        score += 20                                                  # many-to-many mapping density
    score += min(15, est_canonical / 200.0 * 15)                     # high model count
    score += min(15, resolved_frac * 15)                             # model-code availability
    if parts:
        score += 10                                                  # supplier SKU availability
    if flex_present:
        score += 10                                                  # flex/OEM/connector codes
    if (brands & set(_EG_BRANDS)) or str(manifest.get("country", "")).upper() in ("EG", "EGYPT"):
        score += 5                                                   # Egyptian market relevance
    if any(str(m).endswith(("24", "25", "26")) or "5g" in m for m in canonical):
        score += 10                                                  # recent device coverage
    score = round(min(100.0, score), 1)

    return {
        "path": path, "valid": True, "files": len(files), "pdf_files": pdf_files,
        "estimated_rows": rows_total, "estimated_unique_parts": est_parts, "estimated_model_claims": est_claims,
        "estimated_resolved_claims": est_resolved, "estimated_canonical_candidates": est_canonical,
        "estimated_edges": est_edges, "expected_review_burden": review_burden,
        "expected_gate_contribution": contribution, "priority_score": score,
        "note": "PLANNING ESTIMATE ONLY — not imported, not counted as real data",
    }, 0


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    if not argv:
        print(json.dumps({"error": "usage: estimate_catalog_value.py <pack-path>"})); return 2
    r, code = estimate(argv[0])
    print(json.dumps(r, ensure_ascii=False, indent=2))
    return code


if __name__ == "__main__":
    raise SystemExit(main())
