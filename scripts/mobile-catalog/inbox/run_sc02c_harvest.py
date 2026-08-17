"""SCALE-02C live harvest (network): re-audit candidates, enrich PUBLIC contacts with provenance, and discover +
download PUBLIC product feeds. Read-only public access only — no login/paywall/credential bypass, nothing sent.

All outputs are written to the gitignored runtime store. Every contact/catalog value carries the exact source URL and
retrieval time. Nothing is fabricated: a value is recorded only if it was literally present on a fetched public page.
"""
from __future__ import annotations

import concurrent.futures as cf
import datetime
import json
import os
import re
import subprocess
import sys
from urllib.parse import urlparse

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
from inbox import discovery_seed as DS, reaudit as RA, contact_provenance as CP, catalog_harvest as CH

OUT = os.path.join("data", "mobile-catalog-source-acquisition")
PUB_INBOX = os.path.join("data", "mobile-catalog-public-inbox")
_NOW = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()

_MAILTO = re.compile(r"mailto:([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})", re.I)
_TEL = re.compile(r"tel:([+0-9()\-\s]{6,20})", re.I)
_WA = re.compile(r"(?:wa\.me/|api\.whatsapp\.com/send\?phone=)(\+?\d{7,15})", re.I)
_TG = re.compile(r"t\.me/([A-Za-z0-9_]{4,32})", re.I)


def _curl(url, out_file=None, head=False, timeout=12):
    args = ["curl", "-sSL", "--max-time", str(timeout), "-w", "%{http_code} %{content_type}"]
    if head:
        args += ["-I"]
    args += ["-o", out_file or os.devnull, url]
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=timeout + 6)
        p = r.stdout.strip().split()
        return (p[0] if p else "0"), (p[1] if len(p) > 1 else "")
    except Exception:
        return "0", ""


def _fetch_text(url, timeout=12):
    import tempfile
    fn = tempfile.mktemp(suffix=".html")
    code, ct = _curl(url, out_file=fn, timeout=timeout)
    txt = ""
    if code == "200" and os.path.exists(fn):
        try:
            txt = open(fn, encoding="utf-8", errors="replace").read()
        except Exception:
            txt = ""
    try:
        os.remove(fn)
    except OSError:
        pass
    return code, txt


def _host(url):
    return urlparse(url).netloc.lower()


def audit_one(org_rec):
    web = org_rec.get("website", "")
    ev = org_rec.get("discovery_evidence_url", "")
    is_market = org_rec.get("source_tier_candidate") == "MARKETPLACE_AGGREGATOR" or org_rec.get("source_category") == "marketplace_aggregator"
    resolves = False
    for u in (web, ev):
        if u:
            code, _ = _curl(u, head=True, timeout=12)
            if code.startswith(("2", "3")):
                resolves = True
                break
    state = RA.audit_state_for(resolves, is_market, out_of_scope=False, identity_confirmed=bool(web or ev))
    return {"organization": org_rec.get("organization"), "website": web, "category": org_rec.get("source_category"),
            "evidence_urls": org_rec.get("evidence_urls", [ev]), "url_resolves": resolves, "audit_state": state,
            "source_tier_candidate": org_rec.get("source_tier_candidate")}


def contacts_for(org_rec):
    web = org_rec.get("website", "")
    if not web or org_rec.get("source_tier_candidate") == "MARKETPLACE_AGGREGATOR":
        return []
    host = _host(web)
    base = f"https://{host}"
    found, seen = [], set()
    for path in ("", "/contact", "/contact-us", "/pages/contact", "/contact-us/"):
        url = base + path
        code, html = _fetch_text(url, timeout=12)
        if code != "200" or not html:
            continue
        def add(ctype, value, extraction, conf):
            k = (ctype, value)
            if k in seen or not value:
                return
            seen.add(k)
            found.append({"organization": org_rec.get("organization"), "contact_type": ctype, "value": value,
                          "public_source_url": url, "retrieved_at": _NOW, "extraction": extraction,
                          "verification_status": "VERIFIED_PUBLIC", "org_match_confidence": conf})
        for e in set(_MAILTO.findall(html)):
            conf = 0.95 if e.split("@")[-1].lower() in host else 0.7
            add("email", e.lower(), "mailto_link", conf)
        for w in set(_WA.findall(html)):
            add("whatsapp", w, "wa_me_link", 0.85)
        for t in set(_TG.findall(html)):
            if t.lower() not in ("share", "iv"):
                add("telegram", t, "t_me_link", 0.8)
        for ph in set(_TEL.findall(html)):
            add("telephone", re.sub(r"\s+", "", ph), "tel_link", 0.8)
        if path and "/contact" in path.lower():
            add("contact_page", url, "page_url", 0.9)
        if found and path == "":
            continue                                    # homepage scanned; still check /contact for more
    return found


_FEED_PATHS = [("shopify", "/products.json?limit=250"), ("woo", "/wp-json/wc/store/v1/products?per_page=100")]
_PART_TYPE = {"display_module_supplier": "DISPLAY_ASSEMBLY", "screen_protector_supplier": "SCREEN_PROTECTOR",
              "hydrogel_template_system": "HYDROGEL_FILM", "case_accessory_supplier": "CASE",
              "spare_parts_catalog": "SPARE_PART"}


def feed_for(org_rec):
    web = org_rec.get("website", "")
    cat = org_rec.get("source_category", "")
    if not web or org_rec.get("source_tier_candidate") == "MARKETPLACE_AGGREGATOR":
        return None
    host = _host(web)
    org = org_rec.get("organization")
    for kind, path in _FEED_PATHS:
        url = f"https://{host}{path}"
        dest_dir = os.path.join(PUB_INBOX, re.sub(r"[^A-Za-z0-9]+", "_", org))
        os.makedirs(dest_dir, exist_ok=True)
        fn = os.path.join(dest_dir, "feed.json")
        code, ct = _curl(url, out_file=fn, timeout=40)
        if code == "200" and "json" in ct.lower() and os.path.exists(fn):
            try:
                data = json.load(open(fn, encoding="utf-8"))
            except Exception:
                continue
            prods = data.get("products", data) if isinstance(data, dict) else data
            if isinstance(prods, list) and len(prods) >= 5:
                rec = {"organization": org, "catalog_url": url, "file_type": ("SHOPIFY_PRODUCTS_JSON" if kind == "shopify" else "WOOCOMMERCE_STORE_API"),
                       "category": cat, "estimated_rows": len(prods), "public_access_evidence": f"HTTP 200 {ct}, no auth header, public storefront endpoint",
                       "usage_licensing_note": "public storefront product feed (read-only); attribute source; not resold",
                       "download_status": "DOWNLOADED", "verification_result": "PENDING_VERIFY",
                       "requires_login": False, "paywalled": False, "private_api": False, "credential_used": False,
                       "feed_kind": kind, "part_type": _PART_TYPE.get(cat, "PART"), "local_file": fn, "retrieved_at": _NOW}
                json.dump({"catalog_url": url, "retrieved_at": _NOW, "organization": org, "public_access_evidence": rec["public_access_evidence"]},
                          open(os.path.join(dest_dir, "source_pack.json"), "w", encoding="utf-8"))
                return rec
    return None


def main():
    os.chdir(_ROOT)
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(PUB_INBOX, exist_ok=True)
    records = DS.build_records()
    merged, dupreport = RA.resolve_duplicates(records)

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        audits = list(ex.map(audit_one, merged))
        contact_lists = list(ex.map(contacts_for, merged))
        feeds = list(ex.map(feed_for, merged))

    contacts = [c for lst in contact_lists for c in lst]
    contacts = [c for c in contacts if not CP.validate_contact(c)]           # keep only well-formed, provenance-bearing
    catalogs = [f for f in feeds if f and not CH.validate_catalog(f)]
    dead = [a for a in audits if a["audit_state"] in ("DEAD_URL", "UNRESOLVED_IDENTITY", "REVIEW_REQUIRED", "OUT_OF_SCOPE")]

    orgs_with_contact = sorted({c["organization"] for c in contacts if c["verification_status"] == "VERIFIED_PUBLIC"})

    def w(name, obj):
        json.dump(obj, open(os.path.join(OUT, name), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    w("reaudit.json", audits)
    w("verified_public_contacts.json", contacts)
    w("public_catalog_candidates.json", catalogs)
    w("duplicate_candidate_review.json", dupreport)
    w("dead_or_unresolved_sources.json", dead)

    summary = {"candidates_reaudited": len(records), "orgs_after_dedup": len(merged), "duplicates_resolved": len(dupreport),
               "verified_public_contacts": len(contacts), "orgs_with_verified_contact": len(orgs_with_contact),
               "public_catalog_candidates": len(catalogs), "dead_or_unresolved": len(dead),
               "audit_states": {s: sum(1 for a in audits if a["audit_state"] == s) for s in RA.AUDIT_STATES}}
    json.dump(summary, open(os.path.join(OUT, "sc02c_harvest_summary.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
