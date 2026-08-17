"""DAMAN — deterministic, idempotent, evidence-gated canonical expansion applier (tracked; reproducible).

Applies Batch 04A (scripts/mobile-catalog/canonical_expansions/batch_04a.json) onto the V6.7 canonical baseline:
  * REQUIRES the supplied evidence files to be present and to AGREE with the tracked spec (else blocks, exit 2).
  * strips any prior 04A application first, so re-running stays at 263 (idempotent — never 269).
  * writes evidence-backed field provenance (Tier-1 official source; human authorization stored separately).
  * preserves missing geometry as missing (never inferred).
  * fail-closed collision gates: duplicate canonical key / catalog_row_id / model code across identities /
    alias collision / alias shadowing a real device. Exits nonzero on any gate failure.
  * never writes to DAMAN POS / Dev DB.

CLI: python apply_expansions.py [--check]   (--check = verify only, do not write). Exit 0 = applied/verified OK.
"""
from __future__ import annotations

import csv
import hashlib
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))  # repo root
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from v66 import model_identity as MI
from v70 import model_alias_resolver as AR

SPEC_PATH = os.path.join(_HERE, "batch_04a.json")
CANON_PATH = os.path.join(_ROOT, "data", "mobile-catalog-research", "global-collector-v6-7", "canonical_devices.jsonl")
EVIDENCE_DIR = os.path.join(_ROOT, "data", "mobile-catalog-compatibility-input", "canonical-expansion-batch-04a")


# ---------------- helpers ----------------
def _key3(b, m, v):
    return (b.strip().lower(), MI.key_slug(b, m), (v or "base").strip().lower())


def _rowid(prefix, b, m):
    return prefix + hashlib.sha1(f"{b}|{m}".encode()).hexdigest()[:14]


def load_spec(path=SPEC_PATH):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


# ---------------- evidence gate ----------------
def evidence_present(spec, evidence_dir=EVIDENCE_DIR):
    files = spec.get("evidence_files", {})
    missing = [n for n in files.values() if not os.path.isfile(os.path.join(evidence_dir, n))]
    return (not missing), missing


def verify_spec_matches_evidence(spec, evidence_dir=EVIDENCE_DIR):
    """Every spec decision + model codes + tier must match the supplied CSV and JSON. Returns list of mismatches."""
    files = spec["evidence_files"]
    with open(os.path.join(evidence_dir, files["csv"]), encoding="utf-8-sig", newline="") as f:
        csv_rows = {(r["brand"], r["commercial_model"]): r for r in csv.DictReader(f)}
    jdoc = json.load(open(os.path.join(evidence_dir, files["json"]), encoding="utf-8"))
    json_rows = {(r["brand"], r["commercial_model"]): r for r in jdoc["records"]}
    mism = []

    def check(brand, model, codes, decision, tier, url):
        c = csv_rows.get((brand, model)); j = json_rows.get((brand, model))
        if not c or not j:
            mism.append(f"evidence-missing:{brand} {model}"); return
        if [x.strip() for x in c["model_codes"].split(";")] != codes or j["model_codes"] != codes:
            mism.append(f"codes-mismatch:{model}")
        if c["canonical_decision"] != decision or j["canonical_decision"] != decision:
            mism.append(f"decision-mismatch:{model}")
        if c["source_tier"] != tier or j["identity_evidence"]["source_tier"] != tier:
            mism.append(f"tier-mismatch:{model}")
        if c["source_url"] != url or j["identity_evidence"]["source_url"] != url:
            mism.append(f"url-mismatch:{model}")

    for e in spec["add_new"]:
        check(e["brand"], e["commercial_model"], e["model_codes"], e["decision"], e["provenance"]["source_tier"], e["provenance"]["source_url"])
    for a in spec["alias_existing"]:
        b = a["canonical_target"].split(" ", 1)[0]
        check(b, a["alias"], a["model_codes"], "ALIAS_EXISTING", a["provenance"]["source_tier"], a["provenance"]["source_url"])
    return mism


# ---------------- build / strip / apply ----------------
def _clean(v):
    return v if v not in ("", None) else None


def build_record(spec, e):
    brand, model = e["brand"], e["commercial_model"]
    variant = MI.extract_variant(model)
    p = e["provenance"]
    geo = {k: _clean(v) for k, v in (e.get("geometry") or {}).items() if _clean(v) is not None}
    prov = {"commercial_model": {"value": model, "source_tier": p["source_tier"], "source_url": p["source_url"],
                                 "source_organization": p["source_organization"], "evidence_record_id": p["evidence_record_id"],
                                 "evidence_batch_id": p["evidence_batch_id"], "reviewed_at": p["reviewed_at"], "confidence": p["confidence"]}}
    return {
        "brand": brand, "commercial_model": model, "family": MI.extract_family(brand, model),
        "generation": MI.extract_generation(model), "variant": variant, "region": "global",
        "canonical_key": ["V6_7", brand.lower(), MI.key_slug(brand, model), variant.lower()],
        "catalog_row_id": _rowid(spec["row_id_prefix"], brand, model), "specifications": geo, "colors": [],
        "storage_options": [], "ram_options": [], "model_codes": list(e["model_codes"]), "manufacturer_part_numbers": [],
        "aliases": [], "optional_part_numbers": [], "primary_image": None,
        "corroboration_level": "MANUFACTURER_VERIFIED", "is_corroborated": True,
        "strongest_tier": p["source_tier"], "trust_state": "MANUFACTURER_VERIFIED",
        "trust_flags": {"identity_conflict": False, "field_conflict": False},
        "identity_sources": [p["evidence_record_id"]],
        "source_tiers": [{"source_id": p["evidence_record_id"], "source_tier": p["source_tier"]}],
        "review_reasons": [], "excluded_fields": [], "field_provenance": prov,
        "source_metadata": {"added_via": spec["expansion_id"], "evidence_record_id": p["evidence_record_id"],
                            "evidence_batch_id": p["evidence_batch_id"], "identity_only": bool(e.get("identity_only")),
                            "approval": spec.get("approval", {})},
        "readiness": "IDENTITY_ONLY_CORROBORATED",
        "readiness_reasons": ["canonical_expansion_evidence_backed" + ("_identity_only" if e.get("identity_only") else "")],
    }


def strip_prior(canon, spec):
    """Remove any prior application of THIS expansion so re-running is idempotent."""
    prefix = spec["row_id_prefix"]
    canon = [c for c in canon if not str(c.get("catalog_row_id", "")).startswith(prefix)]
    alias_names = {a["alias"] for a in spec["alias_existing"]}
    alias_codes = {c for a in spec["alias_existing"] for c in a["model_codes"]}
    for c in canon:
        if c.get("aliases"):
            c["aliases"] = [a for a in c["aliases"] if a not in alias_names]
        if c.get("model_codes"):
            c["model_codes"] = [mc for mc in c["model_codes"] if mc not in alias_codes]
        sm = c.get("source_metadata") or {}
        sm.pop("alias_expansion", None)
    return canon


def apply(canon, spec):
    canon = strip_prior(list(canon), spec)
    by_model = {(c["brand"], c["commercial_model"]): c for c in canon}
    # add new
    for e in spec["add_new"]:
        canon.append(build_record(spec, e))
    # aliases onto existing targets
    for a in spec["alias_existing"]:
        tb, tm = a["canonical_target"].split(" ", 1)
        target = by_model.get((tb, tm))
        if not target:
            raise SystemExit(f"[apply_expansions] GATE FAIL: alias target missing: {a['canonical_target']}")
        target.setdefault("aliases", [])
        if a["alias"] not in target["aliases"]:
            target["aliases"].append(a["alias"])
        target["model_codes"] = sorted(set((target.get("model_codes") or []) + a["model_codes"]))
        sm = target.setdefault("source_metadata", {})
        sm.setdefault("alias_expansion", {})[a["alias"]] = {"model_codes": a["model_codes"], "provenance": a["provenance"]}
    return canon


def run_gates(canon, spec):
    fails = []
    keys = [tuple(c["canonical_key"]) for c in canon]
    if len(keys) != len(set(keys)):
        fails.append("DUPLICATE_CANONICAL_KEY")
    ids = [c["catalog_row_id"] for c in canon]
    if len(ids) != len(set(ids)):
        fails.append("DUPLICATE_CATALOG_ROW_ID")
    # model code assigned to >1 distinct identity
    code_owners = {}
    for c in canon:
        for mc in (c.get("model_codes") or []):
            code_owners.setdefault(str(mc).upper(), set()).add(tuple(c["canonical_key"]))
    if any(len(v) > 1 for v in code_owners.values()):
        fails.append("MODEL_CODE_COLLISION:" + ",".join(k for k, v in code_owners.items() if len(v) > 1))
    # alias collision (alias key equals a distinct real device key) + alias shadowing
    idx = AR.build_index(canon)
    real_keys = {_key3(c["brand"], c["commercial_model"], c.get("variant", "base")): c for c in canon}
    for a in spec["alias_existing"]:
        tb, tm = a["canonical_target"].split(" ", 1)
        ak = _key3(tb, a["alias"], MI.extract_variant(a["alias"]))
        if ak in real_keys and real_keys[ak]["commercial_model"] != tm:
            fails.append(f"ALIAS_COLLISION:{a['alias']}")
        r = AR.resolve(a["alias"], idx, tb)
        if r["matched_canonical_model"] != tm:
            fails.append(f"ALIAS_SHADOW_OR_MISRESOLVE:{a['alias']}->{r['matched_canonical_model']}")
    # count gate
    if len(canon) != spec["resulting_canonical_count"]:
        fails.append(f"COUNT_MISMATCH:{len(canon)}!={spec['resulting_canonical_count']}")
    return fails


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    check_only = "--check" in argv
    spec = load_spec()
    ok, missing = evidence_present(spec)
    if not ok:
        print(f"[apply_expansions] BLOCKED_MISSING_EVIDENCE: {missing}"); return 2
    mism = verify_spec_matches_evidence(spec)
    if mism:
        print(f"[apply_expansions] BLOCKED_EVIDENCE_MISMATCH: {mism}"); return 3
    canon = read_jsonl(CANON_PATH)
    base = len(strip_prior(list(canon), spec))
    applied = apply(canon, spec)
    fails = run_gates(applied, spec)
    if fails:
        print(f"[apply_expansions] GATE_FAILURES: {fails}"); return 4
    if not check_only:
        tmp = CANON_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            for c in applied:
                f.write(json.dumps(c, ensure_ascii=False) + "\n")
        os.replace(tmp, CANON_PATH)
    print(json.dumps({"baseline_after_strip": base, "resulting": len(applied),
                      "added": len(spec["add_new"]), "aliases": len(spec["alias_existing"]),
                      "gates_passed": True, "written": (not check_only)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
