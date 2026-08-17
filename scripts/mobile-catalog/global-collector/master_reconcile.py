"""GMC Global Collector V4 — Master seed reconciliation (PURE).

Reconciles the OFFICIAL discovered current catalog (Lane 1) + historical evidence (Lane 2) against the 698-row Master
seed. The Master is never silently modified or deleted — every seed row gets a match classification + a
review-required recommendation. Discovery is authority; the seed is a coverage request.
"""
from __future__ import annotations

from dataclasses import dataclass
from collector_core import ReconciliationRecommendation, HISTORICAL_CONFIRMED
from identity import identity_match_strength, variant_signature, IdentityMatchStrength

_CONFIRMED_HIST_VALUES = {s.value for s in HISTORICAL_CONFIRMED}


@dataclass
class ReconRow:
    catalog_row_id: str
    seed_model: str
    match_type: str          # current_exact / historical / family_only / ambiguous / not_found / future_unverified / duplicate_seed / incorrect_variant / regional_only
    matched_canonical: str
    matched_model_code: str
    recommendation: str


def _norm(s: str) -> str:
    sig = variant_signature(s)
    return "|".join([",".join(sorted(sig.numbers)), ",".join(sorted(sig.markers)), sig.network or "", ",".join(sorted(sig.distinguishing()))])


def reconcile_master(
    seed_rows: list[dict],                      # [{catalog_row_id, commercial_model, brand}]
    current_devices: list[dict],                # canonical devices (dicts with canonical_name, model_code_stem)
    historical: dict[str, str] | None = None,   # catalog_row_id -> HistoricalStatus value (confirmed historical)
    current_year: int | None = None,
) -> list[ReconRow]:
    historical = historical or {}
    cur_by_norm: dict[str, dict] = {}
    seen_seed: dict[str, list[str]] = {}
    for c in current_devices:
        cur_by_norm.setdefault(_norm(c.get("canonical_name", "")), c)

    out: list[ReconRow] = []
    for row in seed_rows:
        rid = row.get("catalog_row_id", "")
        model = row.get("commercial_model", "")
        nkey = _norm(model)
        seen_seed.setdefault(nkey, []).append(rid)

        cur = cur_by_norm.get(nkey)
        if cur:
            out.append(ReconRow(rid, model, "CURRENT_EXACT_MATCH", cur.get("canonical_name", ""), cur.get("model_code_stem", ""), ReconciliationRecommendation.KEEP_CURRENT_CONFIRMED.value))
            continue
        # only CONFIRMED historical evidence (official) counts as a historical match — never name-in-Master alone
        hist = historical.get(rid)
        if hist in _CONFIRMED_HIST_VALUES:
            out.append(ReconRow(rid, model, "HISTORICAL_OFFICIAL_MATCH", "", "", ReconciliationRecommendation.KEEP_HISTORICAL_CONFIRMED.value))
            continue
        # family/numeric fuzzy against current catalog -> a probable name/variant correction
        fam = next((c for c in current_devices if identity_match_strength(model, c.get("canonical_name", ""))[0] in (IdentityMatchStrength.FAMILY_ONLY, IdentityMatchStrength.NUMERIC_ONLY)), None)
        if fam:
            out.append(ReconRow(rid, model, "NAME_CORRECTION_REVIEW_REQUIRED", fam.get("canonical_name", ""), fam.get("model_code_stem", ""), ReconciliationRecommendation.CORRECT_NAME_REVIEW_REQUIRED.value))
            continue
        # not current, not confirmed-historical, no fuzzy -> historical evidence simply hasn't been checked yet
        out.append(ReconRow(rid, model, "HISTORICAL_EVIDENCE_NOT_YET_CHECKED", "", "", ReconciliationRecommendation.UNVERIFIED_SEED_REVIEW_REQUIRED.value))

    # duplicate-seed detection: two seed rows with the same normalized identity
    for nkey, rids in seen_seed.items():
        if len(rids) > 1:
            for r in out:
                if r.catalog_row_id in rids[1:]:
                    r.match_type = "DUPLICATE_SEED_REVIEW_REQUIRED"
                    r.recommendation = ReconciliationRecommendation.MERGE_DUPLICATE_SEED_REVIEW_REQUIRED.value
    return out
