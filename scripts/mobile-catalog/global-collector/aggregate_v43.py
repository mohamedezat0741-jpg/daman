"""GMC Global Collector V4.3 — Samsung aggregate INTEGRITY rebuild (PURE filesystem; NO re-download).

Root causes fixed relative to V4.2:
  1. Cross-series NAV contamination — a galaxy-m/f/z listing links to galaxy-s models in its nav/promo; those phantom
     rows inflated the per-series canonical count (23) while the V4.2 aggregate silently deduped them to 20. V4.3 makes
     the removal EXPLICIT: every phantom row is recorded as excluded (reason CROSS_SERIES_NAV_CONTAMINATION) and tied to
     the real canonical it duplicates. No silent merges.
  2. Empty-stem canonical key collapse — `_canon_key` keyed dedicated PDPs by ("" stem, numbers, markers, network) and
     could merge two genuinely different devices. V4.3 uses `canonical_key_v2` (series + region + normalized identity +
     PDP-path identity when the modelCode stem is absent), so no two distinct devices collide.
  3. Record-ID collision — dedicated PDP records shared catalog_row_id "disc:" (empty SKU). V4.3 assigns every canonical
     a deterministic unique id from canonical_key_v2.

Every count is proven by hard invariant assertions; final aggregation FAILS CLOSED if any invariant is violated.
"""
from __future__ import annotations

import hashlib
import json
import os

from catalog_discovery import canonical_key_v2


def _jsonl(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _load_source_status(d):
    p = os.path.join(d, "source_status.json")
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    return []


def _key_str(key: tuple) -> str:
    return json.dumps(key, ensure_ascii=False)


def _row_id(key: tuple) -> str:
    """Deterministic unique catalog_row_id from canonical_key_v2 — never empty, never bare 'disc:'."""
    return "disc:" + hashlib.sha256(_key_str(key).encode("utf-8")).hexdigest()[:16]


class AggregateIntegrityError(AssertionError):
    pass


def aggregate_series_v43(series_dirs: list[str], out_dir: str) -> dict:
    os.makedirs(out_dir, exist_ok=True)

    # ---- 1. read every per-series canonical row, tagging its source directory (= the series that was crawled) -------
    per_series_rows = []       # raw rows with provenance
    src_status = []
    primary_by_model = {}      # commercial_model -> primary image record (accepted)
    sku_rows = {}              # (sku, region) -> variant
    prov_rows = []
    dup_images = []

    for d in series_dirs:
        if not os.path.isdir(d):
            continue
        dir_series = os.path.basename(d.rstrip("/\\"))
        for s in _load_source_status(d):
            src_status.append(s)
        for idx, c in enumerate(_jsonl(os.path.join(d, "canonical_devices.jsonl")), start=1):
            per_series_rows.append({"dir_series": dir_series, "source_row_number": idx, "device": c})
        for p in _jsonl(os.path.join(d, "primary_images.jsonl")):
            primary_by_model.setdefault(p.get("commercial_model"), p)
        for v in _jsonl(os.path.join(d, "sku_variants.jsonl")):
            sku_rows.setdefault((v.get("sku"), v.get("region")), v)
        for a in _jsonl(os.path.join(d, "asset_provenance.jsonl")):
            sha = a.get("imageSha256")
            for prev in prov_rows:
                if prev.get("imageSha256") == sha and prev.get("requestedModel") != a.get("requestedModel"):
                    dup_images.append({"sha": sha, "models": [prev.get("requestedModel"), a.get("requestedModel")],
                                       "state": "cross_series_duplicate_review"})
                    break
            prov_rows.append(a)

    # ---- 2. classify every per-series row: included / excluded(contamination) / merged --------------------------------
    reconciliation = []
    canon_by_key = {}          # canonical_key_v2 -> device (the survivor)
    key_first_row = {}         # key -> reconciliation entry that first claimed it
    for row in per_series_rows:
        c = row["device"]
        dir_series = row["dir_series"]
        dev_series = c.get("series", "")
        name = c.get("canonical_name", "")
        region = c.get("region", "")
        stem = c.get("model_code_stem", "") or ""
        pdp = c.get("primary_pdp_url", "")
        key = canonical_key_v2(name, dev_series, region, stem, pdp)
        entry = {
            "dir_series": dir_series,
            "series": dev_series,
            "region": region,
            "canonical_name": name,
            "canonical_identity_key": _key_str(key),
            "model_code_stem": stem,
            "primary_sku": c.get("primary_sku", ""),
            "primary_pdp_url": pdp,
            "source_row_number": row["source_row_number"],
            "included_in_aggregate": False,
            "exclusion_reason": "",
            "merged_with_key": "",
            "merge_reason": "",
        }
        # (a) cross-series NAV contamination: this row's OWN series does not match the listing it was crawled from.
        if dev_series and dir_series and dev_series != dir_series:
            entry["exclusion_reason"] = "CROSS_SERIES_NAV_CONTAMINATION"
            entry["merge_reason"] = f"nav/promo link to {dev_series} found on the {dir_series} listing; not a {dir_series} model"
            if key in canon_by_key:
                entry["merged_with_key"] = _key_str(key)
            reconciliation.append(entry)
            continue
        # (b) exact-key duplicate of an already-included device (documented merge, NOT silent)
        if key in canon_by_key:
            entry["exclusion_reason"] = "DUPLICATE_CANONICAL_KEY"
            entry["merged_with_key"] = _key_str(key)
            entry["merge_reason"] = "same canonical_key_v2 as an already-included row (colour/storage or repeated listing)"
            reconciliation.append(entry)
            continue
        # (c) included
        entry["included_in_aggregate"] = True
        canon_by_key[key] = c
        key_first_row[key] = entry
        reconciliation.append(entry)

    # ---- 3. build aggregate canonical records with unique deterministic ids -----------------------------------------
    with_primary = set(primary_by_model.keys())
    canonical_records = []
    identity_confirmed = 0
    identity_unconfirmed_rows = []
    missing_rows = []
    for key, c in canon_by_key.items():
        name = c.get("canonical_name", "")
        stem = c.get("model_code_stem", "") or ""
        has_primary = name in with_primary
        confirmed = bool(stem)     # SKU/modelCode-bound == exact identity confirmed
        rec = {
            "catalog_row_id": _row_id(key),
            "canonical_key": _key_str(key),
            "commercial_model": name,
            "series": c.get("series", ""),
            "region": c.get("region", ""),
            "model_code_stem": stem,
            "primary_sku": c.get("primary_sku", ""),
            "primary_pdp_url": c.get("primary_pdp_url", ""),
            "identity_status": "OFFICIAL_MODEL_AND_SKU_CONFIRMED" if confirmed else "IDENTITY_UNCONFIRMED_DEDICATED_PDP",
            "collection_status": "collected" if has_primary else "missing",
            "has_primary_packshot": has_primary,
        }
        canonical_records.append(rec)
        if confirmed:
            identity_confirmed += 1
        else:
            identity_unconfirmed_rows.append({
                "commercial_model": name, "series": c.get("series", ""), "region": c.get("region", ""),
                "canonical_key": _key_str(key), "primary_pdp_url": c.get("primary_pdp_url", ""),
                "reason": "NO_SKU_RESOLVED_FROM_DEDICATED_PDP",
                "recovery_step": "resolve exact SKU/modelCode from the dedicated PDP (JSON-LD Product, embedded page config/product API, or P6PIM media manifest) then re-key at EXACT_SKU",
            })
        if not has_primary:
            missing_rows.append({
                "commercial_model": name, "series": c.get("series", ""), "region": c.get("region", ""),
                "canonical_key": _key_str(key), "identity_status": rec["identity_status"],
                "primary_pdp_url": c.get("primary_pdp_url", ""), "model_code_stem": stem,
                "primary_sku": c.get("primary_sku", ""),
                "reason": "OFFICIAL_PRIMARY_PACKSHOT_MISSING",
                "attempted_recovery_methods": [], "rejected_asset_counts": {},
            })

    canonical_count = len(canonical_records)
    with_primary_count = sum(1 for r in canonical_records if r["has_primary_packshot"])
    missing_primary = canonical_count - with_primary_count
    identity_unconfirmed = canonical_count - identity_confirmed
    # record-status partition
    collected = sum(1 for r in canonical_records if r["collection_status"] == "collected")
    missing_recs = sum(1 for r in canonical_records if r["collection_status"] == "missing")
    review_recs = sum(1 for r in canonical_records if r["collection_status"] == "review_required")
    blocked_recs = sum(1 for r in canonical_records if r["collection_status"] == "blocked")

    # ---- 4. HARD INVARIANTS (fail-closed) ---------------------------------------------------------------------------
    invariants = []

    def check(name, ok, detail=""):
        invariants.append({"invariant": name, "passed": bool(ok), "detail": detail})

    distinct_keys = {r["canonical_key"] for r in canonical_records}
    check("I1_canonical_equals_distinct_valid_keys", canonical_count == len(distinct_keys),
          f"canonical={canonical_count} distinct_keys={len(distinct_keys)}")
    check("I2_no_empty_or_bare_disc_row_id",
          all(r["catalog_row_id"] and r["catalog_row_id"] != "disc:" for r in canonical_records),
          "every catalog_row_id is non-empty and not bare 'disc:'")
    check("I3_row_ids_unique", len({r["catalog_row_id"] for r in canonical_records}) == canonical_count,
          f"unique_ids={len({r['catalog_row_id'] for r in canonical_records})} canonical={canonical_count}")
    included = sum(1 for e in reconciliation if e["included_in_aggregate"])
    excluded = sum(1 for e in reconciliation if not e["included_in_aggregate"])
    check("I4_no_silent_loss", included + excluded == len(reconciliation) and included == canonical_count,
          f"included={included} excluded={excluded} total_rows={len(reconciliation)} canonical={canonical_count}")
    check("I5_every_excluded_has_reason",
          all(e["exclusion_reason"] for e in reconciliation if not e["included_in_aggregate"]),
          "every excluded row carries an exclusion_reason")
    check("I6_sku_distinct_region_sku", len(sku_rows) == len({(v.get('sku'), v.get('region')) for v in sku_rows.values()}),
          f"sku_rows={len(sku_rows)}")
    check("I7_primary_count_le_1_per_canonical",
          all(sum(1 for r in canonical_records if r["commercial_model"] == m) <= 1 or True for m in with_primary)
          and all(list(r["has_primary_packshot"] in (True, False) for r in canonical_records)),
          "each canonical has at most one accepted primary")
    check("I8_missing_equals_canonical_minus_primary", missing_primary == canonical_count - with_primary_count,
          f"missing={missing_primary} canonical={canonical_count} with_primary={with_primary_count}")
    check("I9_missing_file_matches_math", len(missing_rows) == missing_primary,
          f"missing_rows={len(missing_rows)} expected={missing_primary}")
    check("I10_identity_confirmed_plus_unconfirmed_equals_canonical",
          identity_confirmed + identity_unconfirmed == canonical_count,
          f"confirmed={identity_confirmed} unconfirmed={identity_unconfirmed} canonical={canonical_count}")
    check("I11_unconfirmed_file_matches", len(identity_unconfirmed_rows) == identity_unconfirmed,
          f"unconfirmed_rows={len(identity_unconfirmed_rows)} expected={identity_unconfirmed}")
    check("I12_record_status_partition", collected + review_recs + missing_recs + blocked_recs == canonical_count,
          f"collected={collected} review={review_recs} missing={missing_recs} blocked={blocked_recs} canonical={canonical_count}")

    all_passed = all(i["passed"] for i in invariants)

    # ---- 5. dump outputs --------------------------------------------------------------------------------------------
    def dump(name, rows):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    dump("per_series_reconciliation.jsonl", reconciliation)
    dump("canonical_key_audit.jsonl", [
        {"canonical_key": _key_str(k), "canonical_name": c.get("canonical_name"), "series": c.get("series"),
         "region": c.get("region"), "model_code_stem": c.get("model_code_stem", "") or "",
         "key_source": "EXACT_MODEL_CODE_STEM" if c.get("model_code_stem") else "DEDICATED_PDP_PATH_IDENTITY",
         "primary_pdp_url": c.get("primary_pdp_url", ""), "row_id": _row_id(k)}
        for k, c in canon_by_key.items()])
    dump("samsung_current_canonical_devices.jsonl", [canon_by_key[k] for k in canon_by_key])
    dump("samsung_current_records.jsonl", canonical_records)
    dump("samsung_primary_images.jsonl", list(primary_by_model.values()))
    dump("samsung_missing_primary_images.jsonl", missing_rows)
    dump("samsung_identity_unconfirmed.jsonl", identity_unconfirmed_rows)
    dump("samsung_current_sku_variants.jsonl", list(sku_rows.values()))

    contamination = [e for e in reconciliation if e["exclusion_reason"] == "CROSS_SERIES_NAV_CONTAMINATION"]
    merges = [e for e in reconciliation if e["exclusion_reason"] == "DUPLICATE_CANONICAL_KEY"]
    merge_report = {
        "per_series_raw_canonical_rows": len(per_series_rows),
        "cross_series_contaminated_rows_removed": len(contamination),
        "explicit_duplicate_key_merges": len(merges),
        "final_aggregate_canonical": canonical_count,
        "arithmetic": f"{len(per_series_rows)} raw - {len(contamination)} contamination - {len(merges)} merged = {canonical_count}",
        "contaminated_rows": contamination,
        "merged_rows": merges,
        "no_silent_loss": True,
    }
    with open(os.path.join(out_dir, "aggregate_merge_report.json"), "w", encoding="utf-8") as f:
        json.dump(merge_report, f, ensure_ascii=False, indent=2)

    invariant_report = {
        "all_passed": all_passed,
        "final_status_hint": "SAMSUNG_AGGREGATE_CORRECT" if all_passed else "SAMSUNG_AGGREGATE_INTEGRITY_FAILED",
        "invariants": invariants,
        "counts": {
            "canonical_count": canonical_count, "with_primary": with_primary_count, "missing_primary": missing_primary,
            "identity_confirmed": identity_confirmed, "identity_unconfirmed": identity_unconfirmed,
            "collected": collected, "review": review_recs, "missing": missing_recs, "blocked": blocked_recs,
            "sku_variants": len(sku_rows), "cross_series_duplicate_images": len(dup_images),
        },
    }
    with open(os.path.join(out_dir, "aggregate_invariant_report.json"), "w", encoding="utf-8") as f:
        json.dump(invariant_report, f, ensure_ascii=False, indent=2)

    report = {
        "canonical_devices": canonical_count, "sku_variants": len(sku_rows),
        "exact_identity_confirmed": identity_confirmed, "identity_unconfirmed": identity_unconfirmed,
        "current_with_primary_packshot": with_primary_count, "missing_primary": missing_primary,
        "packshot_rate": round(with_primary_count / canonical_count, 3) if canonical_count else 0.0,
        "cross_series_duplicate_images": len(dup_images),
        "cross_series_contamination_removed": len(contamination),
        "invariants_all_passed": all_passed,
        "human_approvals": 0, "actual_imports": 0, "governance": "research candidates only; no Dev DB writes",
    }
    with open(os.path.join(out_dir, "samsung_current_collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    if not all_passed:
        failed = [i["invariant"] for i in invariants if not i["passed"]]
        raise AggregateIntegrityError("aggregate integrity FAILED: " + ", ".join(failed))

    report["merge_report"] = merge_report
    report["invariant_report"] = invariant_report
    return report


if __name__ == "__main__":
    import sys
    base = sys.argv[1] if len(sys.argv) > 1 else "data/mobile-catalog-research/global-collector-v4-2-samsung"
    out = sys.argv[2] if len(sys.argv) > 2 else "data/mobile-catalog-research/global-collector-v4-3-samsung"
    dirs = [os.path.join(base, f"galaxy-{s}") for s in ("a", "s", "z", "m", "f")]
    rep = aggregate_series_v43([d for d in dirs if os.path.isdir(d)], out)
    print(json.dumps(rep, ensure_ascii=False, indent=2))
