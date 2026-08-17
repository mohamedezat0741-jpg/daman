"""V6.7 bulk-enrichment core — aggregate preserved evidence + internal seed + external feeds into one corroboration-
aware, field-level catalog, then classify trust + readiness.

Inputs are normalized V6.6-shaped source records tagged with source_tier + source_id:
  * preserved evidence  -> Tier 1 (source_id 'preserved_evidence_v6'), carrying its primary image / options.
  * internal seed       -> TIER_4_INTERNAL_SEED_IDENTITY (source_id 'internal_seed_v66').
  * external feeds       -> Tier 1/2/3 per validated manifest declaration.
Records are grouped by canonical identity (brand + model-slug + material/network variant), merged by field, and each
group is scored for corroboration + conflicts, then assigned a trust state and final readiness.
"""
from __future__ import annotations

from v66 import evidence_tiers as T
from v66 import field_provenance as FP
from v66 import model_identity as MI
from v66 import option_normalizer as OPT
from v66 import specification_normalizer as SPEC
from v66 import source_adapter as SA
from v66.source_registry import SUPPORTED_BRANDS
from v67 import field_merge_engine as FM
from v67 import corroboration_engine as CORR
from v67 import trust_state_engine as TS
from v67 import conflict_engine as CE
from v67 import readiness_engine as R


def merge_key(brand: str, model: str, variant: str) -> tuple:
    return (brand.strip().lower(), MI.key_slug(brand, model), (variant or "base").strip().lower())


def preserved_source_record(rec: dict) -> dict:
    """Convert a V6.3 canonical record into a Tier-1 preserved source record."""
    brand, model = rec["brand"], rec["commercial_model"]
    variant = rec.get("variant") or MI.extract_variant(model)
    url = rec.get("official_source_url", "")
    prov = {}
    for f in FP.IDENTITY_FIELDS:
        val = rec.get(f) if rec.get(f) else {"family": MI.extract_family(brand, model), "generation": MI.extract_generation(model), "variant": variant}.get(f, rec.get(f, ""))
        prov[f] = FP.make(val if val else (model if f == "commercial_model" else (brand if f == "brand" else "")), T.TIER_1, url, "high")
    prov["commercial_model"] = FP.make(model, T.TIER_1, url, "high")
    prov["brand"] = FP.make(brand, T.TIER_1, url, "high")
    prov["variant"] = FP.make(variant, T.TIER_1, url, "high")
    prim = rec.get("primary_image")
    if prim:
        prim = dict(prim); prim.setdefault("media_tier", T.TIER_1)
    return {
        "source_id": "preserved_evidence_v6", "source_type": "PRESERVED_PROJECT_EVIDENCE", "source_tier": T.TIER_1,
        "brand": brand, "commercial_model": model, "family": prov["family"]["value"],
        "generation": prov["generation"]["value"], "variant": variant, "region": rec.get("region", "global"),
        "field_provenance": prov, "colors": rec.get("colors", []), "storage_options": rec.get("storage", []),
        "ram_options": [], "model_codes": [], "part_numbers": list(rec.get("optional_part_numbers", [])),
        "primary_image": prim, "media": [],
    }


def seed_source_record(brand: str, model: str, region: str = "global") -> dict | None:
    """Wrap an internal V6.6 seed identity as a TIER_4_INTERNAL_SEED_IDENTITY source record."""
    return SA.normalize_record("internal_seed_v66", "STRUCTURED_IDENTITY_SEED", T.TIER_4_SEED,
                               "", "internal-seed://v66", {"brand": brand, "commercial_model": model}, region)


def aggregate(source_records: list, seen_shas: dict | None = None) -> dict:
    """Group -> field-merge -> corroborate -> conflict -> trust -> readiness. Returns records + collections."""
    seen_shas = seen_shas if seen_shas is not None else {}
    groups: dict = {}
    for r in source_records:
        if r["brand"] not in SUPPORTED_BRANDS:
            continue  # unknown brands handled by caller as candidates
        groups.setdefault(merge_key(r["brand"], r["commercial_model"], r.get("variant", "base")), []).append(r)

    records, corr_rows, trust_rows = [], [], []
    field_conflicts, identity_conflicts, dup_conflicts = [], [], []

    for key, recs in sorted(groups.items()):
        merged = FM.merge_group(recs)
        prov = merged["provenance"]
        brand = prov["brand"]["value"]
        model = prov["commercial_model"]["value"]
        variant = prov.get("variant", {}).get("value", "base")

        split = CE.split_conflicts(merged["field_conflicts"], brand, model)
        has_id_conflict = bool(split["identity"])
        has_field_conflict = bool(split["specification"])
        excluded = set(split["excluded_fields"])

        corr = CORR.assess(merged["source_tiers"])
        trust = TS.trust_state(corr["level"], has_id_conflict, has_field_conflict)

        # primary image: strongest preserved/official image among the group's records; cross-model dup -> review
        primary = _pick_primary(recs, brand, model, seen_shas, dup_conflicts)

        specs = {}
        for f in SPEC.CORE_FIELDS:
            if f in excluded:
                continue
            pv = prov.get(f)
            if pv and pv.get("value") not in (None, "", [], ()):
                specs[f] = SPEC.normalize_field(f, pv["value"])

        review_reasons = []
        if has_id_conflict:
            review_reasons += ["identity_conflict:" + c["field"] for c in split["identity"]]
        review_reasons += [f["reason"] for f in dup_conflicts if f.get("commercial_model") == model and f.get("brand") == brand]

        rec = {
            "brand": brand, "commercial_model": model,
            "family": prov.get("family", {}).get("value", MI.extract_family(brand, model)),
            "generation": prov.get("generation", {}).get("value", MI.extract_generation(model)),
            "variant": variant, "region": recs[0].get("region", "global"),
            "canonical_key": ["V6_7", *key],
            "catalog_row_id": MI.identity(brand, model, recs[0].get("region", "global"))["catalog_row_id"],
            "specifications": specs,
            "colors": OPT.normalize_colors(merged["colors"]),
            "storage_options": OPT.normalize_storage(merged["storage_options"]),
            "ram_options": OPT.normalize_ram(merged["ram_options"]),
            "model_codes": merged["model_codes"], "optional_part_numbers": merged["part_numbers"],
            "primary_image": primary,
            "corroboration_level": corr["level"], "is_corroborated": corr["is_corroborated"],
            "strongest_tier": corr["strongest_tier"], "trust_state": trust,
            "trust_flags": TS.trust_flags(has_id_conflict, has_field_conflict),
            "identity_sources": sorted({s["source_id"] for s in merged["source_tiers"]}),
            "source_tiers": merged["source_tiers"], "review_reasons": sorted(set(review_reasons)),
            "excluded_fields": sorted(excluded),
            "field_provenance": {f: prov[f] for f in prov if prov[f]},
            "source_metadata": merged["source_metadata"],
        }
        assessed = R.assess(rec)
        rec["readiness"] = assessed["readiness"]
        rec["readiness_reasons"] = assessed["reasons"]
        records.append(rec)

        corr_rows.append({"brand": brand, "commercial_model": model, "variant": variant, "level": corr["level"],
                          "tier1_ids": corr["tier1_ids"], "tier2_ids": corr["tier2_ids"], "tier3_ids": corr["tier3_ids"],
                          "seed_ids": corr["seed_ids"], "is_corroborated": corr["is_corroborated"]})
        trust_rows.append({"brand": brand, "commercial_model": model, "trust_state": trust,
                           "field_conflict": has_field_conflict, "identity_conflict": has_id_conflict})
        field_conflicts += split["specification"]
        identity_conflicts += split["identity"]

    records.sort(key=lambda r: (r["brand"], r["commercial_model"]))
    return {"records": records, "identity_corroboration": corr_rows, "trust_states": trust_rows,
            "field_conflicts": field_conflicts, "identity_conflicts": identity_conflicts,
            "duplicate_conflicts": dup_conflicts}


def _pick_primary(recs: list, brand: str, model: str, seen_shas: dict, dup_conflicts: list):
    """One primary max. Prefer the strongest-tier record that carries a primary image. Cross-model SHA dup -> review."""
    with_img = sorted([r for r in recs if r.get("primary_image")], key=lambda r: T.rank(r.get("source_tier", T.TIER_4_SEED)))
    for r in with_img:
        prim = dict(r["primary_image"])
        sha = prim.get("image_sha256")
        if sha:
            dup = CE.duplicate_image_conflict(sha, brand, model, seen_shas)
            if dup:
                dup_conflicts.append(dup)
                continue
            seen_shas[sha] = (brand, model)
        return prim
    return None
