"""GMC Global Collector V4.2 — Samsung final aggregation (PURE filesystem; NO re-download).

Merges the per-series output trees (galaxy-a/s/z/m/f) into one aggregate, deduplicating by canonical identity key /
SKU / PDP URL / image SHA / evidence fingerprint — without losing region or variant differences. Computes the Samsung
gate denominator over CURRENT_SOURCE_OK / CURRENT_SOURCE_PARTIAL series only (empty/blocked excluded).
"""
from __future__ import annotations

import json
import os

from identity import variant_signature


def _jsonl(path):
    return [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()] if os.path.exists(path) else []


def _canon_key(name: str, stem: str, region: str) -> tuple:
    sig = variant_signature(name)
    return (stem or "", tuple(sorted(sig.numbers)), tuple(sorted(sig.markers)), sig.network or "", region or "")


def aggregate_series(series_dirs: list[str], out_dir: str) -> dict:
    os.makedirs(out_dir, exist_ok=True)
    canon, sku, prim, gallery, ident, prov, recs, src = {}, {}, {}, [], {}, {}, {}, []
    dup_images = []
    for d in series_dirs:
        if not os.path.isdir(d):
            continue
        for s in _jsonl(os.path.join(d, "source_status.json.jsonl")) or (json.load(open(os.path.join(d, "source_status.json"), encoding="utf-8")) if os.path.exists(os.path.join(d, "source_status.json")) else []):
            src.append(s)
        for c in _jsonl(os.path.join(d, "canonical_devices.jsonl")):
            canon.setdefault(_canon_key(c.get("canonical_name", ""), c.get("model_code_stem", ""), c.get("region", "")), c)
        for v in _jsonl(os.path.join(d, "sku_variants.jsonl")):
            sku.setdefault((v.get("sku"), v.get("region")), v)          # SKU unique within region
        for r in _jsonl(os.path.join(d, "current_device_records.jsonl")):
            recs.setdefault(r.get("catalog_row_id"), r)
        for p in _jsonl(os.path.join(d, "primary_images.jsonl")):
            prim.setdefault((p.get("commercial_model"), p.get("image_sha256")), p)
        for g in _jsonl(os.path.join(d, "additional_gallery_images.jsonl")):
            gallery.append(g)
        for i in _jsonl(os.path.join(d, "identity_evidence.jsonl")):
            ident.setdefault((i.get("requested_commercial_model"), i.get("resolved_sku")), i)
        for a in _jsonl(os.path.join(d, "asset_provenance.jsonl")):
            key = a.get("imageSha256")
            if key in prov and prov[key].get("requestedModel") != a.get("requestedModel"):
                dup_images.append({"sha": key, "models": [prov[key].get("requestedModel"), a.get("requestedModel")], "state": "cross_series_duplicate_review"})
            prov.setdefault(key, a)

    seen_gallery = set()
    gallery_dedup = []
    for g in gallery:
        k = (g.get("commercial_model"), g.get("image_sha256"))
        if k in seen_gallery:
            continue
        seen_gallery.add(k)
        gallery_dedup.append(g)

    def dump(name, rows):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    dump("samsung_current_canonical_devices.jsonl", canon.values())
    dump("samsung_current_sku_variants.jsonl", sku.values())
    dump("samsung_primary_images.jsonl", prim.values())
    dump("samsung_additional_gallery_images.jsonl", gallery_dedup)
    dump("samsung_identity_evidence.jsonl", ident.values())
    dump("samsung_asset_provenance.jsonl", prov.values())
    with open(os.path.join(out_dir, "source_status_all_series.json"), "w", encoding="utf-8") as f:
        json.dump(src, f, ensure_ascii=False, indent=2)

    # gate denominator: canonical from OK / PARTIAL series only
    ok_series = {s.get("series") for s in src if s.get("status") in ("OK", "CURRENT_SOURCE_OK", "CURRENT_SOURCE_PARTIAL")}
    discovered = [c for c in canon.values() if c.get("series") in ok_series or not ok_series]
    with_primary = {(p.get("commercial_model")) for p in prim.values()}
    missing = [r for r in recs.values() if r.get("commercial_model") not in with_primary]
    dump("samsung_missing_primary_images.jsonl", [{"commercial_model": m.get("commercial_model"), "reason": "OFFICIAL_PRIMARY_PACKSHOT_MISSING", "detail": "; ".join(m.get("reasons", []))} for m in missing])
    review = [r for r in recs.values() if r.get("collection_status") == "review_required"]
    dump("samsung_review_required.jsonl", [{"commercial_model": r.get("commercial_model"), "reasons": r.get("reasons", [])} for r in review])

    id_conf = sum(1 for r in recs.values() if r.get("identity_status") in ("OFFICIAL_MODEL_AND_SKU_CONFIRMED", "OFFICIAL_MODEL_CONFIRMED"))
    ready = len({p.get("commercial_model") for p in prim.values()})
    denom = len(discovered)
    rate = ready / denom if denom else 0.0
    report = {
        "series_dirs": series_dirs, "canonical_devices": len(canon), "sku_variants": len(sku),
        "discovered_in_ok_partial_series": denom, "exact_identity_confirmed": id_conf,
        "current_with_primary_packshot": ready, "missing_primary": len(missing),
        "packshot_rate": round(rate, 3), "gate_pass_90pct": rate >= 0.90 and denom > 0,
        "cross_series_duplicate_images": len(dup_images), "review_required": len(review),
        "source_status_all_series": src,
        "human_approvals": 0, "actual_imports": 0, "governance": "research candidates only; no Dev DB writes",
    }
    with open(os.path.join(out_dir, "samsung_current_collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    return report
