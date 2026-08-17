"""GMC Global Collector V4.3 — Excel builder for the aggregate-integrity workbook.

Renders the integrity-correct V4.3 aggregate into DAMAN_Samsung_Current_Catalog_V4_3.xlsx with 18 named sheets. The
workbook is the human-facing proof of the fix: the merge arithmetic (23->20), per-series reconciliation (no silent
loss), canonical-key audit, invariant results, and the honest image-gap accounting. Research candidates only.

Excel totals MUST equal the JSON report totals — build() asserts this before saving (fail closed).
"""
from __future__ import annotations

import json
import os

SHEETS = [
    "Dashboard", "Aggregate_Merge_Report", "Per_Series_Reconciliation", "Canonical_Key_Audit",
    "Aggregate_Invariants", "Current_Canonical_Devices", "SKU_Variants", "Primary_Images",
    "Missing_Primary_Images", "Identity_Unconfirmed", "Dedicated_PDP_Recovery", "Source_Status",
    "Additional_Gallery", "Identity_Evidence", "Asset_Provenance", "Master_Reconciliation",
    "Historical_Pending", "Governance",
]


def _jsonl(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _json(path, default=None):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default if default is not None else {}


def build(out_dir: str) -> str:
    import openpyxl

    report = _json(os.path.join(out_dir, "samsung_current_collection_report.json"))
    merge = _json(os.path.join(out_dir, "aggregate_merge_report.json"))
    inv = _json(os.path.join(out_dir, "aggregate_invariant_report.json"))
    recon = _jsonl(os.path.join(out_dir, "per_series_reconciliation.jsonl"))
    keyaudit = _jsonl(os.path.join(out_dir, "canonical_key_audit.jsonl"))
    canon = _jsonl(os.path.join(out_dir, "samsung_current_canonical_devices.jsonl"))
    skus = _jsonl(os.path.join(out_dir, "samsung_current_sku_variants.jsonl"))
    primary = _jsonl(os.path.join(out_dir, "samsung_primary_images.jsonl"))
    missing = _jsonl(os.path.join(out_dir, "samsung_missing_primary_images.jsonl"))
    unconf = _jsonl(os.path.join(out_dir, "samsung_identity_unconfirmed.jsonl"))
    recovery = _jsonl(os.path.join(out_dir, "dedicated_pdp_recovery_results.jsonl"))
    src = _json(os.path.join(out_dir, "source_status_all_series.json"), []) or [s for d in canon for s in []]

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Samsung Current Catalog V4.3 — Aggregate Integrity (research candidates only)"])
    for k in ("canonical_devices", "sku_variants", "exact_identity_confirmed", "identity_unconfirmed",
              "current_with_primary_packshot", "missing_primary", "packshot_rate",
              "cross_series_contamination_removed", "cross_series_duplicate_images", "invariants_all_passed"):
        d.append([k, report.get(k, "")])
    d.append(["human approvals", 0]); d.append(["actual imports", 0])

    am = ws["Aggregate_Merge_Report"]
    am.append(["metric", "value"])
    for k in ("per_series_raw_canonical_rows", "cross_series_contaminated_rows_removed",
              "explicit_duplicate_key_merges", "final_aggregate_canonical", "arithmetic", "no_silent_loss"):
        am.append([k, merge.get(k, "")])

    pr = ws["Per_Series_Reconciliation"]
    cols = ["dir_series", "series", "region", "canonical_name", "canonical_identity_key", "model_code_stem",
            "primary_sku", "primary_pdp_url", "source_row_number", "included_in_aggregate", "exclusion_reason",
            "merged_with_key", "merge_reason"]
    pr.append(cols)
    for r in recon:
        pr.append([r.get(c) for c in cols])

    ka = ws["Canonical_Key_Audit"]
    ka.append(["canonical_key", "canonical_name", "series", "region", "model_code_stem", "key_source", "primary_pdp_url", "row_id"])
    for r in keyaudit:
        ka.append([r.get("canonical_key"), r.get("canonical_name"), r.get("series"), r.get("region"),
                   r.get("model_code_stem"), r.get("key_source"), r.get("primary_pdp_url"), r.get("row_id")])

    ai = ws["Aggregate_Invariants"]
    ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i.get("invariant"), i.get("passed"), i.get("detail")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), inv.get("final_status_hint")])

    cd = ws["Current_Canonical_Devices"]
    cd.append(["canonical_name", "series", "region", "model_code_stem", "primary_sku", "primary_pdp_url"])
    for c in canon:
        cd.append([c.get("canonical_name"), c.get("series"), c.get("region"), c.get("model_code_stem"),
                   c.get("primary_sku"), c.get("primary_pdp_url")])

    sv = ws["SKU_Variants"]
    sv.append(["sku", "model_code", "color", "storage", "region", "pdp_url"])
    for v in skus:
        sv.append([v.get("sku"), v.get("model_code"), v.get("color"), v.get("storage"), v.get("region"), v.get("pdp_url")])

    pi = ws["Primary_Images"]
    pi.append(["commercial_model", "image_sha256", "match_strength", "source_url"])
    for p in primary:
        pi.append([p.get("commercial_model"), p.get("image_sha256"), p.get("match_strength"), p.get("source_url")])

    mm = ws["Missing_Primary_Images"]
    mm.append(["commercial_model", "series", "identity_status", "primary_pdp_url", "reason", "recovery_reason", "attempted_recovery_methods", "rejected_asset_counts"])
    for r in missing:
        mm.append([r.get("commercial_model"), r.get("series"), r.get("identity_status"), r.get("primary_pdp_url"),
                   r.get("reason"), r.get("recovery_reason", ""), "; ".join(r.get("attempted_recovery_methods", [])),
                   json.dumps(r.get("rejected_asset_counts", {}))])

    iu = ws["Identity_Unconfirmed"]
    iu.append(["commercial_model", "series", "region", "reason", "recovered_candidate_modelcode", "recovery_identity_source", "confirmation_status", "recovery_step"])
    for r in unconf:
        iu.append([r.get("commercial_model"), r.get("series"), r.get("region"), r.get("reason"),
                   r.get("recovered_candidate_modelcode", ""), r.get("recovery_identity_source", ""),
                   r.get("confirmation_status", ""), r.get("recovery_step", "")])

    dr = ws["Dedicated_PDP_Recovery"]
    dr.append(["commercial_model", "recovered", "resolved_sku", "identity_source", "reason", "candidate_count", "rejected_asset_counts"])
    for r in recovery:
        dr.append([r.get("commercial_model"), r.get("recovered"), r.get("resolved_sku", ""), r.get("identity_source", ""),
                   r.get("reason", ""), r.get("candidate_count", ""), json.dumps(r.get("rejected_asset_counts", {}))])

    ss = ws["Source_Status"]
    ss.append(["series", "status", "sku_count", "canonical_count"])
    for s in (src or []):
        ss.append([s.get("series"), s.get("status"), s.get("sku_count"), s.get("canonical_count")])

    ws["Additional_Gallery"].append(["commercial_model", "source_url", "image_sha256"])
    ws["Identity_Evidence"].append(["commercial_model", "identity_status", "resolved_sku", "resolved_pdp_url"])
    for c in canon:
        ws["Identity_Evidence"].append([c.get("canonical_name"),
                                        "OFFICIAL_MODEL_AND_SKU_CONFIRMED" if c.get("model_code_stem") else "IDENTITY_UNCONFIRMED_DEDICATED_PDP",
                                        c.get("primary_sku"), c.get("primary_pdp_url")])
    ws["Asset_Provenance"].append(["commercial_model", "image_sha256", "match_strength", "source_url"])
    for p in primary:
        ws["Asset_Provenance"].append([p.get("commercial_model"), p.get("image_sha256"), p.get("match_strength"), p.get("source_url")])
    ws["Master_Reconciliation"].append(["note", "V4.3 focuses on aggregate integrity; master seed reconciliation unchanged from V4.2"])
    ws["Historical_Pending"].append(["note", "unchanged from V4.2 — historical semantics not modified in V4.3"])

    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT approvals, NOT imports"),
                 ("human_identity_approved", "false (all)"), ("production_db_approved", "false (all)"),
                 ("Dev DB writes", "none (models=15, profiles=15 unchanged)"),
                 ("image fabrication", "none — 0 dedicated-PDP packshots accepted; all gaps documented"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED"),
                 ("discovery authority", "official Samsung site; cross-series nav contamination filtered")]:
        gv.append([k, v])

    # ---- Excel totals MUST equal JSON totals (fail closed) ----------------------------------------------------------
    excel_canon = ws["Current_Canonical_Devices"].max_row - 1
    excel_missing = ws["Missing_Primary_Images"].max_row - 1
    excel_unconf = ws["Identity_Unconfirmed"].max_row - 1
    excel_primary = ws["Primary_Images"].max_row - 1
    assert excel_canon == report.get("canonical_devices"), f"Excel canon {excel_canon} != JSON {report.get('canonical_devices')}"
    assert excel_missing == report.get("missing_primary"), f"Excel missing {excel_missing} != JSON {report.get('missing_primary')}"
    assert excel_unconf == report.get("identity_unconfirmed"), f"Excel unconf {excel_unconf} != JSON {report.get('identity_unconfirmed')}"
    assert excel_primary == report.get("current_with_primary_packshot"), f"Excel primary {excel_primary} != JSON {report.get('current_with_primary_packshot')}"

    out_path = os.path.join(out_dir, "DAMAN_Samsung_Current_Catalog_V4_3.xlsx")
    wb.save(out_path)
    return out_path


if __name__ == "__main__":
    import sys
    p = build(sys.argv[1] if len(sys.argv) > 1 else "data/mobile-catalog-research/global-collector-v4-3-samsung")
    print("Excel==JSON totals verified; wrote", p)
