"""GMC Global Collector V5 — Apple Excel builder. Renders the V5 integrity aggregate into
DAMAN_Apple_Current_Catalog_V5.xlsx with 19 named sheets. Research candidates only. Excel totals MUST equal JSON
report totals — build() asserts this before saving (fail closed)."""
from __future__ import annotations

import csv
import json
import os

SHEETS = ["Dashboard", "Aggregate_Invariants", "Source_Status", "Catalog_Discovery", "Canonical_Key_Audit",
          "Current_Canonical_Devices", "Part_Number_Variants", "Product_Configurations", "Identity_Confirmed",
          "Identity_Unconfirmed", "Primary_Images", "Missing_Primary_Images", "Additional_Gallery",
          "Asset_Provenance", "Master_Reconciliation", "Historical_Pending", "Review_Required", "Errors", "Governance"]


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
    src = _json(os.path.join(out_dir, "source_status.json"), [])
    discovery = _jsonl(os.path.join(out_dir, "catalog_discovery.jsonl"))
    keyaudit = _jsonl(os.path.join(out_dir, "canonical_key_audit.jsonl"))
    canon = _jsonl(os.path.join(out_dir, "canonical_devices.jsonl"))
    parts = _jsonl(os.path.join(out_dir, "part_number_variants.jsonl"))
    configs = _jsonl(os.path.join(out_dir, "product_configurations.jsonl"))
    recs = _jsonl(os.path.join(out_dir, "current_device_records.jsonl"))
    primary = _jsonl(os.path.join(out_dir, "primary_images.jsonl"))
    missing = _jsonl(os.path.join(out_dir, "missing_primary_images.jsonl"))
    unconf = _jsonl(os.path.join(out_dir, "identity_unconfirmed.jsonl"))
    additional = _jsonl(os.path.join(out_dir, "additional_gallery_images.jsonl"))
    prov = _jsonl(os.path.join(out_dir, "asset_provenance.jsonl"))
    review = _jsonl(os.path.join(out_dir, "review_required.jsonl"))
    errors = _jsonl(os.path.join(out_dir, "collection_errors.jsonl"))
    hist = _jsonl(os.path.join(out_dir, "apple_historical_pending.jsonl"))

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Apple Current Catalog V5 — discovery-first (research candidates only)"])
    for k in ("canonical_devices", "identity_confirmed", "identity_unconfirmed", "current_with_primary_packshot",
              "missing_primary", "packshot_rate", "part_number_variants", "cross_model_duplicate_images",
              "excluded_rows", "invariants_all_passed"):
        d.append([k, report.get(k, "")])
    d.append(["human approvals", 0]); d.append(["actual imports", 0])

    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i.get("invariant"), i.get("passed"), i.get("detail")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), inv.get("final_status_hint")])

    ss = ws["Source_Status"]; ss.append(["source", "url", "response_ok", "blocked", "discovered", "status"])
    for s in src:
        ss.append([s.get("source"), s.get("url"), s.get("response_ok"), s.get("blocked"), s.get("discovered"), s.get("status")])

    cd = ws["Catalog_Discovery"]; cd.append(["canonical_name", "variant", "generation", "canonical_url", "discovery_method", "discovery_evidence_url"])
    for c in discovery:
        cd.append([c.get("canonical_name"), c.get("variant"), c.get("generation"), c.get("canonical_url"), c.get("discovery_method"), c.get("discovery_evidence_url")])

    ka = ws["Canonical_Key_Audit"]; ka.append(["canonical_key", "canonical_name", "generation", "variant", "region", "key_source", "canonical_url", "row_id"])
    for r in keyaudit:
        ka.append([r.get("canonical_key"), r.get("canonical_name"), r.get("generation"), r.get("variant"), r.get("region"), r.get("key_source"), r.get("canonical_url"), r.get("row_id")])

    cc = ws["Current_Canonical_Devices"]; cc.append(["canonical_name", "variant", "generation", "region", "status", "canonical_url", "part_number"])
    for c in canon:
        cc.append([c.get("canonical_name"), c.get("variant"), c.get("generation"), c.get("region"), c.get("status"), c.get("canonical_url"), c.get("part_number")])

    pv = ws["Part_Number_Variants"]; pv.append(["commercial_model", "part_number", "region", "pdp_url"])
    for p in parts:
        pv.append([p.get("commercial_model"), p.get("part_number"), p.get("region"), p.get("pdp_url")])

    pc = ws["Product_Configurations"]; pc.append(["commercial_model", "variant", "part_number_candidate", "finishes", "storages", "config_status"])
    for c in configs:
        pc.append([c.get("commercial_model"), c.get("variant"), c.get("part_number_candidate"), "; ".join(c.get("finishes", [])), "; ".join(c.get("storages", [])), c.get("config_status")])

    icf = ws["Identity_Confirmed"]; icf.append(["commercial_model", "variant", "generation", "canonical_url"])
    confirmed_rows = [r for r in recs if r.get("identity_status") == "APPLE_IDENTITY_CONFIRMED"]
    for r in confirmed_rows:
        icf.append([r.get("commercial_model"), r.get("variant"), r.get("generation"), r.get("canonical_url")])

    iu = ws["Identity_Unconfirmed"]; iu.append(["commercial_model", "variant", "region", "reason", "recovery_step"])
    for r in unconf:
        iu.append([r.get("commercial_model"), r.get("variant"), r.get("region"), r.get("reason"), r.get("recovery_step")])

    pi = ws["Primary_Images"]; pi.append(["commercial_model", "match_strength", "image_sha256", "dimensions", "source_url"])
    for p in primary:
        pi.append([p.get("commercial_model"), p.get("match_strength"), p.get("image_sha256"), f"{p.get('width')}x{p.get('height')}", p.get("source_url")])

    mm = ws["Missing_Primary_Images"]; mm.append(["commercial_model", "variant", "identity_status", "reason", "canonical_url"])
    for r in missing:
        mm.append([r.get("commercial_model"), r.get("variant"), r.get("identity_status"), r.get("reason"), r.get("canonical_url")])

    ag = ws["Additional_Gallery"]; ag.append(["commercial_model", "source_url", "image_sha256"])
    for a in additional:
        ag.append([a.get("commercial_model"), a.get("source_url"), a.get("image_sha256")])

    ap = ws["Asset_Provenance"]; ap.append(["commercial_model", "image_sha256", "match_strength", "assetUrl", "dimensions", "duplicateState"])
    for p in prov:
        ap.append([p.get("commercial_model"), p.get("image_sha256"), p.get("match_strength"), p.get("assetUrl"), p.get("dimensions"), p.get("duplicateState")])

    mr = ws["Master_Reconciliation"]; mr.append(["catalog_row_id", "seed_model", "match_type", "matched_canonical", "matched_variant", "recommendation"])
    mrp = os.path.join(out_dir, "apple_master_reconciliation.csv")
    if os.path.exists(mrp):
        for row in list(csv.reader(open(mrp, encoding="utf-8")))[1:]:
            mr.append(row)

    hp = ws["Historical_Pending"]; hp.append(["catalog_row_id", "commercial_model", "historical_status"])
    for h in hist:
        hp.append([h.get("catalog_row_id"), h.get("commercial_model"), h.get("historical_status")])

    rr = ws["Review_Required"]; rr.append(["sha", "models", "state"])
    for r in review:
        rr.append([r.get("sha"), "; ".join(r.get("models", [])), r.get("state")])

    er = ws["Errors"]; er.append(["commercial_model", "stage", "error"])
    for e in errors:
        er.append([e.get("commercial_model"), e.get("stage"), e.get("error")])

    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT approvals, NOT imports"),
                 ("discovery authority", "apple.com/iphone/ (Compare aids discovery only, never image evidence)"),
                 ("human_identity_approved", "false (all)"), ("production_db_approved", "false (all)"),
                 ("Dev DB writes", "none (models=15, profiles=15 unchanged)"),
                 ("image acceptance", "exact part# / config / manifest / canonical-model asset only; Compare/family/shared rejected"),
                 ("supervised store", "USER_SUPERVISED_APPLE_STORE: headed, human-driven; no automated bypass of any kind"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])

    # ---- Excel totals MUST equal JSON totals (fail closed) ----------------------------------------------------------
    assert cc.max_row - 1 == report.get("canonical_devices"), f"canon {cc.max_row-1} != {report.get('canonical_devices')}"
    assert mm.max_row - 1 == report.get("missing_primary"), f"missing {mm.max_row-1} != {report.get('missing_primary')}"
    assert iu.max_row - 1 == report.get("identity_unconfirmed"), f"unconf {iu.max_row-1} != {report.get('identity_unconfirmed')}"
    assert pi.max_row - 1 == report.get("current_with_primary_packshot"), f"primary {pi.max_row-1} != {report.get('current_with_primary_packshot')}"
    assert icf.max_row - 1 == report.get("identity_confirmed"), f"confirmed {icf.max_row-1} != {report.get('identity_confirmed')}"

    out_path = os.path.join(out_dir, "DAMAN_Apple_Current_Catalog_V5.xlsx")
    wb.save(out_path)
    return out_path


if __name__ == "__main__":
    import sys
    p = build(sys.argv[1] if len(sys.argv) > 1 else "data/mobile-catalog-research/global-collector-v5-apple")
    print("Excel==JSON totals verified; wrote", p)
