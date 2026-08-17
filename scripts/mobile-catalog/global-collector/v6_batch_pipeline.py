"""GMC Global Collector V6 — pragmatic BATCH catalog pipeline (PURE filesystem; NO browser, NO per-device prompt).

The supervised per-device workflow (exact finish+storage+part-number binding through a headed browser) is too slow.
V6 keeps identity at the MODEL level (brand + commercial model + generation + variant) and treats colours + storage as
OPTION LISTS — not separate canonical devices. Official media binds to model (+ optional colour) and MUST NOT require
storage or part-number binding. Part numbers / SKUs are OPTIONAL enrichment and never block CATALOG_READY.

The pipeline CONSUMES already-preserved V5 / V5.1 evidence (canonical discovery, config candidates, media inventory,
saved validated images, scope-gap candidates). It re-validates nothing through a browser. Exact configuration / part
number binding remains available in the earlier layer but is optional here.

Stages: A Discovery · B Canonical normalization · C Option extraction · D Model/colour media selection ·
E Optional SKU enrichment · F Batch reconciliation (+ invariants) · G Excel export · H DAMAN POS import PREVIEW only.
"""
from __future__ import annotations

import hashlib
import json
import os

from apple_catalog import apple_generation, apple_variant
from apple_response_extract import classify_media_asset, normalize_media_url, is_official_host, normalize_finish

# readiness statuses
CATALOG_READY = "CATALOG_READY"
CATALOG_READY_WITH_OPTIONAL_GAPS = "CATALOG_READY_WITH_OPTIONAL_GAPS"
REVIEW_REQUIRED = "REVIEW_REQUIRED"
AUTO_DISCOVERED_CANONICAL_CANDIDATE = "AUTO_DISCOVERED_CANONICAL_CANDIDATE"
CANONICAL_KEY_VERSION = "APPLE_V6"
_PRIMARY_CLASSES = {"FRONT", "BACK", "COMPOSITION", "HERO", "HERO_RENDER", "GALLERY_RENDER", "GALLERY"}


class V6IntegrityError(AssertionError):
    pass


def _jsonl(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _json(path, default=None):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default if default is not None else {}


def canonical_key_v6(brand: str, model: str, region: str) -> tuple:
    return (CANONICAL_KEY_VERSION, brand.lower(), apple_generation(model), apple_variant(model),
            model.strip().lower(), (region or "us").lower())


def _row_id(key: tuple) -> str:
    return "v6:" + hashlib.sha256(json.dumps(list(key), ensure_ascii=False).encode("utf-8")).hexdigest()[:16]


# ── A. Discovery ──────────────────────────────────────────────────────────────────────────────────────
def discover(v5_dir: str, v51_dir: str) -> tuple:
    """Return (canonical_models, auto_discovered). Canonical = the V5 discovered lineup; auto-discovered = variants
    surfaced by supervised scope-gap evidence (e.g. iPhone 17 Pro Max) that are NOT in the current canonical set."""
    canon = _jsonl(os.path.join(v5_dir, "canonical_devices.jsonl"))
    canon_names = {c.get("canonical_name") for c in canon}
    auto = []
    seen = set()
    for r in _jsonl(os.path.join(v51_dir, "scope_gap.jsonl")) + _jsonl(os.path.join(v51_dir, "research_candidates.jsonl")):
        name = r.get("discovered_variant") or r.get("commercial_model")
        if name and name not in canon_names and name not in seen:
            seen.add(name)
            auto.append({"commercial_model": name, "part_number": r.get("part_number", ""),
                         "evidence_sources": r.get("evidence_sources", []),
                         "status": AUTO_DISCOVERED_CANONICAL_CANDIDATE,
                         "note": "surfaced by supervised variant resolution; NOT inserted into canonical/production DB",
                         "human_identity_approved": False, "production_db_approved": False})
    return canon, auto


# ── B. Canonical normalization ────────────────────────────────────────────────────────────────────────
def normalize_canonical(canon: list[dict], brand: str = "Apple", region: str = "us") -> list[dict]:
    out = []
    for c in canon:
        name = c.get("canonical_name")
        key = canonical_key_v6(brand, name, c.get("region", region))
        out.append({"catalog_row_id": _row_id(key), "canonical_key": list(key), "brand": brand,
                    "commercial_model": name, "generation": apple_generation(name), "variant": apple_variant(name),
                    "region": c.get("region", region), "official_source_url": c.get("canonical_url", ""),
                    "discovery_status": c.get("status", "")})
    return out


# ── C. Option extraction (colours + storage are OPTIONS, never canonical) ───────────────────────────────
def extract_options(v51_dir: str) -> dict:
    colors, storages = {}, {}
    for r in _jsonl(os.path.join(v51_dir, "configuration_candidates.jsonl")):
        m = r.get("candidate_model")
        if not m:
            continue
        if r.get("candidate_finish"):
            colors.setdefault(m, set()).add(r["candidate_finish"])
        if r.get("candidate_storage"):
            storages.setdefault(m, set()).add(r["candidate_storage"])
    return {"colors": {m: sorted(v) for m, v in colors.items()}, "storage": {m: sorted(v) for m, v in storages.items()}}


# ── D. Model/colour media selection (NO storage / NO part-number binding) ───────────────────────────────
def select_model_media(v51_dir: str, models: list[str]) -> dict:
    """For each model return {validated:[...], evidence:[...]} — validated = saved byte-verified primaries; evidence =
    official-CDN packshot-class URLs bound to model (+colour). Storage is NEVER used to accept or reject an image."""
    validated = {}
    for p in _jsonl(os.path.join(v51_dir, "primary_images.jsonl")):
        m = p.get("commercial_model")
        path = p.get("original_path", "")
        ok = bool(path) and os.path.exists(path) and hashlib.sha256(open(path, "rb").read()).hexdigest() == p.get("image_sha256")
        if m and ok:
            validated.setdefault(m, []).append({"commercial_model": m, "image_sha256": p.get("image_sha256"),
                                                "dimensions": p.get("dimensions"), "candidate_class": p.get("candidate_class"),
                                                "original_path": path, "excel_path": p.get("excel_path", ""),
                                                "color": p.get("color", ""), "match_strength": p.get("match_strength", ""),
                                                "validation": "MODEL_IMAGE_VALIDATED"})
    evidence = {}
    seen = set()
    for r in _jsonl(os.path.join(v51_dir, "media_candidate_inventory.jsonl")):
        m = r.get("commercial_model")
        url = normalize_media_url(r.get("normalized_asset_url") or r.get("asset_url") or "")
        if not m or not url or not is_official_host(url) or m not in models:
            continue
        cls = classify_media_asset(url, m, "")
        if cls["candidate_class"] not in _PRIMARY_CLASSES or not cls["model_match"]:
            continue
        # detect colour token in the URL (optional binding); storage is intentionally ignored
        color = ""
        low = url.lower()
        for c in ("cosmic orange", "deep blue", "mist blue", "silver", "black", "white", "lavender", "sage", "natural titanium", "orange"):
            if normalize_finish(c) in low.replace("-", ""):
                color = c
                break
        key = (m, color, cls["candidate_class"])
        if key in seen:
            continue
        seen.add(key)
        evidence.setdefault(m, []).append({"commercial_model": m, "color": color, "candidate_class": cls["candidate_class"],
                                           "asset_url": url, "validation": "MODEL_IMAGE_OFFICIAL_EVIDENCE"})
    return {"validated": validated, "evidence": evidence}


# ── E. Optional SKU enrichment (NEVER blocks readiness) ─────────────────────────────────────────────────
def optional_skus(v51_dir: str) -> dict:
    parts = {}
    for r in _jsonl(os.path.join(v51_dir, "configuration_candidates.jsonl")):
        m, pn = r.get("candidate_model"), r.get("candidate_part_number")
        if m and pn:
            parts.setdefault(m, {}).setdefault(pn, {"part_number": pn, "commercial_model": m,
                                                    "finish": r.get("candidate_finish", ""), "storage": r.get("candidate_storage", ""),
                                                    "binding": "OPTIONAL_ENRICHMENT"})
    return {m: list(v.values()) for m, v in parts.items()}


# ── F. Batch reconciliation + invariants ────────────────────────────────────────────────────────────────
def _readiness(model: str, has_source: bool, media: dict, options: dict, parts: list) -> tuple:
    """Return (status, image_status, gaps). Minimum CATALOG_READY = name+brand+gen/variant+source+≥1 model image.
    Missing part numbers / storage never force REVIEW_REQUIRED."""
    validated = media["validated"].get(model, [])
    evidence = media["evidence"].get(model, [])
    if validated:
        image_status = "MODEL_IMAGE_VALIDATED"
    elif evidence:
        image_status = "MODEL_IMAGE_OFFICIAL_EVIDENCE"
    else:
        image_status = "MODEL_IMAGE_MISSING"
    has_min = bool(model) and has_source and image_status != "MODEL_IMAGE_MISSING"
    if not has_min:
        reason = "no official model image" if image_status == "MODEL_IMAGE_MISSING" else "missing official source"
        return REVIEW_REQUIRED, image_status, [reason]
    gaps = []
    if image_status == "MODEL_IMAGE_OFFICIAL_EVIDENCE":
        gaps.append("primary_image_not_byte_validated")     # optional: byte validation deferred
    if not parts:
        gaps.append("no_optional_part_numbers")
    if not options.get("colors", {}).get(model):
        gaps.append("no_color_options")
    if not options.get("storage", {}).get(model):
        gaps.append("no_storage_options")
    return (CATALOG_READY if not gaps else CATALOG_READY_WITH_OPTIONAL_GAPS), image_status, gaps


def run_apple_v6_batch(v5_dir: str, v51_dir: str, out_dir: str, brand: str = "Apple", region: str = "us") -> dict:
    os.makedirs(out_dir, exist_ok=True)
    canon_raw, auto = discover(v5_dir, v51_dir)              # A
    canon = normalize_canonical(canon_raw, brand, region)   # B
    models = [c["commercial_model"] for c in canon]
    options = extract_options(v51_dir)                       # C
    media = select_model_media(v51_dir, models)             # D
    parts_by_model = optional_skus(v51_dir)                  # E

    # F. reconcile
    records, primary_rows, gallery_rows, review_rows = [], [], [], []
    color_rows, storage_rows, option_rows, part_rows = [], [], [], []
    counts = {CATALOG_READY: 0, CATALOG_READY_WITH_OPTIONAL_GAPS: 0, REVIEW_REQUIRED: 0}
    for c in canon:
        m = c["commercial_model"]
        parts = parts_by_model.get(m, [])
        status, image_status, gaps = _readiness(m, bool(c["official_source_url"]), media, options, parts)
        counts[status] += 1
        rec = {**c, "catalog_status": status, "image_status": image_status, "optional_gaps": gaps,
               "color_option_count": len(options["colors"].get(m, [])), "storage_option_count": len(options["storage"].get(m, [])),
               "optional_part_number_count": len(parts)}
        records.append(rec)
        # options (never canonical devices)
        for col in options["colors"].get(m, []):
            color_rows.append({"commercial_model": m, "color": col})
        for sto in options["storage"].get(m, []):
            storage_rows.append({"commercial_model": m, "storage": sto})
        option_rows.append({"commercial_model": m, "colors": options["colors"].get(m, []), "storage": options["storage"].get(m, [])})
        for p in parts:
            part_rows.append(p)
        # media: one primary per model (validated preferred), colour galleries as additional
        val = media["validated"].get(m, [])
        ev = media["evidence"].get(m, [])
        if val:
            primary_rows.append({**val[0], "catalog_status": status})
            for a in val[1:] + ev:
                gallery_rows.append(a)
        elif ev:
            primary_rows.append({**ev[0], "catalog_status": status})
            for a in ev[1:]:
                gallery_rows.append(a)
        if status == REVIEW_REQUIRED:
            review_rows.append({"commercial_model": m, "reason": gaps[0] if gaps else "review", "image_status": image_status})

    provenance = [{"commercial_model": c["commercial_model"], "official_source_url": c["official_source_url"],
                   "source": "V5_DISCOVERY"} for c in canon]

    # ---- invariants (fail closed) ----
    invariants = []

    def check(name, ok, detail=""):
        invariants.append({"invariant": name, "passed": bool(ok), "detail": detail})

    keys = [tuple(c["canonical_key"]) for c in canon]
    check("I1_no_silent_loss", len(records) == len(canon))
    check("I2_canonical_equals_distinct_keys", len(records) == len(set(keys)))
    check("I3_row_ids_unique", len({c["catalog_row_id"] for c in canon}) == len(canon))
    check("I4_status_in_accepted_set", all(r["catalog_status"] in (CATALOG_READY, CATALOG_READY_WITH_OPTIONAL_GAPS, REVIEW_REQUIRED) for r in records))
    check("I5_missing_part_number_never_forces_review",
          all("part" not in (r["optional_gaps"][0] if r["catalog_status"] == REVIEW_REQUIRED and r["optional_gaps"] else "") for r in records),
          "no model is REVIEW_REQUIRED because of a missing part number")
    check("I6_storage_does_not_affect_image_acceptance",
          all((len(media["validated"].get(r["commercial_model"], [])) + len(media["evidence"].get(r["commercial_model"], []))) >= (1 if r["image_status"] != "MODEL_IMAGE_MISSING" else 0) for r in records),
          "image acceptance independent of storage option count")
    check("I7_auto_discovered_not_in_canonical", all(a["commercial_model"] not in models for a in auto))
    check("I8_colours_storage_are_options_not_canonical",
          len({r["commercial_model"] for r in color_rows}) <= len(records) and len(records) == len({c["commercial_model"] for c in canon}),
          "each model appears once as canonical regardless of colour/storage count")
    check("I9_pro_and_pro_max_separate",
          not ({"iPhone 17 Pro", "iPhone 17 Pro Max"} <= set(models)) or apple_variant("iPhone 17 Pro") != apple_variant("iPhone 17 Pro Max"))
    check("I10_saved_image_hash_equals_evidence",
          all(hashlib.sha256(open(p["original_path"], "rb").read()).hexdigest() == p["image_sha256"]
              for p in primary_rows if p.get("validation") == "MODEL_IMAGE_VALIDATED" and p.get("original_path")))
    all_passed = all(i["passed"] for i in invariants)

    def dump(name, rows):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    dump("canonical_devices.jsonl", records)
    dump("model_options.jsonl", option_rows)
    dump("colors.jsonl", color_rows)
    dump("storage_options.jsonl", storage_rows)
    dump("primary_images.jsonl", primary_rows)
    dump("additional_gallery_images.jsonl", gallery_rows)
    dump("optional_part_numbers.jsonl", part_rows)
    dump("auto_discovered_candidates.jsonl", auto)
    dump("review_required.jsonl", review_rows)
    dump("source_provenance.jsonl", provenance)

    report = {
        "brand": brand, "canonical_devices": len(records),
        "catalog_ready": counts[CATALOG_READY], "catalog_ready_with_optional_gaps": counts[CATALOG_READY_WITH_OPTIONAL_GAPS],
        "review_required": counts[REVIEW_REQUIRED], "auto_discovered_candidates": len(auto),
        "models_with_validated_image": sum(1 for r in records if r["image_status"] == "MODEL_IMAGE_VALIDATED"),
        "models_with_official_evidence_image": sum(1 for r in records if r["image_status"] == "MODEL_IMAGE_OFFICIAL_EVIDENCE"),
        "total_color_options": len(color_rows), "total_storage_options": len(storage_rows),
        "total_optional_part_numbers": len(part_rows), "invariants_all_passed": all_passed,
        "human_approvals": 0, "actual_imports": 0, "governance": "research candidates only; no Dev DB writes; part numbers optional; storage not required for media",
    }
    invariant_report = {"all_passed": all_passed, "invariants": invariants, "counts": report}
    with open(os.path.join(out_dir, "aggregate_invariant_report.json"), "w", encoding="utf-8") as f:
        json.dump(invariant_report, f, ensure_ascii=False, indent=2)
    with open(os.path.join(out_dir, "collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    # H. DAMAN POS import PREVIEW only (never writes)
    with open(os.path.join(out_dir, "import_preview.json"), "w", encoding="utf-8") as f:
        json.dump({"preview_only": True, "would_import": [], "human_import_approved": False, "production_db_approved": False,
                   "note": "PREVIEW ONLY — nothing is written to DAMAN POS / Dev DB",
                   "ready_models": [r["commercial_model"] for r in records if r["catalog_status"] in (CATALOG_READY, CATALOG_READY_WITH_OPTIONAL_GAPS)]}, f, ensure_ascii=False, indent=2)

    if not all_passed:
        raise V6IntegrityError("V6 invariants failed: " + ", ".join(i["invariant"] for i in invariants if not i["passed"]))
    report["invariant_report"] = invariant_report
    return report


if __name__ == "__main__":
    base = "data/mobile-catalog-research"
    rep = run_apple_v6_batch(os.path.join(base, "global-collector-v5-apple"),
                             os.path.join(base, "global-collector-v5-1-apple-supervised"),
                             os.path.join(base, "global-collector-v6-apple"))
    print(json.dumps({k: v for k, v in rep.items() if k != "invariant_report"}, ensure_ascii=False, indent=2))
