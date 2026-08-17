"""SCALE-02E endpoint-breadth closure runner (discovery-only).

Probes concrete public product-feed endpoints for newly discovered, attributable store domains, records the real
HTTP result + final redirect + timestamp, deduplicates against the 27 already-discovered organizations, and reports
whether >= 13 new distinct endpoints (>= 40 total) were found. Anonymous, read-only, shallow. No deep re-import of
existing sources, no Dev DB writes, no external messages. Runtime outputs are gitignored.
"""
from __future__ import annotations

import datetime
import json
import os
import sys
import urllib.request

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
from inbox import sc02e_endpoint_discovery as ED
from inbox.sc02d_audit import write_xlsx

OUT = os.path.join(_ROOT, "data", "mobile-catalog-source-acquisition")
PREVIOUS_DISCOVERED = 27
GATE_NEW, GATE_TOTAL = 13, 40

# the 27 organizations already discovered in SCALE-02D (registrable domains) — for dedup
EXISTING_DOMAINS = [
    "jiutustore.com", "tpuprotector.com", "diyfixtool.com", "displaymodule.com", "oriwhiz.com", "forwardtools.com",
    "iphonescreenwholesale.com", "coeven.com", "gtelglass.com", "nillkin.com", "lovingcase.com", "spigen.com",
    "ringkestore.com", "otterbox.eu", "irepart.com", "mmwholesale.com", "entrowholesale.com", "nobilitywireless.com",
    "2valor.com", "phonepartpro.com", "repairpartsusa.com", "ubreakifix.com", "runsuncase.com", "mous.com",
    "wholesalehunch.com", "cellphonepartscanada.com", "cellphoneandparts.com",
]

# newly discovered, real, attributable candidate store domains (org, domain, category, attribution_evidence_url)
CANDIDATES = [
    ("iService India", "iserviceindia.in", "spare_parts_catalog", "https://www.iserviceindia.in/parts/mobile"),
    ("YCOM Mobiles", "ycommobiles.com", "spare_parts_catalog", "https://www.ycommobiles.com/"),
    ("Zeespares", "zeespares.in", "spare_parts_catalog", "https://zeespares.in/"),
    ("Mobile E Mart", "mobileemart.com", "spare_parts_catalog", "https://www.mobileemart.com/"),
    ("MMT Mobiles", "mmtmobiles.com", "spare_parts_catalog", "https://mmtmobiles.com/"),
    ("PhoneShark", "phoneshark.ae", "spare_parts_catalog", "https://phoneshark.ae/"),
    ("CellCore", "cellcore.ae", "spare_parts_catalog", "https://cellcore.ae/"),
    ("ZAGG", "zagg.com", "screen_protector_supplier", "https://www.zagg.com/cases/"),
    ("Rokform", "rokform.com", "case_accessory_supplier", "https://www.rokform.com/"),
    ("Sonix", "shopsonix.com", "case_accessory_supplier", "https://shopsonix.com/collections/phone-cases"),
    ("Burga", "burga.us", "case_accessory_supplier", "https://burga.us/collections/all"),
    ("Smartish", "smartish.com", "case_accessory_supplier", "https://smartish.com/"),
    ("Benks", "benks.com", "case_accessory_supplier", "https://www.benks.com/collections/phone-case"),
    ("Snakehive", "snakehive.com", "case_accessory_supplier", "https://www.snakehive.com/collections/screen-camera-lens-protectors"),
    ("cellhelmet", "cellhelmet.com", "screen_protector_supplier", "https://www.cellhelmet.com/"),
    ("PureGear", "pure-gear.com", "screen_protector_supplier", "https://www.pure-gear.com/screen-protection"),
    ("MyBat Pro", "mybat.com", "screen_protector_supplier", "https://www.mybat.com/collections/all-screen-protectors"),
    ("The Pixel Case", "thepixelcase.com", "case_accessory_supplier", "https://thepixelcase.com/"),
    ("Cellspare", "cellspare.com", "spare_parts_catalog", "https://www.cellspare.com/"),
    ("SpainSellers", "spainsellers.com", "spare_parts_catalog", "https://www.spainsellers.com/en/mobile-spare-parts/"),
    ("RepairBase EU", "repairbase.eu", "spare_parts_catalog", "https://repairbase.eu/"),
    ("FixShop EU", "fixshop.eu", "spare_parts_catalog", "https://www.fixshop.eu/"),
    ("Phone-Parts EU", "phone-parts.eu", "spare_parts_catalog", "https://phone-parts.eu/"),
    ("Parts4Repair", "parts4repair.com", "spare_parts_catalog", "https://www.parts4repair.com/"),
    ("Benks Global", "benks.com", "case_accessory_supplier", "https://www.benks.com/"),  # dedup check (same as Benks)
    # second discovery batch (safety margin)
    ("Velvet Caviar", "velvetcaviar.com", "case_accessory_supplier", "https://velvetcaviar.com/collections/glam-cases-covers"),
    ("Skinnydip London", "skinnydiplondon.com", "case_accessory_supplier", "https://www.skinnydiplondon.com/collections/phone-cases"),
    ("TORRAS", "torraslife.com", "case_accessory_supplier", "https://torraslife.com/"),
    ("ESR", "esrtech.com", "screen_protector_supplier", "https://www.esrtech.com/collections/screen-protector"),
    ("MAGIC JOHN", "magicjohn.com", "screen_protector_supplier", "https://magicjohn.com/collections/screen-protectors"),
    ("MyPhoneCase", "myphonecase.com", "case_accessory_supplier", "https://www.myphonecase.com/"),
    ("Parts4Cells", "parts4cells.com", "spare_parts_catalog", "https://parts4cells.com/"),
    ("DeviceParts", "deviceparts.com", "spare_parts_catalog", "https://www.deviceparts.com/"),
    ("eTech Parts", "etechparts.com", "spare_parts_catalog", "https://www.etechparts.com/"),
    ("Phone LCD Parts", "phonelcdparts.com", "display_module_supplier", "https://www.phonelcdparts.com/"),
    ("REWA", "rewa.tech", "spare_parts_catalog", "https://shop.rewa.tech/"),
    ("Injured Gadgets", "injuredgadgets.com", "spare_parts_catalog", "https://www.injuredgadgets.com/"),
]

_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36"


def _now():
    return datetime.datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def probe(url, timeout=20):
    """One concrete anonymous GET. Returns (status, content_type, final_url, products_found)."""
    req = urllib.request.Request(url, headers={"User-Agent": _UA, "Accept": "application/json, */*"}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read(200000)
            ct = r.headers.get("content-type", "")
            final = r.geturl()
            n = 0
            if "json" in ct.lower():
                try:
                    data = json.loads(body.decode("utf-8-sig", "replace"))
                    prods = data.get("products", data) if isinstance(data, dict) else data
                    n = len(prods) if isinstance(prods, list) else 0
                except Exception:
                    n = 0
            return r.status, ct, final, n
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("content-type", ""), url, 0
    except Exception:
        return 0, "", url, 0


def discover():
    rows, seen = [], set()
    for org, domain, category, attribution in CANDIDATES:
        best = None
        for family, path in ED.ENDPOINT_FAMILIES:
            endpoint = f"https://{domain}{path}"
            status, ct, final, n = probe(endpoint)
            cls = ED.classify_probe(status, ct, n)
            rec = {"organization": org, "store_domain": domain, "endpoint_url": endpoint, "endpoint_family": family,
                   "attribution_evidence_url": attribution, "http_status": status, "content_type": ct,
                   "usable": cls["usable"], "is_endpoint": cls["is_endpoint"], "final_url": final,
                   "discovery_timestamp": _now(), "failure_reason": "" if cls["usable"] else cls["reason"],
                   "products_found": n, "category": category}
            if cls["usable"]:
                best = rec
                break
            if best is None or (rec["is_endpoint"] and not best["is_endpoint"]):
                best = rec
        # dedup accounting
        dup_of = ED.is_duplicate(best["endpoint_url"], best.get("final_url", ""), EXISTING_DOMAINS, seen)
        best["duplicate_of"] = dup_of
        counted = bool(best["usable"]) and not dup_of
        best["counted_in_discovered_gate"] = "yes" if counted else "no"
        if counted:
            seen.add(ED.dedup_key(best["endpoint_url"], best.get("final_url", "")))
        rows.append(best)
    return rows


def main():
    os.makedirs(OUT, exist_ok=True)
    rows = discover()
    counted = [r for r in rows if r["counted_in_discovered_gate"] == "yes"]
    duplicates = [r for r in rows if r["duplicate_of"]]
    new_distinct = len(counted)
    total = PREVIOUS_DISCOVERED + new_distinct
    gate = {
        "previous_discovered_endpoints": PREVIOUS_DISCOVERED,
        "new_distinct_attributable_endpoints": new_distinct,
        "total_discovered_endpoints": total,
        "candidates_probed": len(rows),
        "gates": {
            "new_distinct_endpoints": {"required": GATE_NEW, "actual": new_distinct, "pass": new_distinct >= GATE_NEW},
            "total_discovered_endpoints": {"required": GATE_TOTAL, "actual": total, "pass": total >= GATE_TOTAL},
        },
        "status": ("GMC_SCALE_02E_ENDPOINT_BREADTH_CLOSED" if (new_distinct >= GATE_NEW and total >= GATE_TOTAL)
                   else "GMC_SCALE_02E_BLOCKED_ENDPOINT_BREADTH_SHORTAGE"),
        "counted_organizations": [r["organization"] for r in counted],
    }
    write_xlsx(os.path.join(OUT, "sc02e_new_endpoint_discovery.xlsx"), {"endpoints": rows})
    write_xlsx(os.path.join(OUT, "sc02e_duplicate_endpoint_review.xlsx"),
               {"duplicates": duplicates or [{"status": "NO_DUPLICATES"}]})
    with open(os.path.join(OUT, "sc02e_endpoint_gate_report.json"), "w", encoding="utf-8") as f:
        json.dump(gate, f, ensure_ascii=False, indent=2)
    print(json.dumps(gate, ensure_ascii=False, indent=2))
    return 0 if gate["status"] == "GMC_SCALE_02E_ENDPOINT_BREADTH_CLOSED" else 9


if __name__ == "__main__":
    raise SystemExit(main())
