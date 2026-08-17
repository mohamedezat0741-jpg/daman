"""GMC Global Collector V4 — Excel builder. Renders the V4 output tree into DAMAN_Global_Mobile_Catalog_V4.xlsx with
the required sheets. Reads only from the (gitignored) V4 out dir; embeds accepted primary packshots. Research
candidates only — Governance sheet restates all approval flags false."""
from __future__ import annotations

import csv
import json
import os

SHEETS = ["Dashboard", "Source_Status", "Current_Canonical_Devices", "SKU_Variants", "Primary_Images",
          "Additional_Gallery", "Specifications", "Missing_Primary_Images", "Master_Reconciliation",
          "Historical_Pending", "Identity_Evidence", "Asset_Provenance", "Review_Required", "Errors", "Governance"]


def _jsonl(path):
    if not os.path.exists(path):
        return []
    return [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]


def build(out_dir: str) -> str:
    import openpyxl
    from openpyxl.drawing.image import Image as XLImage

    recs = _jsonl(os.path.join(out_dir, "current_device_records.jsonl"))
    canon = _jsonl(os.path.join(out_dir, "canonical_devices.jsonl"))
    skus = _jsonl(os.path.join(out_dir, "sku_variants.jsonl"))
    prov = _jsonl(os.path.join(out_dir, "asset_provenance.jsonl"))
    ident = _jsonl(os.path.join(out_dir, "identity_evidence.jsonl"))
    hist = _jsonl(os.path.join(out_dir, "historical_pending.jsonl"))
    source_status = json.load(open(os.path.join(out_dir, "source_status.json"), encoding="utf-8")) if os.path.exists(os.path.join(out_dir, "source_status.json")) else []
    additional = _jsonl(os.path.join(out_dir, "additional_gallery_images.jsonl"))
    report = {}
    rp = os.path.join(out_dir, "collection_report.json")
    if os.path.exists(rp):
        report = json.load(open(rp, encoding="utf-8"))

    wb = openpyxl.Workbook()
    ws = {n: (wb.active if i == 0 else wb.create_sheet(n)) for i, n in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    d = ws["Dashboard"]
    d.append(["DAMAN Global Mobile Catalog V4 — discovery-first (research candidates only)"])
    for k in ("discovered_current_canonical", "collected_attempted", "current_with_primary_packshot", "packshot_rate", "gate_pass_90pct", "sku_variants", "master_seed_samsung_rows", "reconciled_current_exact", "historical_identity_only"):
        d.append([k, report.get(k, "")])
    d.append(["human approvals", 0]); d.append(["actual imports", 0])

    ss = ws["Source_Status"]
    ss.append(["series", "listing_url", "response_ok", "blocked", "status", "sku_count", "canonical_count", "content_hash"])
    for s in source_status:
        ss.append([s.get("series"), s.get("listing_url"), s.get("response_ok"), s.get("blocked"), s.get("status"), s.get("sku_count"), s.get("canonical_count"), (s.get("content_hash") or "")[:16]])

    ag = ws["Additional_Gallery"]
    ag.append(["commercial_model", "source_url", "image_sha256"])
    for a in additional:
        ag.append([a.get("commercial_model"), a.get("source_url"), a.get("image_sha256")])

    cd = ws["Current_Canonical_Devices"]
    cd.append(["canonical_name", "series", "model_code_stem", "status", "sku_count", "primary_sku", "primary_pdp_url"])
    for c in canon:
        cd.append([c["canonical_name"], c["series"], c["model_code_stem"], c["status"], len(c.get("variants", [])), c["primary_sku"], c["primary_pdp_url"]])

    sv = ws["SKU_Variants"]
    sv.append(["canonical", "model_code_stem", "sku", "model_code", "color", "storage", "region", "pdp_url"])
    for v in skus:
        sv.append([v.get("canonical"), v.get("model_code_stem"), v.get("sku"), v.get("model_code"), v.get("color"), v.get("storage"), v.get("region"), v.get("pdp_url")])

    pi = ws["Primary_Images"]
    pi.append(["commercial_model", "binding", "sku", "sha256", "dimensions", "image"])
    row = 2
    for r in recs:
        acc = [i for i in r.get("images", []) if i.get("image_status") in ("EXACT_OFFICIAL_PACKSHOT", "OFFICIAL_PRODUCT_GALLERY")]
        if not acc:
            continue
        best = sorted(acc, key=lambda i: i.get("selection_score", 0), reverse=True)[0]
        pi.cell(row=row, column=1, value=r["commercial_model"]); pi.cell(row=row, column=2, value=best.get("match_strength"))
        pi.cell(row=row, column=3, value=(r.get("identity") or {}).get("resolved_sku")); pi.cell(row=row, column=4, value=best.get("image_sha256"))
        pi.cell(row=row, column=5, value=f"{best.get('width')}x{best.get('height')}")
        emb = best.get("excel_path") or best.get("local_path")
        if emb and os.path.exists(emb):
            try:
                img = XLImage(emb); img.width, img.height = 90, 90; pi.add_image(img, f"F{row}"); pi.row_dimensions[row].height = 70
            except Exception:
                pass
        row += 1

    sp = ws["Specifications"]; sp.append(["commercial_model", "field_key", "normalized_value", "unit", "review_status"])
    for r in recs:
        for fl in r.get("fields", []):
            sp.append([r["commercial_model"], fl.get("field_key"), fl.get("normalized_value"), fl.get("unit"), fl.get("review_status")])

    hd = ws["Historical_Pending"]; hd.append(["catalog_row_id", "commercial_model", "historical_status", "official_evidence_url", "image_complete"])
    for h in hist:
        hd.append([h.get("catalog_row_id"), h.get("commercial_model"), h.get("historical_status"), h.get("official_evidence_url", ""), h.get("image_complete")])

    mm = ws["Missing_Primary_Images"]; mm.append(["commercial_model", "collection_status", "reasons"])
    for r in recs:
        if not any(i.get("image_status") in ("EXACT_OFFICIAL_PACKSHOT", "OFFICIAL_PRODUCT_GALLERY") for i in r.get("images", [])):
            mm.append([r["commercial_model"], r.get("collection_status"), "; ".join(r.get("reasons", []))])

    mr = ws["Master_Reconciliation"]; mr.append(["catalog_row_id", "seed_model", "match_type", "matched_canonical", "recommendation"])
    mrp = os.path.join(out_dir, "master_reconciliation.csv")
    if os.path.exists(mrp):
        for r in list(csv.reader(open(mrp, encoding="utf-8")))[1:]:
            mr.append([r[0], r[1], r[2], r[3], r[5]] if len(r) >= 6 else r)

    ie = ws["Identity_Evidence"]; ie.append(["commercial_model", "identity_status", "resolved_sku", "resolved_model_code", "resolved_pdp_url", "identity_evidence_hash"])
    for r in ident:
        ie.append([r.get("requested_commercial_model"), r.get("identity_status"), r.get("resolved_sku"), r.get("resolved_model_code"), r.get("resolved_product_url"), r.get("identity_evidence_hash")])

    ap = ws["Asset_Provenance"]; ap.append(["requestedModel", "resolvedSku", "exactBindingType", "assetUrl", "imageSha256", "dimensions", "duplicateState", "originalPath"])
    for p in prov:
        ap.append([p.get("requestedModel"), p.get("resolvedSku"), p.get("exactBindingType"), p.get("assetUrl"), p.get("imageSha256"), p.get("dimensions"), p.get("duplicateState"), p.get("originalPath")])

    rr = ws["Review_Required"]; rr.append(["commercial_model", "collection_status", "reasons"])
    for r in recs:
        if r.get("collection_status") == "review_required":
            rr.append([r["commercial_model"], r.get("collection_status"), "; ".join(r.get("reasons", []))])

    ce = ws["Errors"]; ce.append(["commercial_model", "collection_status", "reasons"])
    for r in recs:
        if r.get("collection_status") == "blocked":
            ce.append([r["commercial_model"], r.get("collection_status"), "; ".join(r.get("reasons", []))])

    gv = ws["Governance"]; gv.append(["principle", "value"])
    for k, v in [("data classification", "research candidates only — NOT human approvals, NOT production imports"),
                 ("human_identity_approved", "false (all)"), ("human_fields_approved", "false (all)"),
                 ("human_import_approved", "false (all)"), ("production_db_approved", "false (all)"),
                 ("auto-approval", "forbidden"), ("Dev DB writes", "none"), ("discovery authority", "official site, not the Master seed")]:
        gv.append([k, v])

    out_path = os.path.join(out_dir, "DAMAN_Samsung_Current_Catalog_V4_1.xlsx")
    wb.save(out_path)
    return out_path


if __name__ == "__main__":
    import sys
    print(build(sys.argv[1] if len(sys.argv) > 1 else "data/mobile-catalog-research/global-collector-v4"))
