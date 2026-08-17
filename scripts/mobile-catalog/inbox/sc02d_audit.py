"""SCALE-02D integrity, Tier-3 edge, anomaly, conflict, and unresolved-claim audits."""
from __future__ import annotations

import collections
import json
import os
from urllib.parse import urlsplit

from inbox import model_expansion as ME, public_feed_intake as PFI
from v70 import model_alias_resolver as AR


VERIFIED_LEVELS = {"VERIFIED_EXACT", "VERIFIED_COMPATIBLE"}
TIER3 = "TIER_3_SUPPLIER_FITMENT_CLAIM"


def _dist(records, key):
    return dict(sorted(collections.Counter(str(r.get(key) or "MISSING") for r in records).items()))


def edge_status_audit(edges: list) -> dict:
    supplier = [e for e in edges if e.get("strongest_evidence_tier") == TIER3]
    exact = [e for e in supplier if e.get("compatibility_level") == "VERIFIED_EXACT"]
    compatible = [e for e in supplier if e.get("compatibility_level") == "VERIFIED_COMPATIBLE"]
    invalid = [e for e in supplier if e.get("compatibility_level") in VERIFIED_LEVELS]
    return {
        "edge_count": len(edges), "supplier_feed_edge_count": len(supplier),
        "distribution": {
            "compatibility_type": _dist(edges, "compatibility_type"),
            "compatibility_level": _dist(edges, "compatibility_level"),
            "verification_status": _dist(edges, "verification_status"),
            "source_tier": _dist(edges, "strongest_evidence_tier"),
            "supplier_organization": _dist(edges, "source_org"),
            "part_category": _dist(edges, "part_category"),
        },
        "supplier_feed_only_verified_exact": len(exact),
        "supplier_feed_only_verified_compatible": len(compatible),
        "invalid_tier3_promotions": invalid,
        "gate_pass": not invalid,
    }


def _raw_products(feed, kind):
    if kind == "shopify":
        return feed.get("products", []) if isinstance(feed, dict) else []
    return feed if isinstance(feed, list) else feed.get("products", []) if isinstance(feed, dict) else []


def feed_integrity(feed, kind, org, source_url, category, part_type, idx) -> dict:
    raw_products = _raw_products(feed, kind)
    variants = list(PFI._feed_products(feed, kind, source_url))
    rows = PFI.feed_to_rows(feed, kind, org, source_url, part_type)
    raw_by_id = collections.defaultdict(list)
    for v in variants:
        raw_by_id[v["source_product_id"]].append(v)
    row_by_id = collections.defaultdict(list)
    for r in rows:
        row_by_id[r["source_product_id"]].append(r)

    claims, resolved, unresolved, edges = [], [], [], []
    for row in rows:
        expanded = ME.expand_claim(row["claimed_compatible_models"], row["brand"])["expanded_models"]
        pid = PFI._part_id(row)
        for model in expanded:
            claim = {"organization": org, "category": category, "source_product_id": row["source_product_id"],
                     "source_variant_id": row["source_variant_id"], "supplier_sku": row["supplier_part_number"],
                     "product_url": row["product_url"], "title": row["raw_title"], "model": model}
            claims.append(claim)
            rr = AR.resolve(model, idx)
            if rr["matched_device"] and not rr["human_review_required"]:
                resolved.append(claim)
                edges.append((pid, rr["matched_device"]["catalog_row_id"], PFI._compatibility_type(part_type)))
            else:
                unresolved.append({**claim, "reason": rr.get("ambiguity_reason") or rr["match_type"]})

    high = []
    for product_id, product_rows in row_by_id.items():
        models = sorted({m for r in product_rows for m in ME.expand_claim(
            r["claimed_compatible_models"], r["brand"])["expanded_models"]})
        if len(models) > 50:
            high.append({"organization": org, "source_product_id": product_id,
                         "product_url": product_rows[0]["product_url"], "title": product_rows[0]["raw_title"],
                         "claim_count": len(models), "models": "; ".join(models)})

    missing_urls = [{"organization": org, "source_product_id": p, "issue": "MISSING_PRODUCT_URL"}
                    for p, vs in raw_by_id.items() if not any(v["product_url"] for v in vs)]
    missing_ids = [{"organization": org, "title": v["title"], "issue": "MISSING_STABLE_SOURCE_PRODUCT_ID"}
                   for v in variants if not v["source_product_id"]]
    missing_org = [] if org else [{"organization": "", "issue": "MISSING_SUPPLIER_IDENTITY"}]

    sku_map = collections.defaultdict(set)
    url_map = collections.defaultdict(set)
    for v in variants:
        if v["sku"]:
            sku_map[v["sku"]].add((v["source_product_id"], v["title"]))
        if v["product_url"]:
            url_map[v["product_url"]].add((v["source_product_id"], v["title"]))
    conflicts = []
    for sku, identities in sku_map.items():
        if len(identities) > 1:
            conflicts.append({"organization": org, "conflict_type": "SKU_MATERIAL_PRODUCT_CONFLICT", "key": sku,
                              "identities": json.dumps(sorted(identities), ensure_ascii=False)})
    for url, identities in url_map.items():
        if len({x[0] for x in identities}) > 1:
            conflicts.append({"organization": org, "conflict_type": "URL_PART_IDENTITY_CONFLICT", "key": url,
                              "identities": json.dumps(sorted(identities), ensure_ascii=False)})

    edge_set = set(edges)
    metrics = {
        "organization": org, "category": category, "source_url": source_url,
        "raw_products_downloaded": len(raw_products), "unique_source_products": len(raw_by_id),
        "product_variants": len(variants), "unique_supplier_skus": len({v['sku'] for v in variants if v['sku']}),
        "unique_product_urls": len({v['product_url'] for v in variants if v['product_url']}),
        "raw_claimed_model_tokens": sum(len(set(PFI.extract_models(v["title"]) or PFI.extract_models(v["extra"])))
                                        for p, vs in raw_by_id.items() for v in vs[:1]),
        "normalized_claims": len(claims), "resolved_claims": len(resolved), "unresolved_claims": len(unresolved),
        "unique_edges_before_dedup": len(edges), "unique_edges_after_dedup": len(edge_set),
        "duplicate_edges_removed": len(edges) - len(edge_set),
        "products_producing_zero_claims": sum(1 for p in raw_by_id if p not in row_by_id),
        "high_claim_products": len(high), "missing_product_urls": len(missing_urls),
        "missing_supplier_identities": len(missing_org), "missing_stable_product_ids": len(missing_ids),
        "part_variant_conflicts": len(conflicts),
    }
    return {"metrics": metrics, "claims": claims, "resolved": resolved, "unresolved": unresolved,
            "high_claim_products": high, "duplicate_products": missing_urls + missing_ids + missing_org,
            "part_variant_conflicts": conflicts}


def rank_unresolved(rows: list) -> list:
    grouped = collections.defaultdict(list)
    for r in rows:
        grouped[(r.get("model", ""), r.get("reason", ""))].append(r)
    category_value = {"display_module_supplier": 5, "spare_parts_catalog": 4,
                      "screen_protector_supplier": 3, "hydrogel_template_system": 3,
                      "case_accessory_supplier": 2}
    ranked = []
    for (model, reason), items in grouped.items():
        recent = int(any(str(y) in model for y in range(2023, 2027)) or any(
            token in model.lower() for token in ("16", "s25", "s24", "pixel 9", "a56")))
        egypt = int(any(b in model.lower() for b in ("samsung", "galaxy", "iphone", "redmi", "oppo", "realme", "infinix", "tecno")))
        ranked.append({"model": model, "unresolved_reason": reason, "blocked_claims": len(items),
                       "supplier_count": len({r.get('organization') for r in items}),
                       "category_value": max((category_value.get(r.get("category"), 1) for r in items), default=1),
                       "egyptian_market_relevance": egypt, "recent_device_relevance": recent,
                       "suppliers": "; ".join(sorted({str(r.get('organization')) for r in items}))})
    return sorted(ranked, key=lambda r: (-r["blocked_claims"], -r["supplier_count"],
                                         -r["category_value"], -r["egyptian_market_relevance"],
                                         -r["recent_device_relevance"], r["model"]))


def write_xlsx(path: str, sheets: dict) -> None:
    import openpyxl
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name, rows in sheets.items():
        ws = wb.create_sheet(name[:31])
        rows = list(rows)
        keys = []
        for row in rows:
            for key in row:
                if key not in keys:
                    keys.append(key)
        if not keys:
            keys = ["status"]
            rows = [{"status": "NO_ROWS"}]
        ws.append(keys)
        for row in rows:
            ws.append([json.dumps(row.get(k), ensure_ascii=False) if isinstance(row.get(k), (dict, list)) else row.get(k)
                       for k in keys])
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
    os.makedirs(os.path.dirname(path), exist_ok=True)
    wb.save(path)
