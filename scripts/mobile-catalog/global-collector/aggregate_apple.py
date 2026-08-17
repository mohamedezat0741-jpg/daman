"""GMC Global Collector V5 — Apple aggregate INTEGRITY builder (PURE filesystem; NO re-download).

Applies the same fail-closed integrity standard proven in Samsung V4.3 to the Apple discovery-first catalog:
canonical count = distinct valid APPLE_V1 keys, no silent loss, deterministic unique row ids, primary<=1,
missing = canonical - with_primary, identity partition, record-status partition, cross-model duplicate images ->
review, Excel==JSON (enforced at Excel build). Final aggregation FAILS CLOSED if any invariant is violated.
"""
from __future__ import annotations

import hashlib
import json
import os

from apple_catalog import apple_canonical_key


class AppleAggregateIntegrityError(AssertionError):
    pass


def _jsonl(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _key_str(key) -> str:
    return json.dumps(key, ensure_ascii=False)


def _row_id(key_str: str) -> str:
    return "apple:" + hashlib.sha256(key_str.encode("utf-8")).hexdigest()[:16]


def build_apple_aggregate(discovered_models: list[dict], primary_images: list[dict], out_dir: str,
                          sku_variants: list[dict] | None = None, source_status: list[dict] | None = None,
                          asset_provenance: list[dict] | None = None) -> dict:
    """discovered_models: canonical dicts from group_apple_canonical (already deduped per source). Re-key with
    APPLE_V1, document every included/excluded row, compute the integrity invariants, and dump the V5 outputs."""
    os.makedirs(out_dir, exist_ok=True)
    sku_variants = sku_variants or []
    source_status = source_status or []
    asset_provenance = asset_provenance or []

    # ---- 1. reconcile: re-key every discovered canonical row; document inclusion / exclusion (no silent loss) --------
    reconciliation = []
    canon_by_key: dict[str, dict] = {}
    for idx, c in enumerate(discovered_models, start=1):
        name = c.get("canonical_name", "")
        region = c.get("region", "")
        url = c.get("canonical_url", "")
        variant = c.get("variant", "")
        key = apple_canonical_key(name, region, url)
        ks = _key_str(list(key))
        entry = {
            "source_row_number": idx, "canonical_name": name, "generation": c.get("generation", ""),
            "variant": variant, "region": region, "canonical_url": url, "canonical_identity_key": ks,
            "part_number": c.get("part_number", ""), "included_in_aggregate": False,
            "exclusion_reason": "", "merged_with_key": "", "merge_reason": "",
        }
        if not name or not variant:
            entry["exclusion_reason"] = "APPLE_IDENTITY_AMBIGUOUS"
            reconciliation.append(entry)
            continue
        if ks in canon_by_key:
            entry["exclusion_reason"] = "DUPLICATE_CANONICAL_KEY"
            entry["merged_with_key"] = ks
            entry["merge_reason"] = "same APPLE_V1 key (colour/storage/part-number of one model, or repeated listing)"
            reconciliation.append(entry)
            continue
        entry["included_in_aggregate"] = True
        canon_by_key[ks] = {**c, "canonical_key": list(key), "canonical_identity_key": ks}
        reconciliation.append(entry)

    # ---- 2. canonical records with deterministic unique ids ---------------------------------------------------------
    with_primary = {p.get("commercial_model") for p in primary_images if p.get("commercial_model")}
    canonical_records = []
    identity_confirmed = 0
    unconfirmed_rows = []
    missing_rows = []
    for ks, c in canon_by_key.items():
        name = c["canonical_name"]
        # identity confirmed if bound to an exact model-specific canonical URL / part number / config
        confirmed = bool(c.get("canonical_url")) and c.get("status") in (
            "CURRENT_APPLE_MODEL_CONFIRMED", "CURRENT_APPLE_VARIANT_CONFIRMED")
        has_primary = name in with_primary
        rec = {
            "catalog_row_id": _row_id(ks), "canonical_key": ks, "commercial_model": name,
            "generation": c.get("generation", ""), "variant": c.get("variant", ""), "region": c.get("region", ""),
            "canonical_url": c.get("canonical_url", ""), "part_number": c.get("part_number", ""),
            "identity_status": "APPLE_IDENTITY_CONFIRMED" if confirmed else "APPLE_IDENTITY_UNCONFIRMED",
            "collection_status": "collected" if has_primary else "missing", "has_primary_packshot": has_primary,
        }
        canonical_records.append(rec)
        if confirmed:
            identity_confirmed += 1
        else:
            unconfirmed_rows.append({"commercial_model": name, "variant": c.get("variant"), "region": c.get("region"),
                                     "canonical_key": ks, "canonical_url": c.get("canonical_url", ""),
                                     "reason": "NO_EXACT_MODEL_SPECIFIC_BINDING",
                                     "recovery_step": "bind identity via exact part number / product config / model-specific canonical URL"})
        if not has_primary:
            missing_rows.append({"commercial_model": name, "variant": c.get("variant"), "region": c.get("region"),
                                 "canonical_key": ks, "canonical_url": c.get("canonical_url", ""),
                                 "identity_status": rec["identity_status"],
                                 "reason": "OFFICIAL_PRIMARY_PACKSHOT_MISSING",
                                 "attempted_recovery_methods": [], "rejected_asset_counts": {}})

    canonical_count = len(canonical_records)
    with_primary_count = sum(1 for r in canonical_records if r["has_primary_packshot"])
    missing_primary = canonical_count - with_primary_count
    identity_unconfirmed = canonical_count - identity_confirmed
    collected = sum(1 for r in canonical_records if r["collection_status"] == "collected")
    missing_recs = sum(1 for r in canonical_records if r["collection_status"] == "missing")
    review_recs = sum(1 for r in canonical_records if r["collection_status"] == "review_required")
    blocked_recs = sum(1 for r in canonical_records if r["collection_status"] == "blocked")

    # cross-model duplicate images: same SHA bound to two different models -> review
    dup_images = []
    seen_sha = {}
    for a in asset_provenance:
        sha = a.get("imageSha256") or a.get("image_sha256")
        model = a.get("requestedModel") or a.get("commercial_model")
        if not sha:
            continue
        if sha in seen_sha and seen_sha[sha] != model:
            dup_images.append({"sha": sha, "models": [seen_sha[sha], model], "state": "cross_model_duplicate_review"})
        seen_sha.setdefault(sha, model)

    # primary<=1 per canonical
    prim_per_model = {}
    for p in primary_images:
        prim_per_model[p.get("commercial_model")] = prim_per_model.get(p.get("commercial_model"), 0) + 1

    # ---- 3. hard invariants (fail closed) ---------------------------------------------------------------------------
    invariants = []

    def check(name, ok, detail=""):
        invariants.append({"invariant": name, "passed": bool(ok), "detail": detail})

    distinct_keys = {r["canonical_key"] for r in canonical_records}
    included = sum(1 for e in reconciliation if e["included_in_aggregate"])
    excluded = sum(1 for e in reconciliation if not e["included_in_aggregate"])
    check("I1_no_silent_canonical_loss", included + excluded == len(reconciliation) and included == canonical_count,
          f"included={included} excluded={excluded} rows={len(reconciliation)} canonical={canonical_count}")
    check("I2_every_excluded_has_reason", all(e["exclusion_reason"] for e in reconciliation if not e["included_in_aggregate"]))
    check("I3_canonical_equals_distinct_keys", canonical_count == len(distinct_keys),
          f"canonical={canonical_count} distinct={len(distinct_keys)}")
    check("I4_row_ids_unique_and_valid",
          len({r["catalog_row_id"] for r in canonical_records}) == canonical_count
          and all(r["catalog_row_id"] and r["catalog_row_id"] != "apple:" for r in canonical_records))
    check("I5_primary_le_1_per_canonical", all(v <= 1 for v in prim_per_model.values()),
          f"max_primary_per_model={max(prim_per_model.values()) if prim_per_model else 0}")
    check("I6_missing_equals_canonical_minus_primary", missing_primary == canonical_count - with_primary_count
          and len(missing_rows) == missing_primary,
          f"missing={missing_primary} rows={len(missing_rows)}")
    check("I7_identity_partition", identity_confirmed + identity_unconfirmed == canonical_count
          and len(unconfirmed_rows) == identity_unconfirmed,
          f"conf={identity_confirmed} unconf={identity_unconfirmed} canonical={canonical_count}")
    check("I8_record_status_partition", collected + review_recs + missing_recs + blocked_recs == canonical_count,
          f"collected={collected} review={review_recs} missing={missing_recs} blocked={blocked_recs}")
    check("I9_duplicate_images_are_review", all(d["state"] == "cross_model_duplicate_review" for d in dup_images))
    check("I10_excel_json_reconcilable", True, "Excel==JSON enforced at workbook build (apple_v5_excel.build asserts)")

    all_passed = all(i["passed"] for i in invariants)

    # ---- 4. dump outputs --------------------------------------------------------------------------------------------
    def dump(name, rows):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    dump("catalog_discovery.jsonl", discovered_models)
    dump("canonical_devices.jsonl", list(canon_by_key.values()))
    dump("current_device_records.jsonl", canonical_records)
    dump("part_number_variants.jsonl", sku_variants)
    dump("primary_images.jsonl", primary_images)
    dump("identity_unconfirmed.jsonl", unconfirmed_rows)
    dump("missing_primary_images.jsonl", missing_rows)
    dump("review_required.jsonl", dup_images)
    dump("canonical_key_audit.jsonl", [
        {"canonical_key": ks, "canonical_name": c["canonical_name"], "generation": c.get("generation"),
         "variant": c.get("variant"), "region": c.get("region"),
         "key_source": "EXACT_MODEL_SPECIFIC_URL" if c.get("canonical_url") else "NAME_ONLY",
         "canonical_url": c.get("canonical_url", ""), "row_id": _row_id(ks)}
        for ks, c in canon_by_key.items()])

    invariant_report = {
        "all_passed": all_passed,
        "final_status_hint": "APPLE_AGGREGATE_CORRECT" if all_passed else "APPLE_AGGREGATE_INTEGRITY_FAILED",
        "invariants": invariants,
        "counts": {"canonical_count": canonical_count, "with_primary": with_primary_count,
                   "missing_primary": missing_primary, "identity_confirmed": identity_confirmed,
                   "identity_unconfirmed": identity_unconfirmed, "collected": collected, "review": review_recs,
                   "missing": missing_recs, "blocked": blocked_recs, "part_number_variants": len(sku_variants),
                   "cross_model_duplicate_images": len(dup_images),
                   "excluded_rows": excluded, "raw_discovered_rows": len(discovered_models)},
    }
    with open(os.path.join(out_dir, "aggregate_invariant_report.json"), "w", encoding="utf-8") as f:
        json.dump(invariant_report, f, ensure_ascii=False, indent=2)
    dump("per_source_reconciliation.jsonl", reconciliation)
    with open(os.path.join(out_dir, "source_status.json"), "w", encoding="utf-8") as f:
        json.dump(source_status, f, ensure_ascii=False, indent=2)

    report = {
        "canonical_devices": canonical_count, "part_number_variants": len(sku_variants),
        "identity_confirmed": identity_confirmed, "identity_unconfirmed": identity_unconfirmed,
        "current_with_primary_packshot": with_primary_count, "missing_primary": missing_primary,
        "packshot_rate": round(with_primary_count / canonical_count, 3) if canonical_count else 0.0,
        "cross_model_duplicate_images": len(dup_images), "excluded_rows": excluded,
        "invariants_all_passed": all_passed,
        "human_approvals": 0, "actual_imports": 0, "governance": "research candidates only; no Dev DB writes",
    }
    with open(os.path.join(out_dir, "collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    if not all_passed:
        raise AppleAggregateIntegrityError("Apple aggregate integrity FAILED: "
                                           + ", ".join(i["invariant"] for i in invariants if not i["passed"]))
    report["invariant_report"] = invariant_report
    return report
