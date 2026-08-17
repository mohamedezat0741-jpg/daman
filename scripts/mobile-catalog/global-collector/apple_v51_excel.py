"""GMC Global Collector V5.1 — supervised-media Excel builder. Renders the supervised aggregate into
DAMAN_Apple_Supervised_Media_V5_1.xlsx. Research candidates only. Excel totals MUST equal JSON (fail closed)."""
from __future__ import annotations

import json
import os

SHEETS = ["Dashboard", "Aggregate_Invariants", "Supervised_Sessions", "Selected_Configurations",
          "Product_Configuration_Evidence", "Part_Number_Index", "Configuration_Conflicts", "Media_Manifests",
          "Primary_Images", "Missing_Primary_Images", "Asset_Provenance", "Identity_Confirmed",
          "Identity_Unconfirmed", "Pending_Models", "Failed_Models", "Governance"]


def _jsonl(p):
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _json(p, d=None):
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    return d if d is not None else {}


def build(out_dir: str) -> str:
    import openpyxl
    report = _json(os.path.join(out_dir, "collection_report.json"))
    inv = _json(os.path.join(out_dir, "aggregate_invariant_report.json"))
    sessions = _jsonl(os.path.join(out_dir, "supervised_sessions.jsonl"))
    configs = _jsonl(os.path.join(out_dir, "selected_configurations.jsonl"))
    evidence = _jsonl(os.path.join(out_dir, "product_configuration_evidence.jsonl"))
    conflicts = _jsonl(os.path.join(out_dir, "configuration_conflicts.jsonl"))
    manifests = _jsonl(os.path.join(out_dir, "media_manifests.jsonl"))
    primary = _jsonl(os.path.join(out_dir, "primary_images.jsonl"))
    missing = _jsonl(os.path.join(out_dir, "missing_primary_images.jsonl"))
    prov = _jsonl(os.path.join(out_dir, "asset_provenance.jsonl"))
    recs = _jsonl(os.path.join(out_dir, "current_device_records.jsonl"))
    unconf = _jsonl(os.path.join(out_dir, "identity_unconfirmed.jsonl"))
    pending = _jsonl(os.path.join(out_dir, "pending_models.jsonl"))
    failed = _jsonl(os.path.join(out_dir, "failed_models.jsonl"))
    pn_index = _json(os.path.join(out_dir, "part_number_index.json"), {})

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Apple Supervised Media V5.1 — user-supervised capture (research candidates only)"])
    for k in ("canonical_devices", "identity_confirmed", "identity_unconfirmed", "current_with_primary_packshot",
              "missing_primary", "cross_model_duplicate_images", "invariants_all_passed"):
        d.append([k, report.get(k, "")])
    d.append(["supervised completed", len(configs)])
    d.append(["part-number conflicts", len(conflicts)])
    d.append(["human approvals", 0]); d.append(["actual imports", 0])

    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i.get("invariant"), i.get("passed"), i.get("detail")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), inv.get("final_status_hint")])

    sv = ws["Supervised_Sessions"]; sv.append(["commercial_model", "status", "capture_method"])
    for s in sessions:
        sv.append([s.get("commercial_model"), s.get("status"), s.get("capture_method")])

    sc = ws["Selected_Configurations"]; sc.append(["commercial_model", "variant", "finish", "storage", "part_number", "product_config_id", "region", "selectedAtIso"])
    for c in configs:
        sc.append([c.get("commercial_model"), c.get("variant"), c.get("finish"), c.get("storage"), c.get("part_number"), c.get("product_config_id"), c.get("region"), c.get("selectedAtIso")])

    pe = ws["Product_Configuration_Evidence"]; pe.append(["commercial_model", "canonical_url", "config_response_url", "config_response_hash", "media_manifest_url", "media_manifest_hash", "capture_method"])
    for c in evidence:
        pe.append([c.get("commercial_model"), c.get("canonical_url"), c.get("config_response_url"), c.get("config_response_hash"), c.get("media_manifest_url"), c.get("media_manifest_hash"), c.get("capture_method")])

    pn = ws["Part_Number_Index"]; pn.append(["part_number", "model", "finish", "storage", "region", "config_id"])
    for part, entries in pn_index.items():
        for e in entries:
            pn.append([part, e.get("model"), e.get("finish"), e.get("storage"), e.get("region"), e.get("config_id")])

    cf = ws["Configuration_Conflicts"]; cf.append(["part_number", "models", "state"])
    for c in conflicts:
        cf.append([c.get("part_number"), "; ".join(c.get("models", [])), c.get("state")])

    mf = ws["Media_Manifests"]; mf.append(["commercial_model", "media_manifest_url", "media_manifest_hash"])
    for m in manifests:
        mf.append([m.get("commercial_model"), m.get("media_manifest_url"), m.get("media_manifest_hash")])

    pi = ws["Primary_Images"]; pi.append(["commercial_model", "match_strength", "image_sha256", "dimensions", "source_url"])
    for p in primary:
        pi.append([p.get("commercial_model"), p.get("match_strength"), p.get("image_sha256"), f"{p.get('width')}x{p.get('height')}", p.get("source_url")])

    mm = ws["Missing_Primary_Images"]; mm.append(["commercial_model", "variant", "identity_status", "reason"])
    for r in missing:
        mm.append([r.get("commercial_model"), r.get("variant"), r.get("identity_status"), r.get("reason")])

    ap = ws["Asset_Provenance"]; ap.append(["commercial_model", "image_sha256", "match_strength", "assetUrl", "duplicateState"])
    for p in prov:
        ap.append([p.get("commercial_model"), p.get("image_sha256"), p.get("match_strength"), p.get("assetUrl"), p.get("duplicateState")])

    icf = ws["Identity_Confirmed"]; icf.append(["commercial_model", "variant", "generation"])
    conf = [r for r in recs if r.get("identity_status") == "APPLE_IDENTITY_CONFIRMED"]
    for r in conf:
        icf.append([r.get("commercial_model"), r.get("variant"), r.get("generation")])

    iu = ws["Identity_Unconfirmed"]; iu.append(["commercial_model", "variant", "reason"])
    for r in unconf:
        iu.append([r.get("commercial_model"), r.get("variant"), r.get("reason")])

    pm = ws["Pending_Models"]; pm.append(["commercial_model"])
    for r in pending:
        pm.append([r.get("commercial_model")])

    fm = ws["Failed_Models"]; fm.append(["commercial_model", "reason"])
    for r in failed:
        fm.append([r.get("commercial_model"), r.get("reason")])

    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("capture method", "USER_SUPERVISED_APPLE_STORE — headed, human-driven; collector only reads official responses"),
                 ("automation prohibited", "human-driven only; no automated cart, checkout, credential entry, or anti-detection tooling"),
                 ("human_identity_approved", "false (all)"), ("production_db_approved", "false (all)"),
                 ("Dev DB writes", "none (models=15, profiles=15 unchanged)"),
                 ("part-number conflicts", "never counted identity-confirmed"),
                 ("shared/Compare assets", "never counted exact"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])

    # Excel == JSON (fail closed)
    cc = ws["Identity_Confirmed"].max_row - 1
    assert ws["Missing_Primary_Images"].max_row - 1 == report.get("missing_primary"), "missing mismatch"
    assert ws["Primary_Images"].max_row - 1 == report.get("current_with_primary_packshot"), "primary mismatch"
    assert cc == report.get("identity_confirmed"), f"confirmed {cc} != {report.get('identity_confirmed')}"

    out_path = os.path.join(out_dir, "DAMAN_Apple_Supervised_Media_V5_1.xlsx")
    wb.save(out_path)
    return out_path


if __name__ == "__main__":
    import sys
    print("wrote", build(sys.argv[1] if len(sys.argv) > 1 else "data/mobile-catalog-research/global-collector-v5-1-apple-supervised"))
