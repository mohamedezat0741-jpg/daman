"""V6.6 reconciliation engine — merge preserved project evidence + bulk source records into one field-level catalog.

Merge is BY FIELD, not whole-record replacement. Preserved Apple/Samsung/POCO identities and images are carried
forward verbatim and never downgraded by a lower tier. Identity collisions force REVIEW_REQUIRED; specification
conflicts are surfaced (the conflicting field is excluded until review) while the record stays CATALOG_USABLE_WITH_GAPS.
Colours / storage / RAM / model codes / part numbers accumulate as UNION option lists (never conflicts).
"""
from __future__ import annotations

from v66 import evidence_tiers as T
from v66 import field_provenance as FP
from v66 import model_identity as MI
from v66 import option_normalizer as OPT
from v66 import specification_normalizer as SPEC
from v66 import confidence_engine as CONF
from v66 import readiness_engine as R
from v66 import duplicate_detector as DUP
from v66 import brand_coverage as BC
from v66.source_registry import SUPPORTED_BRANDS

_SCALAR_FIELDS = list(FP.IDENTITY_FIELDS) + list(SPEC.CORE_FIELDS)


def _merge_key(brand: str, model: str, variant: str) -> tuple:
    return (brand.strip().lower(), MI.key_slug(brand, model), (variant or "base").strip().lower())


def _preserved_to_v66(rec: dict) -> dict:
    """Convert a V6.3 canonical record into a V6.6 working record (all identity Tier 1, evidence carried verbatim)."""
    brand, model = rec["brand"], rec["commercial_model"]
    variant = rec.get("variant") or MI.extract_variant(model)
    url = rec.get("official_source_url", "")
    prov = {f: FP.make(rec.get(f) if f in rec else "", T.TIER_1, url, "high")
            for f in FP.IDENTITY_FIELDS}
    prov["brand"] = FP.make(brand, T.TIER_1, url, "high")
    prov["commercial_model"] = FP.make(model, T.TIER_1, url, "high")
    prov["variant"] = FP.make(variant, T.TIER_1, url, "high")
    prov["family"] = FP.make(rec.get("family") or MI.extract_family(brand, model), T.TIER_1, url, "high")
    prov["generation"] = FP.make(rec.get("generation") or MI.extract_generation(model), T.TIER_1, url, "high")
    prim = rec.get("primary_image")
    if prim:
        prim = dict(prim)
        prim.setdefault("media_tier", T.TIER_1)
    return {
        "brand": brand, "commercial_model": model, "family": prov["family"]["value"],
        "generation": prov["generation"]["value"], "variant": variant, "region": rec.get("region", "global"),
        "field_provenance": prov, "specifications": {}, "colors_prov": _opt_prov(rec.get("colors"), T.TIER_1, url),
        "storage_prov": _opt_prov(rec.get("storage"), T.TIER_1, url), "ram_prov": {},
        "model_codes_prov": {}, "part_numbers": list(rec.get("optional_part_numbers", [])),
        "media_candidates": [], "primary_image": prim, "gallery": list(rec.get("gallery", [])),
        "source_ids": {"preserved_evidence_v6"}, "tiers": {T.TIER_1}, "review_reasons": [],
        "preserved": True, "provenance_trail": list(rec.get("provenance", [])),
    }


def _opt_prov(values, tier, url) -> dict:
    return {str(v): {"source_tier": tier, "source_url": url} for v in (values or []) if str(v).strip()}


def _source_to_v66(sr: dict) -> dict:
    prov = dict(sr.get("field_provenance", {}))
    return {
        "brand": sr["brand"], "commercial_model": sr["commercial_model"], "family": sr.get("family", ""),
        "generation": sr.get("generation", ""), "variant": sr.get("variant", "base"), "region": sr.get("region", "global"),
        "field_provenance": prov, "specifications": {}, "colors_prov": _opt_prov(sr.get("colors"), sr["source_tier"], sr["source_url"]),
        "storage_prov": _opt_prov(sr.get("storage_options"), sr["source_tier"], sr["source_url"]),
        "ram_prov": _opt_prov(sr.get("ram_options"), sr["source_tier"], sr["source_url"]),
        "model_codes_prov": _opt_prov(sr.get("model_codes"), sr["source_tier"], sr["source_url"]),
        "part_numbers": list(sr.get("part_numbers", [])),
        "media_candidates": list(sr.get("media", [])), "primary_image": None, "gallery": [],
        "source_ids": {sr["source_id"]}, "tiers": {sr["source_tier"]}, "review_reasons": [],
        "preserved": False, "provenance_trail": [{"source_id": sr["source_id"], "source_tier": sr["source_tier"], "source_url": sr["source_url"]}],
    }


def _merge_into(acc: dict, inc: dict, conflicts: list):
    # identity collision check first
    coll = DUP.identity_collision(acc, inc)
    if coll:
        acc.setdefault("review_reasons", []).append("identity_collision:" + coll["field"])
        conflicts.append(coll)
    # field-level provenance merge (identity + scalar specs)
    merged_prov, fconf = FP.merge_record(acc["field_provenance"], inc["field_provenance"], _SCALAR_FIELDS)
    acc["field_provenance"] = merged_prov
    for c in fconf:
        c = dict(c); c["commercial_model"] = acc["commercial_model"]; c["brand"] = acc["brand"]
        conflicts.append(c)
        if c["is_identity"]:
            acc.setdefault("review_reasons", []).append("identity_conflict:" + c["field"])
        else:
            acc.setdefault("excluded_fields", set()).add(c["field"])
    # union option lists (never conflicts)
    for k in ("colors_prov", "storage_prov", "ram_prov", "model_codes_prov"):
        acc[k] = {**inc.get(k, {}), **acc.get(k, {})}
    acc["part_numbers"] = _dedupe_parts(acc.get("part_numbers", []) + inc.get("part_numbers", []))
    acc["media_candidates"] += inc.get("media_candidates", [])
    acc["source_ids"] |= inc.get("source_ids", set())
    acc["tiers"] |= inc.get("tiers", set())
    if inc.get("primary_image") and not acc.get("primary_image"):
        acc["primary_image"] = inc["primary_image"]
    acc["provenance_trail"] += inc.get("provenance_trail", [])
    return acc


def _dedupe_parts(parts: list) -> list:
    seen, out = set(), []
    for p in parts:
        k = (p.get("part_number") if isinstance(p, dict) else str(p))
        if k and k not in seen:
            seen.add(k); out.append(p)
    return out


def _finalize(acc: dict) -> dict:
    prov = acc["field_provenance"]
    excluded = acc.get("excluded_fields", set())
    specs = {}
    for f in SPEC.CORE_FIELDS:
        if f in excluded:
            continue
        pv = prov.get(f)
        if pv and pv.get("value") not in (None, "", [], ()):
            specs[f] = SPEC.normalize_field(f, pv["value"])
    colors = OPT.normalize_colors(list(acc.get("colors_prov", {}).keys()))
    storage = OPT.normalize_storage(list(acc.get("storage_prov", {}).keys()))
    ram = OPT.normalize_ram(list(acc.get("ram_prov", {}).keys()))
    model_codes = sorted(acc.get("model_codes_prov", {}).keys())
    identity_tier = CONF.identity_tier(prov)
    confidence = CONF.record_confidence(prov, len(acc["source_ids"]))
    model = prov["commercial_model"]["value"] if prov.get("commercial_model") else acc["commercial_model"]
    rec = {
        "brand": prov["brand"]["value"] if prov.get("brand") else acc["brand"],
        "commercial_model": model,
        "family": prov.get("family", {}).get("value", acc.get("family", "")),
        "generation": prov.get("generation", {}).get("value", acc.get("generation", "")),
        "variant": prov.get("variant", {}).get("value", acc.get("variant", "base")),
        "region": acc.get("region", "global"),
        "canonical_key": ["V6_6", *_merge_key(acc["brand"], model, acc.get("variant", "base"))],
        "catalog_row_id": MI.identity(acc["brand"], model, acc.get("region", "global"))["catalog_row_id"],
        "specifications": specs, "colors": colors, "storage_options": storage, "ram_options": ram,
        "model_codes": model_codes, "optional_part_numbers": acc.get("part_numbers", []),
        "primary_image": acc.get("primary_image"), "gallery": acc.get("gallery", []),
        "identity_tier": identity_tier, "confidence": confidence, "source_ids": sorted(acc["source_ids"]),
        "evidence_tiers": sorted(acc["tiers"], key=T.rank), "preserved": acc.get("preserved", False),
        "field_provenance": {f: prov[f] for f in prov if prov[f]},
        "review_reasons": sorted(set(acc.get("review_reasons", []))),
        "excluded_fields": sorted(excluded),
        "provenance_trail": acc.get("provenance_trail", []),
    }
    assessed = R.assess(rec)
    rec["readiness"] = assessed["readiness"]
    rec["readiness_reasons"] = assessed["reasons"]
    return rec


def reconcile(v63_records: list, source_records: list) -> dict:
    """Merge preserved evidence + bulk sources into the unified V6.6 catalog. Returns all row collections + reports."""
    conflicts, dup_conflicts = [], []
    acc_by_key: dict = {}

    def ingest(working):
        key = _merge_key(working["brand"], working["commercial_model"], working.get("variant", "base"))
        if key in acc_by_key:
            _merge_into(acc_by_key[key], working, conflicts)
        else:
            acc_by_key[key] = working

    for rec in v63_records:                       # preserved first (Tier 1 anchors)
        ingest(_preserved_to_v66(rec))
    auto_brands = {}
    for sr in source_records:
        if sr["brand"] not in SUPPORTED_BRANDS:
            auto_brands.setdefault(sr["brand"], {"brand": sr["brand"], "status": "AUTO_DISCOVERED_BRAND_CANDIDATE",
                                                 "production_db_approved": False, "seen": 0, "source_tier": sr["source_tier"]})
            auto_brands[sr["brand"]]["seen"] += 1
            continue
        ingest(_source_to_v66(sr))

    records = [_finalize(a) for a in acc_by_key.values()]
    records.sort(key=lambda r: (r["brand"], r["commercial_model"]))

    # emit row collections
    out = {"records": records, "field_conflicts": conflicts, "duplicate_conflicts": dup_conflicts,
           "auto_discovered_brands": list(auto_brands.values())}
    out.update(_row_collections(records))
    out["brand_coverage"] = BC.all_brand_reports(records)
    return out


def _row_collections(records: list) -> dict:
    specs_rows, opt_rows, color_rows, storage_rows, ram_rows, code_rows, part_rows = [], [], [], [], [], [], []
    prim_rows, gallery_rows, prov_rows, identity_only, review_rows, auto_models = [], [], [], [], [], []
    for r in records:
        base = {"brand": r["brand"], "commercial_model": r["commercial_model"]}
        if r["specifications"]:
            specs_rows.append({**base, **r["specifications"]})
        opt_rows.append({**base, "colors": r["colors"], "storage": r["storage_options"], "ram": r["ram_options"]})
        for c in r["colors"]:
            color_rows.append({**base, "color": c})
        for s in r["storage_options"]:
            storage_rows.append({**base, "storage": s})
        for m in r["ram_options"]:
            ram_rows.append({**base, "ram": m})
        for mc in r["model_codes"]:
            code_rows.append({**base, "model_code": mc})
        for p in r["optional_part_numbers"]:
            part_rows.append({**base, **(p if isinstance(p, dict) else {"part_number": p}), "binding": "OPTIONAL_ENRICHMENT"})
        if r.get("primary_image"):
            p = r["primary_image"]
            prim_rows.append({**base, "validation": p.get("validation"), "candidate_class": p.get("candidate_class"),
                              "media_tier": p.get("media_tier"), "image_sha256": p.get("image_sha256"),
                              "asset_url": p.get("asset_url"), "original_path": p.get("original_path"),
                              "dimensions": p.get("dimensions")})
        for g in r.get("gallery", []):
            gallery_rows.append({**base, "candidate_class": g.get("candidate_class"), "media_tier": g.get("media_tier", T.TIER_1), "asset_url": g.get("asset_url")})
        for f, pv in r["field_provenance"].items():
            prov_rows.append({**base, "field": f, "value": _short(pv.get("value")), "source_tier": pv.get("source_tier"),
                              "source_url": pv.get("source_url", ""), "confidence": pv.get("confidence")})
        if r["readiness"] == R.IDENTITY_ONLY:
            identity_only.append({**base, "family": r["family"], "generation": r["generation"], "variant": r["variant"],
                                  "identity_tier": r["identity_tier"], "confidence": r["confidence"]})
        if r["readiness"] == R.REVIEW_REQUIRED:
            review_rows.append({**base, "reasons": r["review_reasons"]})
        if not r["preserved"]:
            auto_models.append({**base, "status": "AUTO_DISCOVERED_CANONICAL_CANDIDATE", "identity_tier": r["identity_tier"],
                                "readiness": r["readiness"], "production_db_approved": False})
    return {"specifications_rows": specs_rows, "option_rows": opt_rows, "color_rows": color_rows,
            "storage_rows": storage_rows, "ram_rows": ram_rows, "model_code_rows": code_rows, "part_rows": part_rows,
            "primary_rows": prim_rows, "gallery_rows": gallery_rows, "provenance_rows": prov_rows,
            "identity_only_rows": identity_only, "review_rows": review_rows, "auto_model_rows": auto_models}


def _short(v):
    if isinstance(v, (list, tuple)):
        return "; ".join(str(x) for x in v)[:200]
    return str(v)[:200]
