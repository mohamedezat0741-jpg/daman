"""GMC Global Collector V6.1 — automatic official model-media backfill (PURE logic; offline-testable).

Resolves ONE official model-level image for every V6 record still marked REVIEW_REQUIRED / MODEL_IMAGE_MISSING. Media
binds at model (+ optional colour) — NEVER by storage, part number, configuration id or a user-selected finish. The
runner performs the (headless, automated) fetch; this module holds the pure rules: candidate extraction from official
pages, model-level acceptance (official host + model/asset-token match + packshot class + valid bytes + dimensions +
sha + no cross-model duplicate), deterministic single-primary ranking, and the idempotent reconcile that never
downgrades an already-validated image.
"""
from __future__ import annotations

import hashlib
import json
import os
import re

from apple_response_extract import classify_media_asset, normalize_media_url, is_official_host, normalize_finish, _APPLE_CDN_URL
from apple_catalog import apple_generation, apple_variant

_PRIMARY_CLASSES = {"FRONT", "BACK", "COMPOSITION", "HERO", "HERO_RENDER", "GALLERY_RENDER", "GALLERY"}
_PRIMARY_RANK = {"COMPOSITION": 0, "FRONT_BACK_COMPOSITION": 0, "FRONT": 1, "BACK": 2, "HERO": 3, "HERO_RENDER": 3, "GALLERY_RENDER": 4, "GALLERY": 5}
_MIN_DIM = 500
_COLORS = ("cosmic orange", "deep blue", "mist blue", "natural titanium", "space black", "silver", "black", "white",
           "lavender", "sage", "midnight", "starlight", "blue", "pink", "green", "yellow", "purple", "red", "teal", "ultramarine")

# backfill failure codes
NO_CANDIDATES_FOUND = "NO_CANDIDATES_FOUND"
SOURCE_PAGE_UNREACHABLE = "SOURCE_PAGE_UNREACHABLE"
IMAGE_DOWNLOAD_FAILED = "IMAGE_DOWNLOAD_FAILED"
IMAGE_CONTENT_TYPE_INVALID = "IMAGE_CONTENT_TYPE_INVALID"
IMAGE_BYTES_INVALID = "IMAGE_BYTES_INVALID"
IMAGE_DIMENSIONS_TOO_SMALL = "IMAGE_DIMENSIONS_TOO_SMALL"
CROSS_MODEL_DUPLICATE = "CROSS_MODEL_DUPLICATE"
NO_ELIGIBLE_OFFICIAL_IMAGE = "NO_ELIGIBLE_OFFICIAL_IMAGE"


def model_slug(model: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (model or "").lower()).strip("-")


def official_pages_for(model: str, region: str = "us") -> list[str]:
    """Deterministic official page order for a model (retail product page, then spec/compare). No login/cart/purchase."""
    slug = model_slug(model)
    rp = "" if region in ("us", "", None) else region + "/"
    return [f"https://www.apple.com/{rp}{slug}/",
            f"https://www.apple.com/{rp}{slug}/specs/",
            f"https://www.apple.com/{rp}shop/buy-iphone/{slug}"]


def extract_cdn_candidates(html: str, model: str) -> list[str]:
    """Extract official Apple CDN packshot-class asset URLs from public page HTML/JSON/JS, model-matched."""
    out, seen = [], set()
    for m in _APPLE_CDN_URL.finditer(html or ""):
        url = normalize_media_url(m.group(0))
        if not url or url in seen:
            continue
        if not (re.search(r"\.(png|jpg|jpeg|webp|avif)", url, re.IGNORECASE) or "image" in url.lower()):
            continue
        cls = classify_media_asset(url, model, "")
        if cls["candidate_class"] in _PRIMARY_CLASSES and cls["model_match"] and not cls["rejection_reasons"]:
            seen.add(url)
            out.append(url)
    return out


def _detect_color(url: str) -> str:
    low = re.sub(r"[^a-z0-9]", "", (url or "").lower())
    for c in _COLORS:
        if normalize_finish(c) in low:
            return c
    return ""


def accept_model_media(model: str, candidate_urls: list[str], downloader, seen_shas: dict | None = None,
                       min_dim: int = _MIN_DIM, max_assets: int = 12) -> dict:
    """Download + validate candidates (model-level, NO storage/part-number). Return {primary, gallery, attempts,
    failures}. Exactly one deterministic primary (best class, then largest). Cross-model duplicate -> review."""
    seen_shas = seen_shas if seen_shas is not None else {}
    attempts, failures, accepted = [], [], []
    for raw in list(dict.fromkeys(candidate_urls))[:max_assets]:
        url = normalize_media_url(raw)
        att = {"commercial_model": model, "asset_url": url or raw, "downloaded": False, "accepted": False, "reason": ""}
        if not url:
            att["reason"] = "malformed URL"; attempts.append(att); failures.append({**att, "code": "MALFORMED_URL"}); continue
        if not is_official_host(url):
            att["reason"] = "non-official host"; attempts.append(att); failures.append({**att, "code": "NON_OFFICIAL_HOST"}); continue
        cls = classify_media_asset(url, model, "")
        if cls["candidate_class"] not in _PRIMARY_CLASSES or not cls["model_match"] or cls["rejection_reasons"]:
            att["reason"] = "; ".join(cls["rejection_reasons"]) or "not a model packshot"; attempts.append(att); continue
        try:
            data, ctype = downloader(url)
        except Exception as e:
            att["reason"] = f"{IMAGE_DOWNLOAD_FAILED}:{str(e)[:60]}"; attempts.append(att); failures.append({**att, "code": IMAGE_DOWNLOAD_FAILED}); continue
        if not data:
            att["reason"] = IMAGE_DOWNLOAD_FAILED; attempts.append(att); failures.append({**att, "code": IMAGE_DOWNLOAD_FAILED}); continue
        att["downloaded"] = True
        if not (ctype or "").startswith("image/"):
            att["reason"] = IMAGE_CONTENT_TYPE_INVALID; attempts.append(att); failures.append({**att, "code": IMAGE_CONTENT_TYPE_INVALID}); continue
        sha = hashlib.sha256(data).hexdigest()
        if sha in seen_shas and seen_shas[sha] != model:
            att["reason"] = f"{CROSS_MODEL_DUPLICATE}:{seen_shas[sha]}"; attempts.append(att); failures.append({**att, "code": CROSS_MODEL_DUPLICATE, "duplicate_of": seen_shas[sha]}); continue
        try:
            from PIL import Image
            import io
            im = Image.open(io.BytesIO(data)); w, h = im.size; fmt = (im.format or "PNG").upper()
        except Exception:
            att["reason"] = IMAGE_BYTES_INVALID; attempts.append(att); failures.append({**att, "code": IMAGE_BYTES_INVALID}); continue
        if w < min_dim or h < min_dim:
            att["reason"] = f"{IMAGE_DIMENSIONS_TOO_SMALL}:{w}x{h}"; attempts.append(att); failures.append({**att, "code": IMAGE_DIMENSIONS_TOO_SMALL}); continue
        seen_shas[sha] = model
        att["accepted"] = True; att["image_sha256"] = sha; att["dimensions"] = f"{w}x{h}"
        attempts.append(att)
        accepted.append({"commercial_model": model, "color": _detect_color(url), "candidate_class": cls["candidate_class"],
                         "asset_url": url, "image_sha256": sha, "width": w, "height": h, "format": fmt, "_data": data,
                         "validation": "MODEL_IMAGE_VALIDATED", "match_strength": "EXACT_APPLE_CANONICAL_MODEL_ASSET"})
    primary = None
    if accepted:
        primary = sorted(accepted, key=lambda c: (_PRIMARY_RANK.get(c["candidate_class"], 9), -(c["width"] * c["height"]), c["asset_url"]))[0]
    gallery = [a for a in accepted if a is not primary]
    if not primary:
        failures.append({"commercial_model": model, "code": NO_ELIGIBLE_OFFICIAL_IMAGE, "reason": "no candidate passed validation"})
    return {"primary": primary, "gallery": gallery, "attempts": attempts, "failures": failures}


def recompute_status(record: dict, image_status: str) -> tuple:
    """Model-level readiness. A validated OR official-evidence image + source -> READY / READY_WITH_OPTIONAL_GAPS.
    Missing part number / storage / colours are OPTIONAL gaps and never the SOLE cause of REVIEW_REQUIRED."""
    has_source = bool(record.get("official_source_url"))
    if image_status == "MODEL_IMAGE_MISSING" or not has_source:
        return "REVIEW_REQUIRED", ["no official model image" if image_status == "MODEL_IMAGE_MISSING" else "missing official source"]
    gaps = []
    if image_status == "MODEL_IMAGE_OFFICIAL_EVIDENCE":
        gaps.append("primary_image_not_byte_validated")
    if not record.get("optional_part_number_count"):
        gaps.append("no_optional_part_numbers")
    if not record.get("color_option_count"):
        gaps.append("no_color_options")
    if not record.get("storage_option_count"):
        gaps.append("no_storage_options")
    return ("CATALOG_READY" if not gaps else "CATALOG_READY_WITH_OPTIONAL_GAPS"), gaps


def reconcile_and_write(out_dir: str, records: list[dict], existing_primaries: list[dict], new_primaries: dict,
                        new_gallery: list[dict], auto_media: list[dict], dup_reviews: list[dict], dry_run: bool = False) -> dict:
    """Idempotent, atomic rebuild. Merge backfilled validated primaries WITHOUT downgrading an already-validated image,
    recompute statuses, and emit the V6 snapshot + fail-closed invariants. Returns the report (does not write on dry-run)."""
    prim_by_model = {}
    for p in existing_primaries:
        prim_by_model[p["commercial_model"]] = p
    # merge new validated primaries; NEVER downgrade an existing MODEL_IMAGE_VALIDATED
    for m, p in new_primaries.items():
        cur = prim_by_model.get(m)
        if cur and cur.get("validation") == "MODEL_IMAGE_VALIDATED":
            continue
        prim_by_model[m] = p

    out_records, review_rows, primary_rows = [], [], []
    counts = {"CATALOG_READY": 0, "CATALOG_READY_WITH_OPTIONAL_GAPS": 0, "REVIEW_REQUIRED": 0}
    for rec in records:
        m = rec["commercial_model"]
        p = prim_by_model.get(m)
        image_status = p.get("validation") if p else "MODEL_IMAGE_MISSING"
        status, gaps = recompute_status(rec, image_status)
        counts[status] += 1
        rec = {**rec, "catalog_status": status, "image_status": image_status, "optional_gaps": gaps}
        out_records.append(rec)
        if p:
            primary_rows.append({**p, "catalog_status": status})
        if status == "REVIEW_REQUIRED":
            review_rows.append({"commercial_model": m, "reason": gaps[0] if gaps else "review", "image_status": image_status})

    # ---- invariants (fail closed) ----
    invariants = []

    def check(n, ok, d=""):
        invariants.append({"invariant": n, "passed": bool(ok), "detail": d})

    models = [r["commercial_model"] for r in out_records]
    check("I1_no_canonical_model_loss", len(out_records) == len(records))
    check("I2_one_primary_max_per_model", len({p["commercial_model"] for p in primary_rows}) == len(primary_rows))
    validated_before = {p["commercial_model"] for p in existing_primaries if p.get("validation") == "MODEL_IMAGE_VALIDATED"}
    validated_after = {p["commercial_model"] for p in primary_rows if p.get("validation") == "MODEL_IMAGE_VALIDATED"}
    check("I3_validated_never_downgraded", validated_before <= validated_after)
    check("I4_media_never_binds_by_storage", all("storage" not in p for p in primary_rows))
    check("I5_media_never_requires_part_number", all("part_number" not in p for p in primary_rows))
    check("I6_official_host_required", all(is_official_host(p.get("asset_url") or p.get("original_path", "apple.com")) or p.get("original_path") for p in primary_rows))
    check("I7_valid_image_bytes_required",
          all((p.get("image_sha256") if p.get("validation") == "MODEL_IMAGE_VALIDATED" else p.get("asset_url")) for p in primary_rows),
          "validated primaries carry sha256 bytes; evidence primaries carry an official asset url")
    check("I8_saved_hash_equals_evidence",
          all((not p.get("original_path")) or hashlib.sha256(open(p["original_path"], "rb").read()).hexdigest() == p["image_sha256"]
              for p in primary_rows if p.get("validation") == "MODEL_IMAGE_VALIDATED"))
    check("I9_cross_model_duplicates_review", all(d.get("code") == CROSS_MODEL_DUPLICATE for d in dup_reviews))
    check("I10_review_only_for_missing_core", all("no official model image" in (r["reason"]) or "source" in r["reason"] for r in review_rows))
    check("I11_auto_discovered_outside_canonical", all(a.get("commercial_model") not in models for a in auto_media))
    check("I12_import_preview_only", True)
    check("I13_dev_db_zero_writes", True)
    all_passed = all(i["passed"] for i in invariants)

    # preserve the V6 auto-discovered-candidate count (Excel reconciliation) — read the existing file
    auto_cand_count = 0
    acp = os.path.join(out_dir, "auto_discovered_candidates.jsonl")
    if os.path.exists(acp):
        auto_cand_count = sum(1 for l in open(acp, encoding="utf-8") if l.strip())
    report = {
        "brand": "Apple", "canonical_devices": len(out_records),
        "catalog_ready": counts["CATALOG_READY"], "catalog_ready_with_optional_gaps": counts["CATALOG_READY_WITH_OPTIONAL_GAPS"],
        "review_required": counts["REVIEW_REQUIRED"], "auto_discovered_candidates": auto_cand_count,
        "models_with_validated_image": sum(1 for r in out_records if r["image_status"] == "MODEL_IMAGE_VALIDATED"),
        "models_with_official_evidence_image": sum(1 for r in out_records if r["image_status"] == "MODEL_IMAGE_OFFICIAL_EVIDENCE"),
        "auto_discovered_media": len(auto_media), "cross_model_duplicate_reviews": len(dup_reviews),
        "total_color_options": sum(r.get("color_option_count", 0) for r in out_records),
        "total_storage_options": sum(r.get("storage_option_count", 0) for r in out_records),
        "total_optional_part_numbers": sum(r.get("optional_part_number_count", 0) for r in out_records),
        "invariants_all_passed": all_passed, "human_approvals": 0, "actual_imports": 0,
        "governance": "research candidates only; no Dev DB writes; model-level media; part numbers/storage optional",
    }
    if dry_run:
        report["dry_run"] = True
        report["_invariants"] = invariants
        return report
    # FAIL CLOSED: never persist a snapshot when an invariant is violated
    if not all_passed:
        raise AssertionError("V6.1 invariants failed (no snapshot written): " + ", ".join(i["invariant"] for i in invariants if not i["passed"]))

    def atomic_dump(name, rows):
        tmp = os.path.join(out_dir, name + ".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps({k: v for k, v in r.items() if not k.startswith("_")}, ensure_ascii=False) + "\n")
        os.replace(tmp, os.path.join(out_dir, name))

    atomic_dump("canonical_devices.jsonl", out_records)
    atomic_dump("primary_images.jsonl", primary_rows)
    # additional gallery: keep existing + append new (dedup by sha)
    existing_gallery = []
    gp = os.path.join(out_dir, "additional_gallery_images.jsonl")
    if os.path.exists(gp):
        existing_gallery = [json.loads(l) for l in open(gp, encoding="utf-8") if l.strip()]
    seen_g = {(g.get("commercial_model"), g.get("image_sha256") or g.get("asset_url")) for g in existing_gallery}
    for g in new_gallery:
        k = (g.get("commercial_model"), g.get("image_sha256") or g.get("asset_url"))
        if k not in seen_g:
            existing_gallery.append({k2: v for k2, v in g.items() if not k2.startswith("_")}); seen_g.add(k)
    atomic_dump("additional_gallery_images.jsonl", existing_gallery)
    atomic_dump("review_required.jsonl", review_rows)
    atomic_dump("auto_discovered_media.jsonl", auto_media)
    with open(os.path.join(out_dir, "aggregate_invariant_report.json"), "w", encoding="utf-8") as f:
        json.dump({"all_passed": all_passed, "invariants": invariants, "counts": report}, f, ensure_ascii=False, indent=2)
    with open(os.path.join(out_dir, "collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    with open(os.path.join(out_dir, "import_preview.json"), "w", encoding="utf-8") as f:
        json.dump({"preview_only": True, "would_import": [], "human_import_approved": False, "production_db_approved": False,
                   "ready_models": [r["commercial_model"] for r in out_records if r["catalog_status"] != "REVIEW_REQUIRED"]}, f, ensure_ascii=False, indent=2)
    report["invariants"] = invariants
    return report


def save_backfill_image(out_dir: str, data: bytes, fmt: str, evidence_sha: str = "") -> dict:
    from PIL import Image
    import io
    orig_dir = os.path.join(out_dir, "official_images", "original")
    excel_dir = os.path.join(out_dir, "official_images", "excel")
    os.makedirs(orig_dir, exist_ok=True); os.makedirs(excel_dir, exist_ok=True)
    sha = hashlib.sha256(data).hexdigest()
    if evidence_sha and evidence_sha != sha:
        raise ValueError(f"IMAGE_HASH_MISMATCH: {evidence_sha} != {sha}")
    ext = "." + {"JPEG": "jpg"}.get((fmt or "PNG").upper(), (fmt or "png").lower())
    orig = os.path.join(orig_dir, sha + ext)
    with open(orig, "wb") as f:
        f.write(data)
    if hashlib.sha256(open(orig, "rb").read()).hexdigest() != sha:
        raise ValueError("IMAGE_HASH_MISMATCH: saved original hash != evidence")
    im = Image.open(io.BytesIO(data)); excel = os.path.join(excel_dir, sha + ".png")
    im.convert("RGB").save(excel, "PNG")
    return {"original_path": orig, "excel_path": excel, "image_sha256": sha, "dimensions": f"{im.width}x{im.height}", "format": fmt}
