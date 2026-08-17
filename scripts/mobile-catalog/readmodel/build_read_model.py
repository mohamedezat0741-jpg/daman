"""Build the DAMAN POS mobile-compatibility DERIVED READ MODEL (production-safe, query-ready).

Reads the real SCALE-02 runtime artifacts (canonical devices + deduped supplier-feed edges + ranked unresolved
models) and emits a SEPARATE, read-only SQLite file `data/mobile-catalog-readmodel.db`. This file is NOT the DAMAN
Dev DB (`daman-pos.db`) — it is never written by the app, needs no migration, and exposes no raw feed rows, contacts,
prices or private supplier data to the UI: only curated device/part/edge identities + fail-closed compatibility
status. Every edge stays Tier-3 UNVERIFIED / UNKNOWN_MISSING_DATA — nothing is promoted to VERIFIED here.

Run:  python scripts/mobile-catalog/readmodel/build_read_model.py
Output (gitignored runtime):  data/mobile-catalog-readmodel.db
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import unicodedata

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
CANON = os.path.join(_ROOT, "data", "mobile-catalog-research", "global-collector-v6-7", "canonical_devices.jsonl")
EDGES = os.path.join(_ROOT, "data", "mobile-catalog-source-acquisition", "sc02d_edges.json")
UNRESOLVED = os.path.join(_ROOT, "data", "mobile-catalog-source-acquisition", "sc02d_unresolved_models.json")
OUT = os.path.join(_ROOT, "data", "mobile-catalog-readmodel.db")
BUILT_AT = "2026-08-03T00:00:00Z"          # deterministic stamp (collection window); avoids nondeterministic builds

# Arabic search aliases so an Arabic-first query resolves to the canonical English identity.
_BRAND_AR = {
    "samsung": ["سامسونج", "سامسونغ", "سامسونق"], "apple": ["ابل", "آبل", "أبل"], "iphone": ["ايفون", "آيفون", "أيفون"],
    "xiaomi": ["شاومي", "شاومى", "مي"], "redmi": ["ريدمي", "ريدمى"], "poco": ["بوكو"], "oppo": ["اوبو", "أوبو"],
    "realme": ["ريلمي", "ريلمى"], "vivo": ["فيفو"], "huawei": ["هواوي", "هواوى"], "honor": ["هونر", "هونور"],
    "infinix": ["انفينكس", "إنفينكس"], "tecno": ["تكنو"], "nokia": ["نوكيا"], "motorola": ["موتورولا", "موتو"],
    "google": ["جوجل", "قوقل"], "pixel": ["بكسل", "بيكسل"], "oneplus": ["ون بلس", "وانبلس"], "galaxy": ["جالكسي", "جلاكسي"],
}
# Arabic part-category words -> so "شاشة A12" / "جراب S24" resolve to the right product group.
_CAT_AR = {
    "display_module_supplier": ["شاشة", "شاشه", "ال سي دي", "شاشات"], "screen_protector_supplier": ["واقي", "حماية", "سكرين", "زجاج"],
    "hydrogel_template_system": ["هيدروجيل", "نانو", "واقي"], "case_accessory_supplier": ["جراب", "كفر", "غطاء", "جرابات"],
    "spare_parts_catalog": ["قطعة", "قطع غيار", "بديل"],
}
_TYPE_AR = {"DISPLAY_MODULE_FIT": ["شاشة"], "SCREEN_PROTECTOR_FIT": ["واقي", "حماية"], "CASE_FIT": ["جراب", "كفر"], "PART_FIT": ["قطعة"]}


def normalize(text: str) -> str:
    """Lowercase, strip diacritics/tatweel, collapse whitespace — for both blobs and queries."""
    if not text:
        return ""
    t = unicodedata.normalize("NFKD", str(text))
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = t.replace("ـ", "").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ى", "ي").replace("ة", "ه")
    t = t.lower()
    return re.sub(r"\s+", " ", t).strip()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def network_variant(model: str) -> str:
    m = model.lower()
    if re.search(r"\b5g\b", m):
        return "5G"
    if re.search(r"\b4g\b", m):
        return "4G"
    return ""


def title_from_url(url: str) -> str:
    slug = url.rstrip("/").split("/")[-1] if url else ""
    slug = re.sub(r"[-_]+", " ", slug).strip()
    return slug.title() if slug else "(بدون عنوان)"


def _brand_aliases(*words):
    out = []
    for w in words:
        for k, al in _BRAND_AR.items():
            if k in (w or "").lower():
                out += al
    return out


def build():
    canon = [json.loads(l) for l in open(CANON, encoding="utf-8")]
    edges = json.load(open(EDGES, encoding="utf-8"))
    unresolved = json.load(open(UNRESOLVED, encoding="utf-8")) if os.path.exists(UNRESOLVED) else []

    # ---- aggregate edges per device and per part ----
    from collections import defaultdict
    dev_claims = defaultdict(int)
    part_rows = {}
    part_devices = defaultdict(set)
    for e in edges:
        dev_claims[e["target_device_id"]] += 1
        pid = e["part_id"]
        part_devices[pid].add(e["target_device_id"])
        if pid not in part_rows:
            part_rows[pid] = {
                "part_id": pid, "source_org": e.get("source_org", ""), "part_category": e.get("part_category", ""),
                "compatibility_type": e.get("compatibility_type", ""), "product_url": e.get("product_url", ""),
                "supplier_sku": e.get("supplier_sku", ""), "source_product_id": e.get("source_product_id", ""),
                "source_variant_id": e.get("source_variant_id", ""),
            }

    if os.path.exists(OUT):
        os.remove(OUT)
    con = sqlite3.connect(OUT)
    con.execute("PRAGMA journal_mode=DELETE")
    cur = con.cursor()
    cur.executescript("""
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE devices(
        catalog_row_id TEXT PRIMARY KEY, brand TEXT, commercial_model TEXT, family TEXT, generation TEXT,
        variant TEXT, region TEXT, network_variant TEXT, model_codes TEXT, product_claim_count INTEGER,
        search_blob TEXT);
    CREATE TABLE parts(
        part_id TEXT PRIMARY KEY, source_org TEXT, part_category TEXT, compatibility_type TEXT, product_url TEXT,
        supplier_sku TEXT, source_product_id TEXT, source_variant_id TEXT, display_title TEXT, device_count INTEGER,
        search_blob TEXT);
    CREATE TABLE edges(
        part_id TEXT, target_device_id TEXT, compatibility_type TEXT, compatibility_level TEXT,
        verification_status TEXT, strongest_evidence_tier TEXT, source_org TEXT, part_category TEXT);
    CREATE TABLE unresolved(
        model TEXT, blocked_claims INTEGER, supplier_count INTEGER, category_value INTEGER,
        egyptian_market_relevance INTEGER, recent_device_relevance INTEGER, suppliers TEXT, unresolved_reason TEXT);
    """)

    # devices
    for d in canon:
        rid = d["catalog_row_id"]
        model = d.get("commercial_model", "")
        codes = d.get("model_codes") or []
        codes = codes if isinstance(codes, list) else [codes]
        blob = " ".join([normalize(model), normalize(d.get("brand", "")), normalize(d.get("family", "")),
                         normalize(" ".join(str(c) for c in codes))] + _brand_aliases(model, d.get("brand", ""), d.get("family", "")))
        cur.execute("INSERT OR REPLACE INTO devices VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    (rid, d.get("brand", ""), model, d.get("family", ""), str(d.get("generation", "")),
                     d.get("variant", ""), d.get("region", ""), network_variant(model),
                     json.dumps(codes, ensure_ascii=False), dev_claims.get(rid, 0), blob))

    # parts (one row per distinct supplier product/variant identity)
    for pid, p in part_rows.items():
        title = title_from_url(p["product_url"])
        cat_ar = _CAT_AR.get(p["part_category"], []) + _TYPE_AR.get(p["compatibility_type"], [])
        blob = " ".join([normalize(title), normalize(p["supplier_sku"]), normalize(p["source_org"]),
                         normalize(p["part_category"])] + [normalize(w) for w in cat_ar])
        cur.execute("INSERT OR REPLACE INTO parts VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    (pid, p["source_org"], p["part_category"], p["compatibility_type"], p["product_url"],
                     p["supplier_sku"], p["source_product_id"], p["source_variant_id"], title,
                     len(part_devices.get(pid, ())), blob))

    # edges
    cur.executemany("INSERT INTO edges VALUES(?,?,?,?,?,?,?,?)",
                    [(e["part_id"], e["target_device_id"], e.get("compatibility_type", ""), e.get("compatibility_level", ""),
                      e.get("verification_status", ""), e.get("strongest_evidence_tier", ""), e.get("source_org", ""),
                      e.get("part_category", "")) for e in edges])

    # unresolved
    cur.executemany("INSERT INTO unresolved VALUES(?,?,?,?,?,?,?,?)",
                    [(u.get("model", ""), int(u.get("blocked_claims", 0) or 0), int(u.get("supplier_count", 0) or 0),
                      int(u.get("category_value", 0) or 0), int(u.get("egyptian_market_relevance", 0) or 0),
                      int(u.get("recent_device_relevance", 0) or 0), u.get("suppliers", ""), u.get("unresolved_reason", ""))
                     for u in unresolved if isinstance(u, dict) and u.get("model")])

    cur.executescript("""
    CREATE INDEX idx_edges_device ON edges(target_device_id);
    CREATE INDEX idx_edges_part ON edges(part_id);
    CREATE INDEX idx_edges_cat ON edges(part_category);
    CREATE INDEX idx_devices_blob ON devices(search_blob);
    CREATE INDEX idx_parts_blob ON parts(search_blob);
    CREATE INDEX idx_parts_cat ON parts(part_category);
    """)
    meta = {
        "built_at": BUILT_AT, "schema_version": "1",
        "canonical_devices": str(len(canon)), "edges": str(len(edges)), "parts": str(len(part_rows)),
        "unresolved_models": str(len(unresolved)),
        "edges_source_sha256": sha256_file(EDGES), "canonical_source_sha256": sha256_file(CANON),
        "integrity": "all edges TIER_3 UNVERIFIED UNKNOWN_MISSING_DATA; no VERIFIED promotion; no Dev DB write",
    }
    cur.executemany("INSERT INTO meta VALUES(?,?)", list(meta.items()))
    con.commit()
    con.close()
    print(json.dumps({"output": OUT, **meta}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    build()
