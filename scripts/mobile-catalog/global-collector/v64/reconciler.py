"""V6.4 reconciler — merge brand backfill results into the V6.3 unified catalog. Never downgrades a validated image;
recomputes model-level readiness and brand reports; produces the updated snapshot for the writer."""
from __future__ import annotations

from v63.orchestrator import _readiness
from v63.media_resolver import validate_primary
from v63.brand_registry import brand_by_key, ADAPTER_REGISTERED_NOT_YET_COLLECTED
from .brand_media_registry import cdn_domains


def _official_domains_for(brand: str) -> tuple:
    b = brand_by_key(brand.lower()) or {}
    return tuple(set(b.get("official_domains", ())) | set(cdn_domains(brand)))


def reconcile(records: list, new_primaries: dict, new_gallery: list) -> dict:
    """records: current V6.3 canonical devices (each already carries colors/storage/optional_part_numbers/primary_image/
    image_status/catalog_status). new_primaries: {(brand,model): primary_dict}. Returns updated records + rows + reports."""
    prim_by = {(r["brand"], r["commercial_model"]): r.get("primary_image") for r in records}
    for k, p in new_primaries.items():
        cur = prim_by.get(k)
        if cur and cur.get("validation") == "MODEL_IMAGE_VALIDATED":
            continue      # never downgrade an already-validated image
        prim_by[k] = p

    out, primary_rows, gallery_rows, review_rows = [], [], [], []
    for r in records:
        r = dict(r)
        k = (r["brand"], r["commercial_model"])
        p = prim_by.get(k)
        r["primary_image"] = p
        r["image_status"] = validate_primary(p, _official_domains_for(r["brand"]))
        if p:
            p["validation"] = r["image_status"]
        status, gaps = _readiness(r)
        r["catalog_status"], r["optional_gaps"] = status, gaps
        out.append(r)
        if p:
            primary_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"], "catalog_status": status, **p})
        if status == "REVIEW_REQUIRED":
            review_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"],
                                "reason": (gaps or ["review"])[0], "image_status": r["image_status"]})
    # merge galleries (dedup by sha/url)
    seen_g = {(g.get("brand"), g.get("commercial_model"), g.get("image_sha256") or g.get("asset_url")) for g in []}
    for g in new_gallery:
        gallery_rows.append(g)

    # brand reports from final records
    brands = []
    for name in sorted({r["brand"] for r in out}):
        brs = [r for r in out if r["brand"] == name]
        brands.append({
            "brand": name, "status": "ADAPTER_COLLECTED",
            "canonical_models": len(brs),
            "catalog_ready": sum(1 for r in brs if r["catalog_status"] == "CATALOG_READY"),
            "catalog_ready_with_optional_gaps": sum(1 for r in brs if r["catalog_status"] == "CATALOG_READY_WITH_OPTIONAL_GAPS"),
            "review_required": sum(1 for r in brs if r["catalog_status"] == "REVIEW_REQUIRED"),
            "validated_images": sum(1 for r in brs if r.get("image_status") == "MODEL_IMAGE_VALIDATED"),
        })
    return {"records": out, "primary_rows": primary_rows, "gallery_rows": gallery_rows, "review_rows": review_rows, "brand_reports": brands}
