"""GMC Global Collector V5 — Apple master-seed reconciliation.

Reconciles the official Apple discovery (current canonical devices) against the Apple rows in the Master seed. The
Master seed is NEVER proof on its own; a seed row absent from current discovery is NOT declared historical without
official evidence — it defaults to APPLE_HISTORICAL_EVIDENCE_NOT_YET_CHECKED.
"""
from __future__ import annotations

from dataclasses import dataclass

from apple_catalog import apple_variant, apple_generation


@dataclass
class AppleReconRow:
    catalog_row_id: str
    seed_model: str
    match_type: str
    matched_canonical: str
    matched_variant: str
    recommendation: str


def _vg(name: str) -> tuple:
    return (apple_generation(name), apple_variant(name))


def reconcile_apple(seed_rows: list, discovered: list[dict]) -> list[AppleReconRow]:
    """seed_rows: list of (catalog_row_id, commercial_model). discovered: canonical dicts (current official)."""
    disc_by_vg: dict[tuple, dict] = {}
    disc_names = set()
    for c in discovered:
        disc_by_vg[_vg(c.get("canonical_name", ""))] = c
        disc_names.add(c.get("canonical_name", "").strip().lower())

    seen_seed: dict[str, int] = {}
    for _rid, model in seed_rows:
        seen_seed[model.strip().lower()] = seen_seed.get(model.strip().lower(), 0) + 1

    out: list[AppleReconRow] = []
    for rid, model in seed_rows:
        key = model.strip().lower()
        vg = _vg(model)
        if seen_seed.get(key, 0) > 1:
            out.append(AppleReconRow(rid, model, "DUPLICATE_SEED_REVIEW_REQUIRED", "", "", "MERGE_DUPLICATE_SEED_REVIEW_REQUIRED"))
            continue
        if key in disc_names:
            c = next(c for c in discovered if c.get("canonical_name", "").strip().lower() == key)
            out.append(AppleReconRow(rid, model, "CURRENT_EXACT_MATCH", c.get("canonical_name"), c.get("variant"), "KEEP_CURRENT_CONFIRMED"))
        elif vg in disc_by_vg and vg[0]:
            c = disc_by_vg[vg]
            out.append(AppleReconRow(rid, model, "CURRENT_VARIANT_MATCH", c.get("canonical_name"), c.get("variant"), "NAME_CORRECTION_REVIEW_REQUIRED"))
        else:
            # not in current official discovery -> do NOT declare historical without official evidence
            out.append(AppleReconRow(rid, model, "APPLE_HISTORICAL_EVIDENCE_NOT_YET_CHECKED", "", "", "UNVERIFIED_SEED_REVIEW_REQUIRED"))
    return out


def write_apple_reconciliation(rows: list[AppleReconRow], csv_path: str) -> None:
    import csv
    with open(csv_path, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["catalog_row_id", "seed_model", "match_type", "matched_canonical", "matched_variant", "recommendation"])
        for r in rows:
            w.writerow([r.catalog_row_id, r.seed_model, r.match_type, r.matched_canonical, r.matched_variant, r.recommendation])
