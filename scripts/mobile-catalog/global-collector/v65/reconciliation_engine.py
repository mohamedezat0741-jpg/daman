"""V6.5 reconciliation engine — merge Xiaomi-family discovery + POCO backfill into the V6.3 unified catalog. Adds
newly discovered Xiaomi/Redmi records, updates POCO primaries, never downgrades a validated image, and preserves
Apple/Samsung records unchanged. Rebuilds readiness + option/colour/storage/sku rows + brand reports."""
from __future__ import annotations

from v63.canonical_normalizer import normalize
from v63.orchestrator import _readiness
from v63.media_resolver import validate_primary
from v63.brand_registry import brand_by_key
from v63.option_normalizer import normalize_colors, normalize_storage, build_option_rows
from v63.sku_enrichment import build_sku_rows
from v64.brand_media_registry import cdn_domains


def _domains(brand: str) -> tuple:
    b = brand_by_key(brand.lower()) or {}
    return tuple(set(b.get("official_domains", ())) | set(cdn_domains(brand)))


def reconcile(v63_records: list, new_records: list, resolved_primaries: dict) -> dict:
    """v63_records: current unified catalog (each already carries options + primary_image + statuses).
    new_records: freshly discovered Xiaomi/Redmi raw dicts. resolved_primaries: {(brand,model): {'primary':...}}."""
    by_id = {}
    order = []
    for r in v63_records:
        rid = (r["brand"], r["commercial_model"])
        by_id[rid] = dict(r)
        order.append(rid)
    for raw in new_records:
        rec = normalize(raw["brand"], raw)
        rec["colors"] = normalize_colors(raw.get("colors", []))
        rec["storage"] = normalize_storage(raw.get("storage", []))
        rec["optional_part_numbers"] = raw.get("optional_part_numbers", [])
        rec["primary_image"] = None
        rec["gallery"] = []
        rec["provenance"] = raw.get("provenance", [])
        rec["brand_metadata"] = raw.get("brand_metadata", {})
        rid = (rec["brand"], rec["commercial_model"])
        if rid not in by_id:
            by_id[rid] = rec
            order.append(rid)

    # apply resolved primaries (never downgrade a validated image)
    for rid, res in resolved_primaries.items():
        if rid not in by_id:
            continue
        cur = by_id[rid].get("primary_image")
        if cur and cur.get("validation") == "MODEL_IMAGE_VALIDATED":
            continue
        p = dict(res["primary"])
        p.pop("_data", None)
        by_id[rid]["primary_image"] = p

    records, primary_rows, gallery_rows, review_rows = [], [], [], []
    color_rows, storage_rows, option_rows, sku_rows = [], [], [], []
    for rid in order:
        r = by_id[rid]
        r.setdefault("colors", [])
        r.setdefault("storage", [])
        r.setdefault("optional_part_numbers", [])
        r.setdefault("gallery", [])
        r["image_status"] = validate_primary(r.get("primary_image"), _domains(r["brand"]))
        if r.get("primary_image"):
            r["primary_image"]["validation"] = r["image_status"]
        status, gaps = _readiness(r)
        r["catalog_status"], r["optional_gaps"] = status, gaps
        records.append(r)
        cr, sr, orow = build_option_rows(r)
        color_rows += cr
        storage_rows += sr
        option_rows.append(orow)
        sku_rows += build_sku_rows(r)
        if r.get("primary_image"):
            primary_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"], "catalog_status": status, **r["primary_image"]})
        if status == "REVIEW_REQUIRED":
            review_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"], "reason": (gaps or ["review"])[0], "image_status": r["image_status"]})

    brand_reports = []
    for name in sorted({r["brand"] for r in records}):
        brs = [r for r in records if r["brand"] == name]
        brand_reports.append({
            "brand": name, "status": "ADAPTER_COLLECTED", "canonical_models": len(brs),
            "catalog_ready": sum(1 for r in brs if r["catalog_status"] == "CATALOG_READY"),
            "catalog_ready_with_optional_gaps": sum(1 for r in brs if r["catalog_status"] == "CATALOG_READY_WITH_OPTIONAL_GAPS"),
            "review_required": sum(1 for r in brs if r["catalog_status"] == "REVIEW_REQUIRED"),
            "validated_images": sum(1 for r in brs if r.get("image_status") == "MODEL_IMAGE_VALIDATED"),
        })
    return {"records": records, "primary_rows": primary_rows, "gallery_rows": gallery_rows, "review_rows": review_rows,
            "color_rows": color_rows, "storage_rows": storage_rows, "option_rows": option_rows, "sku_rows": sku_rows,
            "brand_reports": brand_reports}
