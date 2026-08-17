"""V6.3 Excel builder — one unified workbook (18 sheets). Excel totals MUST equal JSON totals (fail closed)."""
from __future__ import annotations

import json
import os

SHEETS = ["Dashboard", "Brands", "Canonical_Devices", "Model_Options", "Colors", "Storage_Options", "Primary_Images",
          "Additional_Gallery", "Optional_Part_Numbers", "Auto_Discovered", "Review_Required", "Adapter_Status",
          "Source_Provenance", "Duplicate_Conflicts", "Brand_Reports", "Aggregate_Invariants", "Import_Preview", "Governance"]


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
    from openpyxl.drawing.image import Image as XLImage

    report = _json(os.path.join(out_dir, "collection_report.json"))
    inv = _json(os.path.join(out_dir, "aggregate_invariant_report.json"))
    brands = _jsonl(os.path.join(out_dir, "brands.jsonl"))
    canon = _jsonl(os.path.join(out_dir, "canonical_devices.jsonl"))
    opts = _jsonl(os.path.join(out_dir, "model_options.jsonl"))
    colors = _jsonl(os.path.join(out_dir, "colors.jsonl"))
    storage = _jsonl(os.path.join(out_dir, "storage_options.jsonl"))
    primary = _jsonl(os.path.join(out_dir, "primary_images.jsonl"))
    gallery = _jsonl(os.path.join(out_dir, "additional_gallery_images.jsonl"))
    parts = _jsonl(os.path.join(out_dir, "optional_part_numbers.jsonl"))
    auto = _jsonl(os.path.join(out_dir, "auto_discovered_candidates.jsonl"))
    review = _jsonl(os.path.join(out_dir, "review_required.jsonl"))
    astatus = _jsonl(os.path.join(out_dir, "adapter_status.jsonl"))
    prov = _jsonl(os.path.join(out_dir, "source_provenance.jsonl"))
    conflicts = _jsonl(os.path.join(out_dir, "duplicate_conflicts.jsonl"))
    breports = _jsonl(os.path.join(out_dir, "brand_reports.jsonl"))
    preview = _json(os.path.join(out_dir, "import_preview.json"))

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Global Mobile Catalog V6.3 — multi-brand batch (research candidates only)"])
    for k in ("brands_registered", "brands_collected", "brands_pending", "canonical_devices", "catalog_ready",
              "catalog_ready_with_optional_gaps", "review_required", "auto_discovered_candidates", "validated_images",
              "optional_sku_count", "duplicate_conflicts", "human_approvals", "actual_imports", "invariants_all_passed"):
        d.append([k, report.get(k, "")])

    b = ws["Brands"]; b.append(["brand", "key", "official_domains", "collects"])
    for r in brands:
        b.append([r.get("brand"), r.get("key"), "; ".join(r.get("official_domains", [])), r.get("collects")])

    cd = ws["Canonical_Devices"]; cd.append(["brand", "commercial_model", "generation", "variant", "region", "catalog_status", "image_status", "colors", "storage", "opt_parts", "official_source_url"])
    for c in canon:
        cd.append([c["brand"], c["commercial_model"], c["generation"], c["variant"], c["region"], c["catalog_status"],
                   c.get("image_status"), len(c.get("colors", [])), len(c.get("storage", [])), len(c.get("optional_part_numbers", [])), c.get("official_source_url")])

    mo = ws["Model_Options"]; mo.append(["brand", "commercial_model", "colors", "storage"])
    for o in opts:
        mo.append([o.get("brand"), o["commercial_model"], "; ".join(o.get("colors", [])), "; ".join(o.get("storage", []))])

    cw = ws["Colors"]; cw.append(["brand", "commercial_model", "color"])
    for c in colors:
        cw.append([c.get("brand"), c["commercial_model"], c["color"]])
    sw = ws["Storage_Options"]; sw.append(["brand", "commercial_model", "storage"])
    for s in storage:
        sw.append([s.get("brand"), s["commercial_model"], s["storage"]])

    pi = ws["Primary_Images"]; pi.append(["brand", "commercial_model", "validation", "candidate_class", "dimensions", "image_sha256", "image"])
    row = 2
    for p in primary:
        pi.cell(row=row, column=1, value=p.get("brand")); pi.cell(row=row, column=2, value=p.get("commercial_model"))
        pi.cell(row=row, column=3, value=p.get("validation")); pi.cell(row=row, column=4, value=p.get("candidate_class"))
        pi.cell(row=row, column=5, value=p.get("dimensions")); pi.cell(row=row, column=6, value=p.get("image_sha256"))
        emb = p.get("excel_path") or p.get("original_path")
        if emb and os.path.exists(emb):
            try:
                img = XLImage(emb); img.width, img.height = 80, 80; pi.add_image(img, f"G{row}"); pi.row_dimensions[row].height = 62
            except Exception:
                pass
        row += 1

    ag = ws["Additional_Gallery"]; ag.append(["brand", "commercial_model", "candidate_class", "asset_url"])
    for g in gallery:
        ag.append([g.get("brand"), g.get("commercial_model"), g.get("candidate_class"), g.get("asset_url", "")])
    op = ws["Optional_Part_Numbers"]; op.append(["brand", "commercial_model", "part_number", "binding"])
    for p in parts:
        op.append([p.get("brand"), p.get("commercial_model"), p.get("part_number"), p.get("binding")])
    ad = ws["Auto_Discovered"]; ad.append(["brand", "commercial_model", "status", "discovered_from", "production_db_approved"])
    for a in auto:
        ad.append([a.get("brand"), a.get("commercial_model"), a.get("status"), a.get("discovered_from"), a.get("production_db_approved")])
    rr = ws["Review_Required"]; rr.append(["brand", "commercial_model", "reason", "image_status"])
    for r in review:
        rr.append([r.get("brand"), r.get("commercial_model"), r.get("reason"), r.get("image_status")])
    ast = ws["Adapter_Status"]; ast.append(["brand", "key", "status", "collected_models"])
    for a in astatus:
        ast.append([a.get("brand"), a.get("key"), a.get("status"), a.get("collected_models")])
    sp = ws["Source_Provenance"]; sp.append(["brand", "commercial_model", "official_source_url", "source_type"])
    for p in prov:
        sp.append([p.get("brand"), p.get("commercial_model"), p.get("official_source_url"), p.get("source_type")])
    dc = ws["Duplicate_Conflicts"]; dc.append(["type", "detail", "state"])
    for c in conflicts:
        dc.append([c.get("type"), json.dumps({k: v for k, v in c.items() if k not in ("type", "state")}, ensure_ascii=False)[:200], c.get("state")])
    br = ws["Brand_Reports"]; br.append(["brand", "status", "discovered", "canonical", "ready", "with_gaps", "review", "auto", "validated_images", "optional_skus"])
    for r in breports:
        br.append([r.get("brand"), r.get("status"), r.get("discovered_models", r.get("canonical_models", 0)), r.get("canonical_models", 0),
                   r.get("catalog_ready", 0), r.get("catalog_ready_with_optional_gaps", 0), r.get("review_required", 0),
                   r.get("auto_discovered", 0), r.get("validated_images", 0), r.get("optional_skus", 0)])
    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i["invariant"], i["passed"], i.get("detail", "")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), ""])
    ip = ws["Import_Preview"]; ip.append(["preview_only", "would_import", "human_import_approved", "production_db_approved", "reviewable_ready_models"])
    ip.append([preview.get("preview_only"), len(preview.get("would_import", [])), preview.get("human_import_approved"), preview.get("production_db_approved"), len(preview.get("reviewable_ready_models", []))])
    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT approvals, NOT imports"),
                 ("canonical identity", "model-level: brand + commercial_model + generation + variant + region"),
                 ("colours / storage", "OPTION LISTS, not separate canonical devices"),
                 ("media binding", "brand + commercial_model (+ optional colour); storage/SKU NOT required"),
                 ("part numbers", "OPTIONAL enrichment; never block CATALOG_READY"),
                 ("official sources", "official manufacturer domains only; no retailers/marketplaces/social/blogs/mirrors"),
                 ("auto-discovered", "AUTO_DISCOVERED_CANONICAL_CANDIDATE; never inserted into production DB"),
                 ("pending adapters", "ADAPTER_REGISTERED_NOT_YET_COLLECTED; no fabricated models"),
                 ("Dev DB writes", "none (models=15, profiles=15 unchanged)"),
                 ("import", "PREVIEW ONLY"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])

    # Excel == JSON (fail closed)
    assert cd.max_row - 1 == report.get("canonical_devices"), f"canon {cd.max_row-1} != {report.get('canonical_devices')}"
    assert ad.max_row - 1 == report.get("auto_discovered_candidates"), "auto-discovered mismatch"
    assert rr.max_row - 1 == report.get("review_required"), "review mismatch"
    assert b.max_row - 1 == report.get("brands_registered"), "brands mismatch"

    out_path = os.path.join(out_dir, "DAMAN_Global_Mobile_Catalog_V6_3.xlsx")
    wb.save(out_path)
    return out_path
