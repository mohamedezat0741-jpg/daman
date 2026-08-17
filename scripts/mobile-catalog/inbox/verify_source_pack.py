"""Pre-import intake verification for a real source pack (a file or a folder + manifest).

Reports what will happen BEFORE the acquisition factory runs: files discovered, formats, manifest presence,
organization, declared tier, estimated rows, duplicate files, encoding, worksheets, required-columns found/missing,
projected record types / claims / parts / edges, and blockers. Exits NONZERO when a blocker is present:
unknown organization, manifest-vs-content conflict, password/encrypted file, synthetic/generated data, unjustified
tier elevation, or absent required identity fields. No Dev DB writes.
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
from inbox import inbox as IB, bulk_parsers as BP, model_expansion as ME

_SUPPORTED = (".csv", ".tsv", ".xlsx", ".xlsm", ".json", ".jsonl", ".ndjson", ".html", ".htm", ".zip", ".pdf")
_IDENTITY_COLS = ("claimed_compatible_models", "claimed_compatible_model", "model_codes", "commercial_model", "brand")
_SYNTH_MARKERS = ("synthmodel", "synthetic", "syn:", "lorem ipsum")
_MANIFEST_NAMES = ("source_pack.json", "manifest.json", "source_pack_manifest.json")


def _find_files(path):
    if os.path.isfile(path):
        return [path]
    out = []
    for r, _d, fs in os.walk(path):
        for fn in sorted(fs):
            if fn.lower() in _MANIFEST_NAMES:
                continue                                  # the source manifest is metadata, not a data file
            if os.path.splitext(fn)[1].lower() in _SUPPORTED:
                out.append(os.path.join(r, fn))
    return out


def _find_manifest(path):
    base = path if os.path.isdir(path) else os.path.dirname(path)
    for cand in ("source_pack.json", "manifest.json", "SOURCE_PACK_MANIFEST.json"):
        p = os.path.join(base, cand)
        if os.path.exists(p):
            try:
                return json.load(open(p, encoding="utf-8"))
            except Exception:
                return {}
    return None


def _detect_encoding(path):
    try:
        with open(path, "rb") as f:
            raw = f.read(4096)
        if raw.startswith(b"\xef\xbb\xbf"):
            return "utf-8-sig"
        for enc in ("utf-8", "cp1256", "cp1252"):
            try:
                raw.decode(enc, "strict"); return enc
            except Exception:
                continue
    except Exception:
        pass
    return "unknown"


def verify(path):
    files = _find_files(path)
    manifest = _find_manifest(path)
    report = {"path": path, "files_discovered": len(files), "supported_formats": sorted({os.path.splitext(f)[1].lower() for f in files}),
              "source_manifest": "present" if manifest is not None else "MISSING", "blockers": []}
    B = report["blockers"]

    # duplicate files by sha256
    hashes = {}
    for f in files:
        try:
            hashes.setdefault(IB.sha256_file(f), []).append(os.path.basename(f))
        except Exception:
            pass
    report["duplicate_files"] = [v for v in hashes.values() if len(v) > 1]

    # organization + tier
    org = (manifest or {}).get("organization", "")
    tier = (manifest or {}).get("source_tier", "UNKNOWN")
    report["organization"] = org or "UNKNOWN"
    report["declared_source_tier"] = tier
    if manifest is None or not org:
        B.append("unknown_source_organization")
    report["source_pack_validation"] = IB.validate_source_pack(manifest or {}) if manifest else ["no_manifest"]
    if manifest:
        for prob in IB.validate_source_pack(manifest):
            if prob in ("marketplace_cannot_be_tier1_or_tier2", "official_manufacturer_flag_requires_tier1"):
                B.append("tier_unjustifiably_elevated:" + prob)
        # justification gates: a claimed high tier must carry the evidence that justifies it, else it is elevated
        rtypes = [str(x).lower() for x in (manifest.get("record_types") or [])]
        supplier_claim_pack = any("supplier" in x or "fitment" in x for x in rtypes)
        if tier == "TIER_1_MANUFACTURER_SERVICE_EVIDENCE" and not manifest.get("official_manufacturer"):
            B.append("tier_unjustifiably_elevated:tier1_requires_official_manufacturer")
        if tier == "TIER_2_TRUSTED_REPAIR_REFERENCE" and not (manifest.get("independent_reference") or manifest.get("reference_domains")):
            B.append("tier_unjustifiably_elevated:tier2_requires_independent_reference")
        if supplier_claim_pack and tier in ("TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "TIER_2_TRUSTED_REPAIR_REFERENCE"):
            B.append("tier_unjustifiably_elevated:supplier_claim_cannot_be_tier1_or_tier2")

    # per-file inspection
    est_rows, worksheets, cols_seen, encodings, synthetic, encrypted = 0, [], set(), set(), False, False
    projected_claims, brands_seen = 0, set()
    for f in files:
        ext = os.path.splitext(f)[1].lower()
        encodings.add(_detect_encoding(f))
        if ext == ".pdf":
            report.setdefault("pdf_files_to_review", 0)
            report["pdf_files_to_review"] += 1
            continue
        try:
            out = BP.parse_file(f)
        except Exception as e:  # noqa: BLE001
            if "password" in str(e).lower() or "encrypt" in str(e).lower():
                encrypted = True
            continue
        rows = out.get("rows", [])
        est_rows += len(rows)
        for row in rows[:2000]:
            cols_seen.update(k for k in row.keys() if not str(k).startswith("_"))
            if row.get("_sheet"):
                worksheets.append(row["_sheet"])
            blob = " ".join(str(v).lower() for v in row.values())
            if any(m in blob for m in _SYNTH_MARKERS):
                synthetic = True
            if row.get("brand"):
                brands_seen.add(str(row["brand"]))
            claim = row.get("claimed_compatible_models") or row.get("claimed_compatible_model")
            if claim:
                projected_claims += len(ME.expand_claim(str(claim)).get("expanded_models", [])) or 1

    report["estimated_rows"] = est_rows
    report["encodings"] = sorted(encodings)
    report["worksheets"] = sorted(set(worksheets))
    required_found = sorted(c for c in _IDENTITY_COLS if c in cols_seen)
    required_missing = [c for c in ("claimed_compatible_models", "model_codes", "brand") if c not in cols_seen and "commercial_model" not in cols_seen]
    report["required_columns_found"] = required_found
    report["required_columns_missing"] = required_missing
    report["projected_record_types"] = (manifest or {}).get("record_types", [])
    report["projected_claims"] = projected_claims
    report["projected_parts"] = est_rows                       # coarse: <= one part per row
    report["projected_edges"] = projected_claims               # <= one edge per resolved claimed model
    report["brands_detected"] = sorted(brands_seen)[:30]

    if encrypted:
        B.append("password_protected_or_encrypted_file")
    if synthetic:
        B.append("synthetic_or_generated_data_detected")
    if not required_found:
        B.append("required_identity_fields_absent")
    # manifest-vs-content conflict: declared brands disjoint from detected brands
    mbrands = {b.lower() for b in (manifest or {}).get("brands", [])}
    if mbrands and brands_seen and not (mbrands & {b.lower() for b in brands_seen}):
        B.append("manifest_conflicts_with_file_contents:brands")

    report["ready_for_import"] = not B
    return report


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    if not argv:
        print(json.dumps({"error": "usage: verify_source_pack.py <path>"})); return 2
    r = verify(argv[0])
    print(json.dumps(r, ensure_ascii=False, indent=2))
    return 0 if r["ready_for_import"] else 10


if __name__ == "__main__":
    raise SystemExit(main())
