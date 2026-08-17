"""GMC Global Collector V6 — Excel builder for the pragmatic batch catalog. Renders the model-level catalog into
DAMAN_Global_Mobile_Catalog_V6.xlsx. Research candidates only. Excel totals MUST equal the JSON report (fail closed)."""
from __future__ import annotations

import json
import os

SHEETS = ["Dashboard", "Canonical_Devices", "Model_Options", "Colors", "Storage_Options", "Primary_Images",
          "Additional_Gallery", "Optional_Part_Numbers", "Auto_Discovered_Candidates", "Review_Required",
          "Source_Provenance", "Aggregate_Invariants", "Import_Preview", "Governance"]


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
    canon = _jsonl(os.path.join(out_dir, "canonical_devices.jsonl"))
    opts = _jsonl(os.path.join(out_dir, "model_options.jsonl"))
    colors = _jsonl(os.path.join(out_dir, "colors.jsonl"))
    storage = _jsonl(os.path.join(out_dir, "storage_options.jsonl"))
    primary = _jsonl(os.path.join(out_dir, "primary_images.jsonl"))
    gallery = _jsonl(os.path.join(out_dir, "additional_gallery_images.jsonl"))
    parts = _jsonl(os.path.join(out_dir, "optional_part_numbers.jsonl"))
    auto = _jsonl(os.path.join(out_dir, "auto_discovered_candidates.jsonl"))
    review = _jsonl(os.path.join(out_dir, "review_required.jsonl"))
    prov = _jsonl(os.path.join(out_dir, "source_provenance.jsonl"))
    preview = _json(os.path.join(out_dir, "import_preview.json"))

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Global Mobile Catalog V6 — pragmatic batch (model-level; research candidates only)"])
    for k in ("brand", "canonical_devices", "catalog_ready", "catalog_ready_with_optional_gaps", "review_required",
              "auto_discovered_candidates", "models_with_validated_image", "models_with_official_evidence_image",
              "total_color_options", "total_storage_options", "total_optional_part_numbers", "invariants_all_passed"):
        d.append([k, report.get(k, "")])
    d.append(["human approvals", 0]); d.append(["actual imports", 0])

    cd = ws["Canonical_Devices"]; cd.append(["commercial_model", "brand", "generation", "variant", "catalog_status", "image_status", "colors", "storage", "opt_parts", "official_source_url", "optional_gaps"])
    for c in canon:
        cd.append([c["commercial_model"], c["brand"], c["generation"], c["variant"], c["catalog_status"], c["image_status"],
                   c["color_option_count"], c["storage_option_count"], c["optional_part_number_count"], c["official_source_url"], "; ".join(c["optional_gaps"])])

    mo = ws["Model_Options"]; mo.append(["commercial_model", "colors", "storage"])
    for o in opts:
        mo.append([o["commercial_model"], "; ".join(o["colors"]), "; ".join(o["storage"])])

    cw = ws["Colors"]; cw.append(["commercial_model", "color"])
    for c in colors:
        cw.append([c["commercial_model"], c["color"]])

    sw = ws["Storage_Options"]; sw.append(["commercial_model", "storage"])
    for s in storage:
        sw.append([s["commercial_model"], s["storage"]])

    pi = ws["Primary_Images"]; pi.append(["commercial_model", "validation", "candidate_class", "dimensions", "image_sha256", "color", "image"])
    row = 2
    for p in primary:
        pi.cell(row=row, column=1, value=p.get("commercial_model")); pi.cell(row=row, column=2, value=p.get("validation"))
        pi.cell(row=row, column=3, value=p.get("candidate_class")); pi.cell(row=row, column=4, value=p.get("dimensions"))
        pi.cell(row=row, column=5, value=p.get("image_sha256")); pi.cell(row=row, column=6, value=p.get("color"))
        emb = p.get("excel_path") or p.get("original_path")
        if emb and os.path.exists(emb):
            try:
                img = XLImage(emb); img.width, img.height = 90, 90; pi.add_image(img, f"G{row}"); pi.row_dimensions[row].height = 70
            except Exception:
                pass
        row += 1

    ag = ws["Additional_Gallery"]; ag.append(["commercial_model", "color", "candidate_class", "validation", "asset_url"])
    for a in gallery:
        ag.append([a.get("commercial_model"), a.get("color"), a.get("candidate_class"), a.get("validation"), a.get("asset_url", a.get("original_path", ""))])

    op = ws["Optional_Part_Numbers"]; op.append(["commercial_model", "part_number", "finish", "storage", "binding"])
    for p in parts:
        op.append([p["commercial_model"], p["part_number"], p.get("finish"), p.get("storage"), p["binding"]])

    ad = ws["Auto_Discovered_Candidates"]; ad.append(["commercial_model", "status", "part_number", "production_db_approved", "note"])
    for a in auto:
        ad.append([a["commercial_model"], a["status"], a.get("part_number"), a["production_db_approved"], a["note"]])

    rr = ws["Review_Required"]; rr.append(["commercial_model", "reason", "image_status"])
    for r in review:
        rr.append([r["commercial_model"], r["reason"], r["image_status"]])

    sp = ws["Source_Provenance"]; sp.append(["commercial_model", "official_source_url", "source"])
    for p in prov:
        sp.append([p.get("commercial_model"), p.get("official_source_url") or p.get("source_url") or p.get("asset_url", ""),
                   p.get("source") or p.get("source_type", "")])

    ai = ws["Aggregate_Invariants"]; ai.append(["invariant", "passed", "detail"])
    for i in inv.get("invariants", []):
        ai.append([i["invariant"], i["passed"], i.get("detail", "")])
    ai.append(["ALL_PASSED", inv.get("all_passed"), ""])

    ip = ws["Import_Preview"]; ip.append(["preview_only", "would_import", "human_import_approved", "production_db_approved", "ready_models"])
    ip.append([preview.get("preview_only"), len(preview.get("would_import", [])), preview.get("human_import_approved"), preview.get("production_db_approved"), "; ".join(preview.get("ready_models", []))])

    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT approvals, NOT imports"),
                 ("canonical identity", "model-level: brand + commercial model + generation + variant"),
                 ("colours / storage", "OPTION LISTS, not separate canonical devices"),
                 ("media binding", "model (+ optional colour); storage and part number NOT required"),
                 ("part numbers", "OPTIONAL enrichment; never block CATALOG_READY"),
                 ("auto-discovered variants", "AUTO_DISCOVERED_CANONICAL_CANDIDATE; never inserted into production DB"),
                 ("batch mode", "no browser prompt, no manual selection, no cart, no login, no purchase"),
                 ("Dev DB writes", "none (models=15, profiles=15 unchanged)"),
                 ("import", "PREVIEW ONLY"),
                 ("aggregate integrity", "all invariants passed" if inv.get("all_passed") else "FAILED")]:
        gv.append([k, v])

    # Excel == JSON (fail closed)
    assert cd.max_row - 1 == report.get("canonical_devices"), f"canon {cd.max_row-1} != {report.get('canonical_devices')}"
    assert ad.max_row - 1 == report.get("auto_discovered_candidates"), "auto-discovered mismatch"
    assert rr.max_row - 1 == report.get("review_required"), "review mismatch"

    out_path = os.path.join(out_dir, "DAMAN_Global_Mobile_Catalog_V6.xlsx")
    wb.save(out_path)
    return out_path


if __name__ == "__main__":
    import sys
    print(build(sys.argv[1] if len(sys.argv) > 1 else "data/mobile-catalog-research/global-collector-v6-apple"))
