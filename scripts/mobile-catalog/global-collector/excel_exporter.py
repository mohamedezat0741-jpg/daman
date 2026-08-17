"""GMC Global Collector — Excel exporter.

Renders the batch into DAMAN_Global_Mobile_Catalog_Batch1.xlsx with the required sheets. Accepted official images are
embedded into Product_Images. Governance sheet restates that everything is a research candidate (all flags false).
Writes only under the gitignored batch directory.
"""
from __future__ import annotations

import os
from collector_core import DeviceRecord, CollectionStatus, ImageStatus
from image_validator import choose_best

SHEETS = ["Dashboard", "Device_Master", "Product_Images", "Specifications", "Evidence", "Missing_Data", "Image_Review", "Collection_Errors", "Governance"]


def export(records: list[DeviceRecord], out_path: str, image_root: str | None = None) -> str:
    import openpyxl
    from openpyxl.drawing.image import Image as XLImage

    wb = openpyxl.Workbook()
    ws = {name: (wb.active if i == 0 else wb.create_sheet(name)) for i, name in enumerate(SHEETS)}
    ws["Dashboard"].title = "Dashboard"

    by_status: dict[str, int] = {}
    for r in records:
        by_status[r.collection_status.value] = by_status.get(r.collection_status.value, 0) + 1
    ready = sum(1 for r in records if r.is_ready_candidate())

    d = ws["Dashboard"]
    d.append(["DAMAN Global Mobile Catalog — Batch 1 (research candidates only)"])
    d.append(["total devices", len(records)])
    d.append(["ready candidates (accepted official image)", ready])
    for k, v in sorted(by_status.items()):
        d.append([f"status: {k}", v])
    d.append(["human approvals", 0])
    d.append(["actual imports", 0])

    dm = ws["Device_Master"]
    dm.append(["catalog_row_id", "brand", "commercial_model", "normalized_model", "collection_status", "accepted_images", "spec_fields", "ready_candidate", "official_source_url"])
    for r in records:
        dm.append([r.catalog_row_id, r.brand, r.commercial_model, r.normalized_model, r.collection_status.value, len(r.accepted_images()), len(r.fields), r.is_ready_candidate(), r.official_source_url])

    pi = ws["Product_Images"]
    pi.append(["catalog_row_id", "commercial_model", "image_status", "source_url", "sha256", "dimensions", "image"])
    row = 2
    for r in records:
        best = choose_best(r.images)
        if not best:
            continue
        pi.cell(row=row, column=1, value=r.catalog_row_id)
        pi.cell(row=row, column=2, value=r.commercial_model)
        pi.cell(row=row, column=3, value=best.image_status.value)
        pi.cell(row=row, column=4, value=best.source_url)
        pi.cell(row=row, column=5, value=best.image_sha256)
        pi.cell(row=row, column=6, value=f"{best.width}x{best.height}")
        embed = best.excel_path or best.local_path   # excel derivative (PNG) preferred for embedding
        if embed and os.path.exists(embed):
            try:
                img = XLImage(embed)
                img.width, img.height = 90, 90
                pi.add_image(img, f"G{row}")
                pi.row_dimensions[row].height = 70
            except Exception:
                pass
        row += 1

    sp = ws["Specifications"]
    sp.append(["catalog_row_id", "commercial_model", "field_key", "normalized_value", "unit", "confidence", "review_status"])
    ev = ws["Evidence"]
    ev.append(["catalog_row_id", "field_key", "source_url", "evidence_hash", "extraction_method"])
    for r in records:
        for f in r.fields:
            sp.append([r.catalog_row_id, r.commercial_model, f.field_key, f.normalized_value, f.unit, f.confidence, f.review_status])
            ev.append([r.catalog_row_id, f.field_key, f.source_url, f.evidence_hash, f.extraction_method])

    md = ws["Missing_Data"]
    md.append(["catalog_row_id", "commercial_model", "collection_status", "reasons"])
    for r in records:
        if r.collection_status in (CollectionStatus.MISSING, CollectionStatus.BLOCKED) or not r.accepted_images():
            md.append([r.catalog_row_id, r.commercial_model, r.collection_status.value, "; ".join(r.reasons)])

    ir = ws["Image_Review"]
    ir.append(["catalog_row_id", "commercial_model", "image_status", "source_url", "reject_reason", "duplicate_cluster"])
    for r in records:
        for im in r.images:
            if im.image_status in (ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED, ImageStatus.REJECTED_LIFESTYLE_IMAGE, ImageStatus.REJECTED_MODEL_MISMATCH):
                ir.append([r.catalog_row_id, r.commercial_model, im.image_status.value, im.source_url, im.reject_reason, im.duplicate_cluster])

    ce = ws["Collection_Errors"]
    ce.append(["catalog_row_id", "commercial_model", "collection_status", "reasons"])
    for r in records:
        if r.collection_status == CollectionStatus.BLOCKED:
            ce.append([r.catalog_row_id, r.commercial_model, r.collection_status.value, "; ".join(r.reasons)])

    gv = ws["Governance"]
    gv.append(["principle", "value"])
    gv.append(["data classification", "research candidates only — NOT human approvals, NOT production imports"])
    gv.append(["human_identity_approved", "false (all rows)"])
    gv.append(["human_fields_approved", "false (all rows)"])
    gv.append(["human_import_approved", "false (all rows)"])
    gv.append(["production_db_approved", "false (all rows)"])
    gv.append(["auto-approval", "forbidden — never derived from eligibility/tests/collection"])
    gv.append(["Dev DB writes", "none"])

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    wb.save(out_path)
    return out_path
