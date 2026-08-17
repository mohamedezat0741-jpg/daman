"""SCALE-02C real inbox import: verify + import the downloaded PUBLIC feeds into ACTUAL supplier claims and
compatibility edges (fail-closed resolution against the canonical catalog). Writes actual metrics with provenance.

ACTUAL results only — no projections here. A feed that yields zero model-bearing rows is REJECTED (never an empty
successful pack). Synthetic/fabricated/Dev-DB writes are all zero by construction. Runtime outputs are gitignored.
"""
from __future__ import annotations

import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog", "global-collector"))
from inbox import public_feed_intake as PFI, catalog_harvest as CH
from v70 import model_alias_resolver as AR

OUT = os.path.join("data", "mobile-catalog-source-acquisition")
PUB_INBOX = os.path.join("data", "mobile-catalog-public-inbox")
RAW = os.path.join(PUB_INBOX, "raw-lake")
V67 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-7", "canonical_devices.jsonl")


def build():
    os.chdir(_ROOT)
    cat_path = os.path.join(OUT, "public_catalog_candidates.json")
    catalogs = json.load(open(cat_path, encoding="utf-8")) if os.path.exists(cat_path) else []
    canon = [json.loads(l) for l in open(V67, encoding="utf-8")]
    idx = AR.build_index(canon)
    os.makedirs(RAW, exist_ok=True)

    per_feed, all_edges = [], []
    tot = {"files_imported": 0, "records_imported": 0, "supplier_claims": 0, "resolved_model_claims": 0,
           "compatibility_edges": 0, "parts": 0, "unresolved": 0}
    for c in catalogs:
        if not CH.is_importable(c) or not os.path.exists(c.get("local_file", "")):
            c["verification_result"] = "REJECTED_NOT_IMPORTABLE"; continue
        spid = "sp_pub_" + "".join(ch for ch in c["organization"].lower() if ch.isalnum())[:24]
        r = PFI.import_feed(c["local_file"], c["feed_kind"], c["organization"], c["catalog_url"],
                            c["category"], c.get("part_type", "PART"), idx, spid, RAW)
        if r["records_imported"] == 0:
            c["verification_result"] = "REJECTED_NO_MODEL_ROWS"           # no empty successful pack
            c["download_status"] = "REJECTED"
            continue
        c["verification_result"] = "IMPORTED"; c["download_status"] = "IMPORTED"
        c["imported_records"] = r["records_imported"]; c["imported_claims"] = r["supplier_claims"]
        c["imported_edges"] = r["compatibility_edges"]
        tot["files_imported"] += 1
        for k in ("records_imported", "supplier_claims", "resolved_model_claims", "compatibility_edges", "parts", "unresolved"):
            tot[k] += r[k]
        all_edges.extend(r["_edges"])
        per_feed.append({k: r[k] for k in ("organization", "category", "source_url", "feed_kind", "products_with_models",
                                           "records_imported", "supplier_claims", "resolved_model_claims",
                                           "compatibility_edges", "parts", "unresolved")})

    actual = {
        "note": "ACTUAL imported real data from PUBLIC feeds (read-only, no bypass). Not projections.",
        "files_imported": tot["files_imported"], "records_imported": tot["records_imported"],
        "supplier_claims_added": tot["supplier_claims"], "resolved_model_claims_added": tot["resolved_model_claims"],
        "compatibility_edges_added": tot["compatibility_edges"], "parts_added": tot["parts"],
        "unresolved_quarantined": tot["unresolved"], "synthetic_records": 0, "fabricated_records": 0, "dev_db_writes": 0,
        "per_feed": per_feed,
    }
    json.dump(actual, open(os.path.join(OUT, "sc02c_actual_metrics.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    json.dump(all_edges, open(os.path.join(OUT, "sc02c_imported_edges.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    json.dump(catalogs, open(os.path.join(OUT, "public_catalog_candidates.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return actual


def main():
    a = build()
    print(json.dumps({k: a[k] for k in ("files_imported", "records_imported", "supplier_claims_added",
                                        "resolved_model_claims_added", "compatibility_edges_added", "parts_added",
                                        "unresolved_quarantined", "synthetic_records", "fabricated_records", "dev_db_writes")},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
