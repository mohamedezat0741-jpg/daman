"""SCALE-02C real intake of PUBLIC product feeds (Shopify products.json / WooCommerce Store API).

For each downloaded public feed we extract explicit device models from product titles/tags (conservative — only
well-formed model strings), record each as an UNVERIFIED Tier-3 SUPPLIER fitment claim with full provenance (source
URL + preserved original file), and resolve against the canonical catalog. A compatibility EDGE is created only when a
model resolves to a canonical device (fail-closed) — a wrong or unknown extraction becomes an unresolved/quarantined
claim, never an edge. Reuses the existing raw-lake / expander / resolver / graph. No Dev DB writes, no fabrication.
"""
from __future__ import annotations

import hashlib
import os
import re
import sys
from urllib.parse import urlsplit

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from inbox import bulk_parsers as BP, model_expansion as ME
from scale import raw_lake as RL
from v70 import model_alias_resolver as AR

# conservative model extractor — brand keyword followed by explicit model tokens (stops at marketing words)
_BRANDS = (r"iPhone|iPad|Galaxy|Samsung|Redmi|POCO|Xiaomi|OPPO|realme|vivo|Honor|Huawei|OnePlus|Pixel|"
           r"Motorola|Moto|Nokia|Infinix|Tecno|Nothing|ASUS|ZTE|nubia")
_MODEL_TOKEN = r"(?:Note|Pro|Max|Plus|Ultra|Mini|Lite|FE|Neo|Prime|Fold|Flip|SE|5G|4G|[A-Z]?\d{1,4}[A-Za-z]?)\+?"
_MODEL_RE = re.compile(r"\b(" + _BRANDS + r")\b((?:\s+" + _MODEL_TOKEN + r"){1,5})", re.I)
_STOP = re.compile(r"\b(case|cover|glass|screen|protector|lcd|oled|film|hydrogel|tempered|for|fits?|"
                   r"assembly|display|replacement|back|tpu|privacy|matte|clear|wholesale|original|phone|"
                   r"earbuds|buds|watch|tab|tablet|band|charger|cable|holder|stand|sublimation)\b", re.I)
_HAS_DIGIT = re.compile(r"\d")
# storage/capacity/spec/year fragments are NOT model identities (directive) — strip them before extraction so
# they can never leak into a model string. "128GB", "5000mAh", "108MP", "2023" go; "4G"/"5G"/"S24"/"Note 20" stay.
_SPEC_STRIP = re.compile(r"\b\d{2,4}\s?(?:gb|tb|mah|mp|hz|w|inch|\")\b|\b20[12]\d\b", re.I)


def extract_models(text: str):
    """Return explicit device-model strings found in text (deduped, conservative). Never invents models.
    A model must contain a digit (a real handset model number) — this rejects brand-only / accessory noise like
    'Samsung Phone' or 'Galaxy Earbuds', which must never become a compatibility claim."""
    if not text:
        return []
    text = _SPEC_STRIP.sub(" ", text)
    out, seen = [], set()
    for m in _MODEL_RE.finditer(text):
        brand, tail = m.group(1), m.group(2)
        toks = []
        for t in tail.split():
            if _STOP.match(t):
                break
            toks.append(t)
        if not toks or not _HAS_DIGIT.search(" ".join(toks)):
            continue                                        # require an explicit model number -> no brand-only noise
        model = re.sub(r"\s+", " ", (brand + " " + " ".join(toks)).strip())
        key = model.lower()
        if key not in seen and len(model) <= 40:
            seen.add(key)
            out.append(model)
    return out


def _product_url(source_url, handle):
    p = urlsplit(source_url)
    return f"{p.scheme}://{p.netloc}/products/{handle}" if handle else ""


def _feed_products(feed_json, feed_kind, source_url=""):
    """Yield one identity-preserving row per product variant (or one product row when no variants exist)."""
    if feed_kind == "shopify" or (isinstance(feed_json, dict) and "products" in feed_json):
        for p in (feed_json.get("products", []) if isinstance(feed_json, dict) else feed_json):
            title = p.get("title", "")
            tags = p.get("tags", "")
            tag_text = " ".join(tags) if isinstance(tags, list) else str(tags)
            product_id = str(p.get("id") or p.get("handle") or "")
            handle = str(p.get("handle") or "")
            variants = p.get("variants") if isinstance(p.get("variants"), list) else []
            variants = variants or [{}]
            for v in variants:
                yield {
                    "title": title, "extra": (str(p.get("product_type", "")) + " " + tag_text),
                    "source_product_id": product_id, "source_variant_id": str(v.get("id") or product_id),
                    "sku": str(v.get("sku") or v.get("id") or product_id), "barcode": str(v.get("barcode") or ""),
                    "product_url": _product_url(source_url, handle), "vendor": p.get("vendor", ""),
                    "category": str(p.get("product_type") or ""), "attributes": {
                        "option1": v.get("option1"), "option2": v.get("option2"), "option3": v.get("option3"),
                        "variant_title": v.get("title"), "tags": tags,
                    },
                }
    else:  # woocommerce store api: list of products
        for p in (feed_json if isinstance(feed_json, list) else feed_json.get("products", [])):
            cats = p.get("categories", [])
            cat_text = " ".join(c.get("name", "") for c in cats) if isinstance(cats, list) else ""
            product_id = str(p.get("id") or p.get("slug") or "")
            variations = p.get("variations") if isinstance(p.get("variations"), list) else []
            # Store API collection responses frequently expose variation IDs only. Preserve every identity anyway.
            variations = variations or [{}]
            for v in variations:
                vid = str(v.get("id") if isinstance(v, dict) else v or product_id)
                attrs = p.get("attributes") if isinstance(p.get("attributes"), list) else []
                yield {
                    "title": p.get("name", ""), "extra": cat_text,
                    "source_product_id": product_id, "source_variant_id": vid or product_id,
                    "sku": str((v.get("sku") if isinstance(v, dict) else "") or p.get("sku") or vid or product_id),
                    "barcode": str(p.get("gtin") or ""), "product_url": str(p.get("permalink") or ""),
                    "vendor": "", "category": cat_text, "attributes": attrs,
                }


def feed_to_rows(feed_json, feed_kind, org, source_url, part_type):
    """Normalize a public feed into accepted catalog rows with an explicit claimed_compatible_models column."""
    rows = []
    for prod in _feed_products(feed_json, feed_kind, source_url):
        models = extract_models(prod["title"]) or extract_models(prod["extra"])
        if not models:
            continue                                   # no explicit model -> not a usable fitment claim (skip, not fabricate)
        brand = models[0].split()[0]
        rows.append({
            "brand": brand, "raw_title": prod["title"][:200],
            "claimed_compatible_models": "; ".join(models),
            "part_type": part_type, "supplier_part_number": prod["sku"],
            "source_product_id": prod["source_product_id"], "source_variant_id": prod["source_variant_id"],
            "product_url": prod["product_url"], "barcode": prod["barcode"], "vendor": prod["vendor"],
            "product_category": prod["category"], "product_attributes": prod["attributes"],
            "source_url": source_url, "organization": org,
        })
    return rows


def _part_id(row):
    identity = "|".join((row["organization"], row["source_product_id"], row["source_variant_id"],
                         row["supplier_part_number"]))
    return "part:pub:" + hashlib.sha256(identity.encode("utf-8")).hexdigest()[:24]


def _compatibility_type(part_type):
    return {"CASE": "CASE_FIT", "SCREEN_PROTECTOR": "SCREEN_PROTECTOR_FIT",
            "HYDROGEL_FILM": "SCREEN_PROTECTOR_FIT", "DISPLAY_ASSEMBLY": "DISPLAY_MODULE_FIT"}.get(
                part_type, "PART_FIT")


def import_feed(feed_path, feed_kind, org, source_url, category, part_type, idx, source_pack_id, raw_root):
    """Import one downloaded public feed. Returns actual metrics + provenance-bearing artifacts."""
    import json
    feed_json = json.load(open(feed_path, encoding="utf-8"))
    rows = feed_to_rows(feed_json, feed_kind, org, source_url, part_type)
    tier = "TIER_3_SUPPLIER_FITMENT_CLAIM"
    raw_recs, claims, edges, parts, unresolved = [], [], [], {}, []
    resolved = 0
    for i, row in enumerate(rows, 1):
        raw_recs.append({"raw_title": row["raw_title"], "raw_text": "", "raw_fields": row,
                         "source_url": row["product_url"] or source_url, "source_file": feed_path,
                         "row_identity": f"{row['source_product_id']}:{row['source_variant_id']}" or f"row{i}",
                         "collected_at": "2026-08-02T00:00:00Z", "record_type": "SUPPLIER_FITMENT", "parse_status": "OK"})
        exp = ME.expand_claim(row["claimed_compatible_models"], row["brand"])
        pid = _part_id(row)
        parts.setdefault(pid, {"part_id": pid, "part_type": part_type, "source_tier": tier,
                               "source_org": org, "source_product_id": row["source_product_id"],
                               "source_variant_id": row["source_variant_id"], "product_url": row["product_url"],
                               "supplier_sku": row["supplier_part_number"], "barcode": row["barcode"],
                               "title": row["raw_title"], "category": row["product_category"],
                               "attributes": row["product_attributes"]})
        for m in exp["expanded_models"]:
            claim = {"part_id": pid, "source_org": org, "source_product_id": row["source_product_id"],
                     "source_variant_id": row["source_variant_id"], "product_url": row["product_url"],
                     "supplier_sku": row["supplier_part_number"], "original_combined_claim": exp["original_claim"],
                     "expanded_model_token": m, "source_url": source_url, "source_tier": tier}
            r = AR.resolve(m, idx)
            claim.update({"resolution_result": r["match_type"], "unresolved_reason": r.get("ambiguity_reason", ""),
                          "resolved_device_id": (r.get("matched_device") or {}).get("catalog_row_id")})
            claims.append(claim)
            if r["matched_device"] and not r["human_review_required"]:
                resolved += 1
                edges.append({"part_id": pid, "target_device_id": r["matched_device"]["catalog_row_id"],
                              "compatibility_type": _compatibility_type(part_type), "compatibility_level": "UNKNOWN_MISSING_DATA",
                              "strongest_evidence_tier": tier, "confidence": "UNVERIFIED", "verification_status": "UNVERIFIED",
                              "brand": r["matched_device"]["brand"], "commercial_model": r["matched_device"]["commercial_model"],
                              "source_org": org, "source_url": source_url, "source_product_id": row["source_product_id"],
                              "source_variant_id": row["source_variant_id"], "product_url": row["product_url"],
                              "supplier_sku": row["supplier_part_number"], "part_category": category})
            else:
                unresolved.append({"model": m, "part_id": pid, "source_org": org,
                                   "source_product_id": row["source_product_id"], "product_url": row["product_url"],
                                   "reason": r.get("ambiguity_reason") or r["match_type"], "part_category": category})
    before_dedup = len(edges)
    unique_edges = {}
    for edge in edges:
        key = (edge["part_id"], edge["target_device_id"], edge["compatibility_type"])
        unique_edges.setdefault(key, edge)
    edges = list(unique_edges.values())
    stats = RL.write_records(source_pack_id, tier, raw_recs, "scale02c", "pub-01", root=raw_root) if raw_recs else {}
    return {"organization": org, "category": category, "source_url": source_url, "feed_kind": feed_kind,
            "products_with_models": len({r['source_product_id'] for r in rows}), "records_imported": len(raw_recs),
            "supplier_claims": len(claims), "resolved_model_claims": resolved,
            "compatibility_edges_before_dedup": before_dedup, "compatibility_edges": len(edges),
            "duplicate_edges_removed": before_dedup - len(edges), "parts": len(parts),
            "unresolved": len(unresolved), "raw_lake_stats": stats,
            "_edges": edges, "_claims": claims, "_parts": parts, "_unresolved": unresolved}
