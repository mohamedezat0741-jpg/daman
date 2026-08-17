"""V6.7 Excel approval workbook — 25 sheets with frozen headers, auto-filters, tuned widths. Excel totals MUST equal
JSON totals (fail closed)."""
from __future__ import annotations

import json
import os

SHEETS = ["Executive_Dashboard", "Ready_For_Review", "Usable_With_Gaps", "Identity_Corroborated",
          "Seed_Uncorroborated", "Review_Required", "Canonical_Devices", "Specifications", "Colors", "Storage",
          "RAM", "Model_Codes", "Part_Numbers", "Primary_Images", "Field_Provenance", "Identity_Corroboration",
          "Trust_States", "Field_Conflicts", "Identity_Conflicts", "Duplicate_Conflicts", "Source_Registry",
          "Source_Failures", "Import_Preview", "Aggregate_Invariants", "Governance"]

_APPROVAL_HEADER = ["brand", "commercial_model", "variant", "trust_state", "readiness", "identity_sources",
                    "strongest_tier", "spec_coverage_pct", "image_status", "option_coverage", "conflict_count",
                    "suggested_action"]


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
    ws.append(header)
    for r in rows:
        ws.append(r)
    ws.freeze_panes = "A2"
    if len(header) > 0 and ws.max_row >= 1:
        from openpyxl.utils import get_column_letter
        ws.auto_filter.ref = f"A1:{get_column_letter(len(header))}{max(1, ws.max_row)}"
        for i, _h in enumerate(header, 1):
            ws.column_dimensions[get_column_letter(i)].width = (widths or {}).get(i, 20)


def _approval_rows(rows):
    return [[r.get(k) for k in _APPROVAL_HEADER] for r in rows]


def build(out_dir: str) -> str:
    import openpyxl

    report = _json(os.path.join(out_dir, "collection_report.json"))
    inv = _json(os.path.join(out_dir, "aggregate_invariant_report.json"))
    preview = _json(os.path.join(out_dir, "import_preview.json"))
    G = lambda n: _jsonl(os.path.join(out_dir, n))  # noqa: E731

    approval = G("approval_pack.jsonl")
    by_read = {}
    for a in approval:
        by_read.setdefault(a["readiness"], []).append(a)
    canon = G("canonical_devices.jsonl")
    specs = G("specifications.jsonl")
    colors = G("colors.jsonl")
    storage = G("storage_options.jsonl")
    ram = G("ram_options.jsonl")
    codes = G("model_codes.jsonl")
    parts = G("optional_part_numbers.jsonl")
    primary = G("primary_images.jsonl")
    provenance = G("field_provenance.jsonl")
    corrob = G("identity_corroboration.jsonl")
    trust = G("trust_states.jsonl")
    fconf = G("field_conflicts.jsonl")
    iconf = G("identity_conflicts.jsonl")
    dconf = G("duplicate_conflicts.jsonl")
    sources = G("source_registry.jsonl")
    failures = G("source_failures.jsonl")

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Executive_Dashboard"].title = "Executive_Dashboard"

    d = ws["Executive_Dashboard"]
    d.append(["DAMAN Global Mobile Catalog V6.7 — Bulk Enrichment & Approval Pack (research candidates only)"])
    for k in ("total_brands", "canonical_models", "catalog_complete", "catalog_usable", "catalog_usable_with_gaps",
              "identity_only_corroborated", "identity_only_uncorroborated", "review_required",
              "manufacturer_verified", "external_reference_corroborated", "distributor_corroborated", "supplier_only",
              "internal_seed_uncorroborated", "models_with_images", "models_with_specifications", "field_conflicts",
              "identity_conflicts", "duplicate_conflicts", "external_sources_valid", "external_sources_invalid",
              "source_success", "source_failure", "human_approvals", "actual_imports", "invariants_all_passed"):
        d.append([k, report.get(k, "")])
    d.freeze_panes = "A2"

    _sheet(ws["Ready_For_Review"], _APPROVAL_HEADER, _approval_rows(by_read.get("CATALOG_COMPLETE", []) + by_read.get("CATALOG_USABLE", [])), {2: 34, 6: 30, 12: 30})
    _sheet(ws["Usable_With_Gaps"], _APPROVAL_HEADER, _approval_rows(by_read.get("CATALOG_USABLE_WITH_GAPS", [])), {2: 34, 6: 30, 12: 30})
    _sheet(ws["Identity_Corroborated"], _APPROVAL_HEADER, _approval_rows(by_read.get("IDENTITY_ONLY_CORROBORATED", [])), {2: 34, 6: 30, 12: 30})
    _sheet(ws["Seed_Uncorroborated"], _APPROVAL_HEADER, _approval_rows(by_read.get("IDENTITY_ONLY_UNCORROBORATED", [])), {2: 34, 6: 30, 12: 30})
    _sheet(ws["Review_Required"], _APPROVAL_HEADER, _approval_rows(by_read.get("REVIEW_REQUIRED", [])), {2: 34, 6: 30, 12: 30})

    _sheet(ws["Canonical_Devices"], ["brand", "commercial_model", "family", "generation", "variant", "region", "trust_state", "readiness", "strongest_tier", "corroborated", "has_image", "n_specs"],
           [[c["brand"], c["commercial_model"], c.get("family"), c.get("generation"), c.get("variant"), c.get("region"), c.get("trust_state"), c.get("readiness"), c.get("strongest_tier"), c.get("is_corroborated"), bool(c.get("primary_image")), len(c.get("specifications", {}))] for c in canon], {2: 34})
    _sheet(ws["Specifications"], ["brand", "commercial_model", "display_size", "chipset", "battery", "rear_camera", "os", "resolution"],
           [[s.get("brand"), s.get("commercial_model"), s.get("display_size"), s.get("chipset"), s.get("battery"), s.get("rear_camera"), s.get("os"), s.get("resolution")] for s in specs], {2: 34})
    _sheet(ws["Colors"], ["brand", "commercial_model", "color"], [[c.get("brand"), c.get("commercial_model"), c.get("color")] for c in colors], {2: 34})
    _sheet(ws["Storage"], ["brand", "commercial_model", "storage"], [[s.get("brand"), s.get("commercial_model"), s.get("storage")] for s in storage], {2: 34})
    _sheet(ws["RAM"], ["brand", "commercial_model", "ram"], [[r.get("brand"), r.get("commercial_model"), r.get("ram")] for r in ram], {2: 34})
    _sheet(ws["Model_Codes"], ["brand", "commercial_model", "model_code"], [[c.get("brand"), c.get("commercial_model"), c.get("model_code")] for c in codes], {2: 34})
    _sheet(ws["Part_Numbers"], ["brand", "commercial_model", "part_number", "binding"], [[p.get("brand"), p.get("commercial_model"), p.get("part_number"), p.get("binding")] for p in parts], {2: 34})
    _sheet(ws["Primary_Images"], ["brand", "commercial_model", "validation", "media_tier", "candidate_class", "image_sha256", "asset_url"],
           [[p.get("brand"), p.get("commercial_model"), p.get("validation"), p.get("media_tier"), p.get("candidate_class"), p.get("image_sha256"), (p.get("asset_url") or "")[:120]] for p in primary], {2: 34, 7: 50})
    _sheet(ws["Field_Provenance"], ["brand", "commercial_model", "field", "value", "source_tier", "confidence", "source_url"],
           [[p.get("brand"), p.get("commercial_model"), p.get("field"), p.get("value"), p.get("source_tier"), p.get("confidence"), (p.get("source_url") or "")[:120]] for p in provenance], {2: 34, 7: 40})
    _sheet(ws["Identity_Corroboration"], ["brand", "commercial_model", "variant", "level", "tier1", "tier2", "tier3", "seed", "corroborated"],
           [[c.get("brand"), c.get("commercial_model"), c.get("variant"), c.get("level"), "; ".join(c.get("tier1_ids", [])), "; ".join(c.get("tier2_ids", [])), "; ".join(c.get("tier3_ids", [])), "; ".join(c.get("seed_ids", [])), c.get("is_corroborated")] for c in corrob], {2: 34})
    _sheet(ws["Trust_States"], ["brand", "commercial_model", "trust_state", "field_conflict", "identity_conflict"],
           [[t.get("brand"), t.get("commercial_model"), t.get("trust_state"), t.get("field_conflict"), t.get("identity_conflict")] for t in trust], {2: 34})
    _sheet(ws["Field_Conflicts"], ["brand", "commercial_model", "field", "kept", "rejected"],
           [[c.get("brand"), c.get("commercial_model"), c.get("field"), json.dumps(c.get("kept"), ensure_ascii=False)[:100], json.dumps(c.get("rejected"), ensure_ascii=False)[:100]] for c in fconf], {2: 34})
    _sheet(ws["Identity_Conflicts"], ["brand", "commercial_model", "field", "kept", "rejected"],
           [[c.get("brand"), c.get("commercial_model"), c.get("field"), json.dumps(c.get("kept"), ensure_ascii=False)[:100], json.dumps(c.get("rejected"), ensure_ascii=False)[:100]] for c in iconf], {2: 34})
    _sheet(ws["Duplicate_Conflicts"], ["brand", "commercial_model", "image_sha256", "owner_brand", "owner_model"],
           [[c.get("brand"), c.get("commercial_model"), c.get("image_sha256"), c.get("owner_brand"), c.get("owner_model")] for c in dconf], {2: 34})
    _sheet(ws["Source_Registry"], ["source_id", "source_name", "source_type", "source_tier", "organization", "region", "official_manufacturer", "authorized_distributor", "imported_at"],
           [[s.get("source_id"), s.get("source_name"), s.get("source_type"), s.get("source_tier"), s.get("organization"), s.get("region"), s.get("official_manufacturer"), s.get("authorized_distributor"), s.get("imported_at")] for s in sources], {2: 26})
    _sheet(ws["Source_Failures"], ["source_id", "code", "detail"], [[f.get("source_id"), f.get("code"), json.dumps({k: v for k, v in f.items() if k not in ("source_id", "code")}, ensure_ascii=False)[:120]] for f in failures])
    ip = ws["Import_Preview"]; ip.append(["preview_only", "would_import", "reviewable_ready", "human_import_approved", "production_db_approved"])
    ip.append([preview.get("preview_only"), len(preview.get("would_import", [])), len(preview.get("reviewable_ready_models", [])), preview.get("human_import_approved"), preview.get("production_db_approved")]); ip.freeze_panes = "A2"
    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i["invariant"], i["passed"], i.get("detail", "")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), ""]); ai.freeze_panes = "A2"
    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT approvals, NOT imports"),
                 ("internal seed", "TIER_4_INTERNAL_SEED_IDENTITY — never an external source; never import-review-ready alone"),
                 ("corroboration", "1 Tier-1 OR 1 real Tier-2 OR 2 independent Tier-3 exact matches"),
                 ("tier precedence", "Tier 1 > Tier 2 > Tier 3 > internal seed; Tier 1 never downgraded"),
                 ("missing field policy", "missing image/SKU/colour/storage NEVER forces REVIEW_REQUIRED"),
                 ("Dev DB writes", "none (device_models=15, mobile_device_profiles=15 unchanged)"),
                 ("import", "PREVIEW ONLY — zero writes"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])
    gv.freeze_panes = "A2"

    # Excel == JSON (fail closed)
    assert ws["Canonical_Devices"].max_row - 1 == report.get("canonical_models"), "canonical mismatch"
    assert ws["Review_Required"].max_row - 1 == report.get("review_required"), "review mismatch"
    assert ws["Seed_Uncorroborated"].max_row - 1 == report.get("identity_only_uncorroborated"), "seed-uncorroborated mismatch"
    assert ws["Ready_For_Review"].max_row - 1 == report.get("catalog_complete", 0) + report.get("catalog_usable", 0), "ready mismatch"

    out_path = os.path.join(out_dir, "DAMAN_Global_Mobile_Catalog_V6_7_APPROVAL_PACK.xlsx")
    wb.save(out_path)
    return out_path
