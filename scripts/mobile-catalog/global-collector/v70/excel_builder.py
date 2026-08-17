"""V7.0 Excel — the compatibility intelligence workbook (27 sheets) + blank/seed input templates. Frozen headers,
auto-filters, tuned widths. Excel totals MUST equal JSON totals (fail closed). Templates carry EXAMPLE_ONLY rows and
no fabricated live supplier data.
"""
from __future__ import annotations

import json
import os

SHEETS = ["Executive_Dashboard", "Device_Master", "Device_Geometry", "Device_Aliases", "Part_Master",
          "Accessory_Master", "Supplier_Claims", "Compatibility_Graph", "Case_Compatibility",
          "Protector_Compatibility", "Display_Compatibility", "Verified_Exact", "Verified_Compatible",
          "Likely_Compatible", "Partial_Modification", "Not_Compatible", "Unknown_Missing_Data",
          "Compatibility_Conflicts", "Workshop_Verifications", "Workshop_Pending", "Missing_Geometry",
          "Missing_Display_Data", "Field_Provenance", "Evidence", "Import_Preview", "Aggregate_Invariants",
          "Governance"]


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


def _sheet(ws, header, rows, widths=None):
    from openpyxl.utils import get_column_letter
    ws.append(header)
    for r in rows:
        ws.append([_flat(c) for c in r])
    ws.freeze_panes = "A2"
    if header:
        ws.auto_filter.ref = f"A1:{get_column_letter(len(header))}{max(1, ws.max_row)}"
        for i in range(1, len(header) + 1):
            ws.column_dimensions[get_column_letter(i)].width = (widths or {}).get(i, 20)


def _flat(v):
    if isinstance(v, (list, tuple, dict)):
        return json.dumps(v, ensure_ascii=False)[:200]
    return v


def build(out_dir: str) -> str:
    import openpyxl

    report = _json(os.path.join(out_dir, "collection_report.json"))
    inv = _json(os.path.join(out_dir, "aggregate_invariant_report.json"))
    preview = _json(os.path.join(out_dir, "import_preview.json"))
    G = lambda n: _jsonl(os.path.join(out_dir, n))  # noqa: E731

    devices = G("canonical_devices.jsonl")
    geometry = G("device_geometry.jsonl")
    aliases = G("device_aliases.jsonl")
    part_master = G("part_master.jsonl")
    accessory = G("accessory_master.jsonl")
    claims = G("supplier_fitment_claims.jsonl")
    edges = G("compatibility_edges.jsonl")
    case_c = G("case_compatibility.jsonl")
    prot_c = G("protector_compatibility.jsonl")
    disp_c = G("display_module_compatibility.jsonl")
    workshops = G("workshop_verifications.jsonl")
    provenance = G("field_provenance.jsonl")
    evidence = G("compatibility_evidence.jsonl")
    conflicts = G("compatibility_conflicts.jsonl")
    missing_geo = G("missing_geometry.jsonl")
    missing_disp = G("missing_display_technical_data.jsonl")

    def rq(name):
        return G(name)

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Executive_Dashboard"].title = "Executive_Dashboard"

    d = ws["Executive_Dashboard"]
    d.append(["DAMAN Device Physical Compatibility Intelligence V7.0 (research / review / import-preview only)"])
    for k in ("canonical_devices", "brands", "geometry_covered_devices", "parts", "accessories", "supplier_claims",
              "compatibility_edges", "verified_exact", "verified_compatible", "likely_compatible",
              "partial_or_modification", "not_compatible", "unknown_missing_data", "conflicts",
              "workshop_verifications", "workshop_pending", "missing_geometry_devices",
              "missing_display_data_devices", "source_success", "source_failure", "human_approvals",
              "actual_imports", "invariants_all_passed"):
        d.append([k, report.get(k, "")])
    d.freeze_panes = "A2"

    _sheet(ws["Device_Master"], ["brand", "commercial_model", "family", "generation", "variant", "region", "trust_state", "readiness"],
           [[x.get("brand"), x.get("commercial_model"), x.get("family"), x.get("generation"), x.get("variant"), x.get("region"), x.get("trust_state"), x.get("readiness")] for x in devices], {2: 34})
    _sheet(ws["Device_Geometry"], ["brand", "commercial_model", "body_height_mm", "body_width_mm", "body_thickness_mm", "front_glass_height_mm", "front_glass_width_mm", "connector_type", "flex_code", "pinout_id"],
           [[g.get("brand"), g.get("commercial_model")] + [g.get("values", {}).get(f) for f in ("body_height_mm", "body_width_mm", "body_thickness_mm", "front_glass_height_mm", "front_glass_width_mm", "connector_type", "flex_code", "pinout_id")] for g in geometry], {2: 34})
    _sheet(ws["Device_Aliases"], ["input_name", "matched_canonical_model", "match_type", "match_score", "network_variant_match", "model_code_match", "ambiguity_reason", "human_review_required"],
           [[a.get("input_name"), a.get("matched_canonical_model"), a.get("match_type"), a.get("match_score"), a.get("network_variant_match"), a.get("model_code_match"), a.get("ambiguity_reason"), a.get("human_review_required")] for a in aliases], {1: 30, 2: 30})
    _sheet(ws["Part_Master"], ["part_id", "part_type", "part_category", "manufacturer", "supplier_part_number", "manufacturer_part_number", "source_tier"],
           [[p.get("part_id"), p.get("part_type"), p.get("part_category"), p.get("manufacturer"), p.get("supplier_part_number"), p.get("manufacturer_part_number"), p.get("source_tier")] for p in part_master], {1: 26})
    _sheet(ws["Accessory_Master"], ["part_id", "part_type", "manufacturer", "material", "shape"],
           [[p.get("part_id"), p.get("part_type"), p.get("manufacturer"), p.get("geometry", {}).get("material"), p.get("geometry", {}).get("shape")] for p in accessory], {1: 26})
    _sheet(ws["Supplier_Claims"], ["part_id", "source_id", "source_tier", "claimed_compatible_models"],
           [[c.get("part_id"), c.get("source_id"), c.get("source_tier"), c.get("claimed_compatible_models")] for c in claims], {1: 26, 4: 50})

    edge_cols = ["part_id", "brand", "commercial_model", "compatibility_type", "compatibility_level", "physical_fit_score", "overall_fit_score", "hard_constraints_passed", "confidence", "strongest_evidence_tier", "verification_status"]
    _sheet(ws["Compatibility_Graph"], edge_cols, [[e.get(c) for c in edge_cols] for e in edges], {1: 26, 3: 30})
    _sheet(ws["Case_Compatibility"], edge_cols, [[e.get(c) for c in edge_cols] for e in case_c], {1: 26, 3: 30})
    _sheet(ws["Protector_Compatibility"], edge_cols + ["protector_class"], [[e.get(c) for c in edge_cols] + [e.get("protector_class")] for e in prot_c], {1: 26, 3: 30})
    _sheet(ws["Display_Compatibility"], edge_cols + ["display_evidence_level", "unknown_critical_fields"], [[e.get(c) for c in edge_cols] + [e.get("display_evidence_level"), e.get("unknown_critical_fields")] for e in disp_c], {1: 26, 3: 30})

    rvcols = ["part_id", "brand", "commercial_model", "compatibility_type", "compatibility_level", "overall_fit_score", "failed_hard_constraints", "confidence", "missing_fields", "workshop_results", "suggested_action"]

    def rv(name):
        return [[x.get(c) for c in rvcols] for x in rq(name)]

    _sheet(ws["Verified_Exact"], rvcols, rv("review_verified_exact.jsonl"), {1: 26, 3: 30})
    _sheet(ws["Verified_Compatible"], rvcols, rv("review_verified_compatible.jsonl"), {1: 26, 3: 30})
    _sheet(ws["Likely_Compatible"], rvcols, rv("review_likely_compatible.jsonl"), {1: 26, 3: 30})
    _sheet(ws["Partial_Modification"], rvcols, rv("review_partial_or_modification.jsonl"), {1: 26, 3: 30})
    _sheet(ws["Not_Compatible"], rvcols, rv("review_not_compatible.jsonl"), {1: 26, 3: 30})
    _sheet(ws["Unknown_Missing_Data"], rvcols, rv("review_unknown.jsonl"), {1: 26, 3: 30})
    _sheet(ws["Compatibility_Conflicts"], ["status", "part_id", "detail"], [[c.get("status"), c.get("part_id") or c.get("manufacturer_part_number") or c.get("flex_code"), c.get("detail")] for c in conflicts], {3: 50})
    _sheet(ws["Workshop_Verifications"], ["verification_id", "part_id", "target_device", "status", "installation_successful"], [[w.get("verification_id"), w.get("part_id"), w.get("target_device"), w.get("status"), w.get("installation_successful")] for w in workshops], {1: 24})
    _sheet(ws["Workshop_Pending"], rvcols, rv("review_workshop_pending.jsonl"), {1: 26})
    _sheet(ws["Missing_Geometry"], ["brand", "commercial_model", "missing_case_fields", "missing_protector_fields"], [[m.get("brand"), m.get("commercial_model"), m.get("missing_case_fields"), m.get("missing_protector_fields")] for m in missing_geo], {2: 34, 3: 40, 4: 40})
    _sheet(ws["Missing_Display_Data"], ["brand", "commercial_model", "missing_display_fields"], [[m.get("brand"), m.get("commercial_model"), m.get("missing_display_fields")] for m in missing_disp], {2: 34, 3: 46})
    _sheet(ws["Field_Provenance"], ["entity", "id", "field", "value", "source_id", "source_url", "source_tier", "confidence"], [[p.get("entity"), p.get("id"), p.get("field"), p.get("value"), p.get("source_id"), (p.get("source_url") or "")[:100], p.get("source_tier"), p.get("confidence")] for p in provenance], {2: 26, 6: 40})
    _sheet(ws["Evidence"], ["part_id", "target_device_id", "tier", "kind", "source_id"], [[e.get("part_id"), e.get("target_device_id"), e.get("tier"), e.get("kind"), e.get("source_id")] for e in evidence], {1: 24, 2: 24})

    ip = ws["Import_Preview"]; ip.append(["preview_only", "would_import", "reviewable_edges", "human_import_approved", "production_db_approved"])
    ip.append([preview.get("preview_only"), len(preview.get("would_import", [])), len(preview.get("reviewable_compatibility_edges", [])), preview.get("human_import_approved"), preview.get("production_db_approved")]); ip.freeze_panes = "A2"
    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i["invariant"], i["passed"], i.get("detail", "")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), ""]); ai.freeze_panes = "A2"
    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research / review / import-PREVIEW only — NOT approvals, NOT imports"),
                 ("fabrication", "NEVER fabricate measurements or compatibility; missing data -> UNKNOWN"),
                 ("display compatibility", "FAIL-CLOSED: connector/pin/pinout/flex must match; size alone never proves fit"),
                 ("hard blockers", "a hard blocker always overrides a high weighted score"),
                 ("evidence", "supplier claim alone never yields VERIFIED display compatibility"),
                 ("Dev DB writes", "none (device_models=15, mobile_device_profiles=15 unchanged)"),
                 ("import", "PREVIEW ONLY — zero writes; only VERIFIED_EXACT/COMPATIBLE reviewable"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])
    gv.freeze_panes = "A2"

    # Excel == JSON (fail closed)
    assert ws["Device_Master"].max_row - 1 == report.get("canonical_devices"), "device master mismatch"
    assert ws["Compatibility_Graph"].max_row - 1 == report.get("compatibility_edges"), "edges mismatch"
    assert ws["Compatibility_Conflicts"].max_row - 1 == report.get("conflicts"), "conflicts mismatch"

    out_path = os.path.join(out_dir, "DAMAN_Device_Compatibility_Intelligence_V7_0.xlsx")
    wb.save(out_path)
    return out_path


# ---------------- input templates (EXAMPLE_ONLY; no fabricated live data) ----------------
def build_templates(out_dir: str) -> list:
    import openpyxl
    os.makedirs(out_dir, exist_ok=True)
    made = []

    def _tpl(fname, title, headers, instructions, example):
        wb = openpyxl.Workbook()
        ws = wb.active; ws.title = "Template"
        ws.append([f"DAMAN V7.0 — {title}  |  قالب إدخال — صف واحد لكل عنصر  |  do NOT edit header row"])
        ws.append(headers)
        ws.append(instructions)
        ws.append(example)
        ws.freeze_panes = "A3"
        from openpyxl.utils import get_column_letter
        for i in range(1, len(headers) + 1):
            ws.column_dimensions[get_column_letter(i)].width = 22
        notes = wb.create_sheet("Instructions")
        notes.append(["field", "instruction / التعليمات"])
        for h, ins in zip(headers, instructions):
            notes.append([h, ins])
        notes.append(["EXAMPLE_ONLY", "the example row is illustrative only — delete before real import"])
        path = os.path.join(out_dir, fname)
        wb.save(path); made.append(path)

    _tpl("DAMAN_Device_Geometry_Input_Template.xlsx", "Device Geometry Input",
         ["brand", "commercial_model", "body_height_mm", "body_width_mm", "body_thickness_mm", "front_glass_height_mm", "front_glass_width_mm", "notch_type", "connector_type", "connector_pin_count", "flex_code", "pinout_id", "source_id"],
         ["brand / العلامة", "exact model / الطراز", "mm", "mm", "mm", "mm", "mm", "notch/punch_hole/none", "e.g. BTB-40", "integer", "e.g. DS-A155", "pinout id", "manifest source_id"],
         ["EXAMPLE_ONLY", "EXAMPLE_ONLY Galaxy A15", 160.1, 76.8, 8.4, 150.0, 71.0, "punch_hole", "BTB-40", 40, "GH82-EXAMPLE", "PIN-EX", "distA"])
    _tpl("DAMAN_Parts_Accessories_Input_Template.xlsx", "Parts / Accessories Input",
         ["part_type", "manufacturer", "supplier_part_number", "manufacturer_part_number", "part_height_mm", "part_width_mm", "connector_type", "connector_pin_count", "flex_code", "pinout_id", "claimed_compatible_models", "source_id"],
         ["one of PART_TYPES", "maker", "supplier PN", "OEM PN", "mm", "mm", "connector", "pins", "flex", "pinout", "models ; , / | separated", "manifest source_id"],
         ["EXAMPLE_ONLY CASE", "EXAMPLE Co", "SKU-EX", "", 161.0, 77.5, "", "", "", "", "Galaxy A15; Galaxy A15 5G", "distA"])
    _tpl("DAMAN_Supplier_Fitment_Input_Template.xlsx", "Supplier Fitment Input",
         ["source_id", "part_type", "supplier_part_number", "claimed_compatible_models", "notes"],
         ["manifest source_id", "PART_TYPE", "supplier PN", "models ; , / | separated", "free text"],
         ["distA", "TEMPERED_GLASS", "EXAMPLE-TG", "Galaxy A15; Galaxy A25", "EXAMPLE_ONLY"])
    _tpl("DAMAN_Workshop_Verification_Input_Template.xlsx", "Workshop Verification Input",
         ["technician_id", "workshop_id", "verification_date", "part_id", "target_device", "installation_successful", "power_on_successful", "touch_test_passed", "display_test_passed", "failure_reason", "notes"],
         ["tech id (no passwords)", "workshop id", "YYYY-MM-DD", "part_id", "exact model", "yes/no", "yes/no", "yes/no", "yes/no", "if failed", "free text"],
         ["EXAMPLE_ONLY", "WS1", "2026-01-01", "part:example", "Galaxy A15", "yes", "yes", "yes", "yes", "", "EXAMPLE_ONLY"])

    # source manifest + thresholds templates
    with open(os.path.join(out_dir, "source_manifest_template.json"), "w", encoding="utf-8") as f:
        json.dump({"sources": [{"source_id": "distA", "source_name": "EXAMPLE Distributor A", "source_type": "DISTRIBUTOR_FEED",
                                "source_tier": "TIER_3_SUPPLIER_FITMENT_CLAIM", "organization": "EXAMPLE Co", "region": "eg",
                                "imported_at": "2026-01-01T00:00:00Z", "source_file": "feedA.csv",
                                "authorized_distributor": True, "official_manufacturer": False, "notes": "EXAMPLE_ONLY"}]}, f, ensure_ascii=False, indent=2)
    made.append(os.path.join(out_dir, "source_manifest_template.json"))
    from v70.measurement_units import DEFAULT_THRESHOLDS
    with open(os.path.join(out_dir, "compatibility_thresholds.json"), "w", encoding="utf-8") as f:
        json.dump(DEFAULT_THRESHOLDS, f, ensure_ascii=False, indent=2)
    made.append(os.path.join(out_dir, "compatibility_thresholds.json"))
    return made
