"""V6.3 orchestrator — run the pragmatic V6 pipeline across registered brands and assemble ONE unified catalog.

Batch, headless, deterministic. Consumes each adapter's normalized output, computes model-level readiness, reconciles
cross-brand conflicts (never silently merges), evaluates 24 fail-closed invariants, and returns the full catalog for
the writer. Never touches Dev DB / production business data.
"""
from __future__ import annotations

import importlib

from .brand_registry import BRANDS, brand_by_key, official_domains, ADAPTER_REGISTERED_NOT_YET_COLLECTED
from .brand_adapter import CATALOG_READY, CATALOG_READY_WITH_OPTIONAL_GAPS, REVIEW_REQUIRED, AUTO_DISCOVERED_CANONICAL_CANDIDATE
from .canonical_normalizer import normalize, _brand_key
from .option_normalizer import normalize_colors, normalize_storage, build_option_rows
from .sku_enrichment import build_sku_rows
from .media_resolver import validate_primary
from .cross_brand_reconciler import reconcile
from .invariant_engine import evaluate
from .import_preview import build_import_preview

_ADAPTER_MODULES = {
    "apple": "apple_adapter", "samsung": "samsung_adapter", "xiaomi": "xiaomi_adapter", "redmi": "redmi_adapter",
    "poco": "poco_adapter", "oppo": "oppo_adapter", "realme": "realme_adapter", "vivo": "vivo_adapter",
    "honor": "honor_adapter", "huawei": "huawei_adapter", "oneplus": "oneplus_adapter", "motorola": "motorola_adapter",
    "nokia": "nokia_adapter", "google_pixel": "google_pixel_adapter", "nothing": "nothing_adapter",
}


def load_adapter(brand_key: str):
    mod = importlib.import_module(f"v63.brands.{_ADAPTER_MODULES[brand_key]}")
    return mod.ADAPTER


def _readiness(rec: dict) -> tuple:
    has_source = bool(rec.get("official_source_url"))
    img = rec.get("image_status", "MODEL_IMAGE_MISSING")
    if img == "MODEL_IMAGE_MISSING" or not has_source:
        return REVIEW_REQUIRED, ["no official model image" if img == "MODEL_IMAGE_MISSING" else "missing official source"]
    gaps = []
    if img == "MODEL_IMAGE_OFFICIAL_EVIDENCE":
        gaps.append("primary_image_not_byte_validated")
    if not rec.get("optional_part_numbers"):
        gaps.append("no_optional_part_numbers")
    if not rec.get("colors"):
        gaps.append("no_color_options")
    if not rec.get("storage"):
        gaps.append("no_storage_options")
    if not rec.get("gallery"):
        gaps.append("no_gallery_images")
    return (CATALOG_READY if not gaps else CATALOG_READY_WITH_OPTIONAL_GAPS), gaps


def run(target_keys: list[str], region: str = "us", offline: bool = False, fetch=None,
        max_models_per_brand: int = 0, prev_validated: set | None = None) -> dict:
    prev_validated = prev_validated or set()
    records, auto_discovered, adapter_status, provenance, attempts, failures = [], [], [], [], [], []
    did_network = False

    for key in target_keys:
        binfo = brand_by_key(key)
        if not binfo:
            continue
        brand = binfo["brand"]
        if not binfo["collects"]:
            adapter_status.append({"brand": brand, "key": key, "status": ADAPTER_REGISTERED_NOT_YET_COLLECTED,
                                   "collected_models": 0, "official_domains": list(binfo["official_domains"])})
            continue
        adapter = load_adapter(key)
        try:
            raws = adapter.discover_models(region=region, offline=offline, fetch=fetch)
            if getattr(adapter, "_did_network", False):
                did_network = True
        except Exception as e:
            failures.append({"brand": brand, "stage": "discover", "error": str(e)[:200]})
            adapter_status.append({"brand": brand, "key": key, "status": ADAPTER_REGISTERED_NOT_YET_COLLECTED, "collected_models": 0, "error": str(e)[:120]})
            continue
        if max_models_per_brand:
            raws = raws[:max_models_per_brand]
        collected = 0
        for raw in raws:
            if raw.get("auto_discovered"):
                auto_discovered.append({"brand": brand, "commercial_model": raw["commercial_model"],
                                        "discovered_from": raw.get("discovered_from", ""), "evidence_sources": raw.get("evidence_sources", []),
                                        "confidence": raw.get("confidence", "medium"), "status": AUTO_DISCOVERED_CANONICAL_CANDIDATE,
                                        "human_identity_approved": False, "production_db_approved": False})
                continue
            rec = normalize(brand, raw)
            rec["colors"] = normalize_colors(raw.get("colors", []))
            rec["storage"] = normalize_storage(raw.get("storage", []))
            rec["optional_part_numbers"] = raw.get("optional_part_numbers", [])
            rec["primary_image"] = raw.get("primary_image")
            rec["gallery"] = raw.get("gallery", [])
            rec["provenance"] = raw.get("provenance", [])
            rec["image_status"] = validate_primary(rec["primary_image"], adapter.official_domains)
            if rec["primary_image"]:
                rec["primary_image"] = {**rec["primary_image"], "validation": rec["image_status"]}   # keep the field consistent with the computed status
            status, gaps = _readiness(rec)
            rec["catalog_status"], rec["optional_gaps"] = status, gaps
            records.append(rec)
            for p in rec["provenance"]:
                provenance.append({"brand": brand, **p})
            collected += 1
        adapter_status.append({"brand": brand, "key": key, "status": "ADAPTER_COLLECTED", "collected_models": collected,
                               "official_domains": list(binfo["official_domains"])})

    # cross-brand reconciliation (never silently merges) -> downgrade unsafe records to REVIEW
    domains_by_brand = {b["brand"]: b["official_domains"] for b in BRANDS}
    conflicts, bad = reconcile(records, domains_by_brand)
    for r in records:
        if r["catalog_row_id"] in bad and r["catalog_status"] != REVIEW_REQUIRED:
            r["catalog_status"] = REVIEW_REQUIRED
            r["optional_gaps"] = list(r.get("optional_gaps", [])) + ["cross_brand_conflict_review"]

    # brand reports computed from FINAL records (so they reconcile with global totals)
    brand_reports = []
    for key in target_keys:
        binfo = brand_by_key(key)
        if not binfo:
            continue
        brand = binfo["brand"]
        brs = [r for r in records if r["brand"] == brand]
        st = next((a for a in adapter_status if a["brand"] == brand), {})
        brand_reports.append({
            "brand": brand, "status": st.get("status", ADAPTER_REGISTERED_NOT_YET_COLLECTED),
            "discovered_models": len(brs) + sum(1 for a in auto_discovered if a["brand"] == brand),
            "canonical_models": len(brs),
            "catalog_ready": sum(1 for r in brs if r["catalog_status"] == CATALOG_READY),
            "catalog_ready_with_optional_gaps": sum(1 for r in brs if r["catalog_status"] == CATALOG_READY_WITH_OPTIONAL_GAPS),
            "review_required": sum(1 for r in brs if r["catalog_status"] == REVIEW_REQUIRED),
            "auto_discovered": sum(1 for a in auto_discovered if a["brand"] == brand),
            "validated_images": sum(1 for r in brs if r.get("image_status") == "MODEL_IMAGE_VALIDATED"),
            "optional_skus": sum(len(r.get("optional_part_numbers", [])) for r in brs),
            "failures": sum(1 for f in failures if f.get("brand") == brand),
        })

    import_preview = build_import_preview(records)
    inv = evaluate(records, auto_discovered, conflicts, brand_reports, adapter_status, import_preview,
                   prev_validated, offline, did_network)

    # option / colour / storage / sku / primary / gallery rows
    color_rows, storage_rows, option_rows, sku_rows, primary_rows, gallery_rows, review_rows = [], [], [], [], [], [], []
    for r in records:
        cr, sr, orow = build_option_rows(r)
        color_rows += cr
        storage_rows += sr
        option_rows.append(orow)
        sku_rows += build_sku_rows(r)
        if r.get("primary_image"):
            primary_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"], "catalog_status": r["catalog_status"], **r["primary_image"]})
        for g in r.get("gallery", []):
            gallery_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"], **g})
        if r["catalog_status"] == REVIEW_REQUIRED:
            review_rows.append({"brand": r["brand"], "commercial_model": r["commercial_model"],
                                "reason": (r.get("optional_gaps") or ["review"])[0], "image_status": r.get("image_status")})

    counts = {
        "brands_registered": len(BRANDS),
        "brands_collected": sum(1 for a in adapter_status if a["status"] == "ADAPTER_COLLECTED"),
        "brands_pending": sum(1 for a in adapter_status if a["status"] == ADAPTER_REGISTERED_NOT_YET_COLLECTED),
        "canonical_devices": len(records),
        "catalog_ready": sum(1 for r in records if r["catalog_status"] == CATALOG_READY),
        "catalog_ready_with_optional_gaps": sum(1 for r in records if r["catalog_status"] == CATALOG_READY_WITH_OPTIONAL_GAPS),
        "review_required": sum(1 for r in records if r["catalog_status"] == REVIEW_REQUIRED),
        "auto_discovered_candidates": len(auto_discovered),
        "validated_images": sum(1 for r in records if r.get("image_status") == "MODEL_IMAGE_VALIDATED"),
        "optional_sku_count": len(sku_rows), "duplicate_conflicts": len(conflicts),
        "human_approvals": 0, "actual_imports": 0, "invariants_all_passed": inv["all_passed"],
    }
    return {
        "records": records, "auto_discovered": auto_discovered, "adapter_status": adapter_status,
        "brand_reports": brand_reports, "conflicts": conflicts, "provenance": provenance,
        "color_rows": color_rows, "storage_rows": storage_rows, "option_rows": option_rows, "sku_rows": sku_rows,
        "primary_rows": primary_rows, "gallery_rows": gallery_rows, "review_rows": review_rows,
        "import_preview": import_preview, "invariant_report": inv, "attempts": attempts, "failures": failures,
        "report": {"governance": "research candidates only; model-level media; part numbers/storage optional; no Dev DB writes", **counts},
    }
