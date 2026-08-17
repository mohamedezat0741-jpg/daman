"""V6.6 Excel builder — one professional workbook (24 sheets). Excel totals MUST equal JSON totals (fail closed)."""
from __future__ import annotations

import json
import os

SHEETS = ["Dashboard", "Brand_Coverage", "Canonical_Devices", "Specifications", "Model_Options", "Colors", "Storage",
          "RAM", "Primary_Images", "Gallery", "Model_Codes", "Part_Numbers", "Field_Provenance", "Field_Conflicts",
          "Duplicate_Conflicts", "Identity_Only", "Review_Required", "Auto_Discovered_Models",
          "Auto_Discovered_Brands", "Source_Registry", "Source_Failures", "Import_Preview", "Aggregate_Invariants",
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


def build(out_dir: str) -> str:
    import openpyxl

    report = _json(os.path.join(out_dir, "collection_report.json"))
    inv = _json(os.path.join(out_dir, "aggregate_invariant_report.json"))
    preview = _json(os.path.join(out_dir, "import_preview.json"))
    G = lambda n: _jsonl(os.path.join(out_dir, n))  # noqa: E731

    coverage = G("brand_coverage.jsonl")
    canon = G("canonical_devices.jsonl")
    specs = G("specifications.jsonl")
    opts = G("model_options.jsonl")
    colors = G("colors.jsonl")
    storage = G("storage_options.jsonl")
    ram = G("ram_options.jsonl")
    primary = G("primary_images.jsonl")
    gallery = G("additional_gallery_images.jsonl")
    codes = G("model_codes.jsonl")
    parts = G("optional_part_numbers.jsonl")
    provenance = G("field_provenance.jsonl")
    fconf = G("field_conflicts.jsonl")
    dconf = G("duplicate_conflicts.jsonl")
    identity_only = G("identity_only.jsonl")
    review = G("review_required.jsonl")
    auto_models = G("auto_discovered_models.jsonl")
    auto_brands = G("auto_discovered_brands.jsonl")
    sources = G("source_registry.jsonl")
    failures = G("source_failures.jsonl")

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Global Mobile Catalog V6.6 — Fast Coverage Aggregator (research candidates only)"])
    for k in ("total_brands", "canonical_models", "catalog_complete", "catalog_usable", "catalog_usable_with_gaps",
              "identity_only", "review_required", "models_tier1", "models_tier2", "models_tier3", "models_tier4",
              "models_with_images", "models_without_images", "models_with_specifications", "field_conflicts",
              "duplicate_conflicts", "source_success", "source_failure", "human_approvals", "actual_imports",
              "invariants_all_passed"):
        d.append([k, report.get(k, "")])

    _table(ws["Brand_Coverage"], ["brand", "canonical_models", "catalog_complete", "catalog_usable", "catalog_usable_with_gaps", "identity_only", "review_required", "with_images", "without_images", "with_specifications"],
           [[c.get("brand"), c.get("canonical_models"), c.get("catalog_complete"), c.get("catalog_usable"), c.get("catalog_usable_with_gaps"), c.get("identity_only"), c.get("review_required"), c.get("with_images"), c.get("without_images"), c.get("with_specifications")] for c in coverage])
    _table(ws["Canonical_Devices"], ["brand", "commercial_model", "family", "generation", "variant", "region", "readiness", "identity_tier", "confidence", "has_image", "n_specs", "colors", "storage"],
           [[c["brand"], c["commercial_model"], c.get("family"), c.get("generation"), c.get("variant"), c.get("region"), c.get("readiness"), c.get("identity_tier"), c.get("confidence"), bool(c.get("primary_image")), len(c.get("specifications", {})), len(c.get("colors", [])), len(c.get("storage_options", []))] for c in canon])
    _table(ws["Specifications"], ["brand", "commercial_model", "display_size", "chipset", "battery", "rear_camera", "os", "resolution"],
           [[s.get("brand"), s.get("commercial_model"), s.get("display_size"), s.get("chipset"), s.get("battery"), s.get("rear_camera"), s.get("os"), s.get("resolution")] for s in specs])
    _table(ws["Model_Options"], ["brand", "commercial_model", "colors", "storage", "ram"],
           [[o.get("brand"), o.get("commercial_model"), "; ".join(o.get("colors", [])), "; ".join(o.get("storage", [])), "; ".join(o.get("ram", []))] for o in opts])
    _table(ws["Colors"], ["brand", "commercial_model", "color"], [[c.get("brand"), c.get("commercial_model"), c.get("color")] for c in colors])
    _table(ws["Storage"], ["brand", "commercial_model", "storage"], [[s.get("brand"), s.get("commercial_model"), s.get("storage")] for s in storage])
    _table(ws["RAM"], ["brand", "commercial_model", "ram"], [[r.get("brand"), r.get("commercial_model"), r.get("ram")] for r in ram])
    _table(ws["Primary_Images"], ["brand", "commercial_model", "validation", "media_tier", "candidate_class", "image_sha256", "asset_url"],
           [[p.get("brand"), p.get("commercial_model"), p.get("validation"), p.get("media_tier"), p.get("candidate_class"), p.get("image_sha256"), (p.get("asset_url") or "")[:120]] for p in primary])
    _table(ws["Gallery"], ["brand", "commercial_model", "candidate_class", "media_tier", "asset_url"], [[g.get("brand"), g.get("commercial_model"), g.get("candidate_class"), g.get("media_tier"), (g.get("asset_url") or "")[:120]] for g in gallery])
    _table(ws["Model_Codes"], ["brand", "commercial_model", "model_code"], [[c.get("brand"), c.get("commercial_model"), c.get("model_code")] for c in codes])
    _table(ws["Part_Numbers"], ["brand", "commercial_model", "part_number", "binding"], [[p.get("brand"), p.get("commercial_model"), p.get("part_number"), p.get("binding")] for p in parts])
    _table(ws["Field_Provenance"], ["brand", "commercial_model", "field", "value", "source_tier", "confidence", "source_url"], [[p.get("brand"), p.get("commercial_model"), p.get("field"), p.get("value"), p.get("source_tier"), p.get("confidence"), (p.get("source_url") or "")[:120]] for p in provenance])
    _table(ws["Field_Conflicts"], ["brand", "commercial_model", "field", "is_identity", "kept", "rejected"], [[c.get("brand"), c.get("commercial_model"), c.get("field"), c.get("is_identity"), json.dumps(c.get("kept"), ensure_ascii=False)[:120], json.dumps(c.get("rejected"), ensure_ascii=False)[:120]] for c in fconf])
    _table(ws["Duplicate_Conflicts"], ["type", "detail"], [[c.get("code") or c.get("reason") or c.get("type"), json.dumps({k: v for k, v in c.items()}, ensure_ascii=False)[:180]] for c in dconf])
    _table(ws["Identity_Only"], ["brand", "commercial_model", "family", "generation", "variant", "identity_tier", "confidence"], [[r.get("brand"), r.get("commercial_model"), r.get("family"), r.get("generation"), r.get("variant"), r.get("identity_tier"), r.get("confidence")] for r in identity_only])
    _table(ws["Review_Required"], ["brand", "commercial_model", "reasons"], [[r.get("brand"), r.get("commercial_model"), "; ".join(r.get("reasons", []))] for r in review])
    _table(ws["Auto_Discovered_Models"], ["brand", "commercial_model", "status", "identity_tier", "readiness", "production_db_approved"], [[a.get("brand"), a.get("commercial_model"), a.get("status"), a.get("identity_tier"), a.get("readiness"), a.get("production_db_approved")] for a in auto_models])
    _table(ws["Auto_Discovered_Brands"], ["brand", "status", "seen", "source_tier", "production_db_approved"], [[a.get("brand"), a.get("status"), a.get("seen"), a.get("source_tier"), a.get("production_db_approved")] for a in auto_brands])
    _table(ws["Source_Registry"], ["source_id", "source_type", "source_tier", "note"], [[s.get("source_id"), s.get("source_type"), s.get("source_tier"), s.get("note", "")] for s in sources])
    _table(ws["Source_Failures"], ["source_id", "code", "detail"], [[f.get("source_id"), f.get("code"), json.dumps({k: v for k, v in f.items() if k not in ("source_id", "code")}, ensure_ascii=False)[:160]] for f in failures])
    ip = ws["Import_Preview"]; ip.append(["preview_only", "would_import", "reviewable_ready", "human_import_approved", "production_db_approved"])
    ip.append([preview.get("preview_only"), len(preview.get("would_import", [])), len(preview.get("reviewable_ready_models", [])), preview.get("human_import_approved"), preview.get("production_db_approved")])
    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i["invariant"], i["passed"], i.get("detail", "")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), ""])
    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT approvals, NOT imports"),
                 ("evidence tiers", "TIER_1 manufacturer > TIER_2 structured reference > TIER_3 distributor > TIER_4 identity-only"),
                 ("field provenance", "every important field carries its own tier + source + confidence"),
                 ("missing field policy", "missing image/SKU/colour/storage NEVER forces REVIEW_REQUIRED"),
                 ("tier precedence", "TIER_1 never overwritten by a lower tier; identity conflict -> REVIEW_REQUIRED"),
                 ("Dev DB writes", "none (device_models=15, mobile_device_profiles=15 unchanged)"),
                 ("import", "PREVIEW ONLY — zero writes"),
                 ("auto-discovered", "canonical/brand candidates; never inserted into production DB"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])

    # Excel == JSON (fail closed)
    assert ws["Canonical_Devices"].max_row - 1 == report.get("canonical_models"), "canonical mismatch"
    assert ws["Brand_Coverage"].max_row - 1 == report.get("total_brands"), "brand mismatch"
    assert ws["Review_Required"].max_row - 1 == report.get("review_required"), "review mismatch"
    assert ws["Identity_Only"].max_row - 1 == report.get("identity_only"), "identity-only mismatch"

    out_path = os.path.join(out_dir, "DAMAN_Global_Mobile_Catalog_V6_6.xlsx")
    wb.save(out_path)
    return out_path


def _table(sheet, header, rows):
    sheet.append(header)
    for r in rows:
        sheet.append(r)
