"""SCALE-02C runtime exporters: build the operator xlsx workbooks from the gitignored harvest/import JSON.

Produces first_10_manual_outreach.xlsx, verified_public_contacts.xlsx, public_catalog_candidates.xlsx,
duplicate_candidate_review.xlsx, dead_or_unresolved_sources.xlsx. Nothing is sent. All outputs are gitignored runtime.
"""
from __future__ import annotations

import datetime
import json
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(_HERE)))
for _p in ("", _HERE):
    while _p in sys.path:
        sys.path.remove(_p)
sys.path.insert(0, os.path.join(_ROOT, "scripts", "mobile-catalog"))
from inbox import discovery_seed as DS

OUT = os.path.join("data", "mobile-catalog-source-acquisition")
_DRAFT = {"hydrogel_template_system": "HYDROGEL_VENDOR_REQUEST_EN.md", "display_module_supplier": "DISPLAY_SUPPLIER_REQUEST_EN.md",
          "screen_protector_supplier": "CASE_PROTECTOR_REQUEST_EN.md", "case_accessory_supplier": "CASE_PROTECTOR_REQUEST_EN.md",
          "official_device_evidence": "OFFICIAL_DISTRIBUTOR_REQUEST_EN.md", "spare_parts_catalog": "DISPLAY_SUPPLIER_REQUEST_EN.md"}
_FORMATS = "XLSX / CSV / TSV / JSON / exported-DB / ZIP / saved-HTML (PDF only if no structured export)"
_MIX = [("hydrogel_template_system", 4), ("display_module_supplier", 3), ("screen_protector_supplier", 1),
        ("case_accessory_supplier", 1), ("official_device_evidence", 1)]
_RANK = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
_CH_PREF = {"email": 0, "whatsapp": 1, "telegram": 2, "telephone": 3, "contact_page": 4}


def _load(name, default):
    p = os.path.join(OUT, name)
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else default


def _best_contact(contacts_by_org, org):
    lst = contacts_by_org.get(org, [])
    if not lst:
        return None
    return sorted(lst, key=lambda c: _CH_PREF.get(c["contact_type"], 9))[0]


def build_first_10(follow_up_days=5):
    seed = {r["organization"]: r for r in DS.build_records()}
    audits = {a["organization"]: a for a in _load("reaudit.json", [])}
    contacts = _load("verified_public_contacts.json", [])
    by_org = {}
    for c in contacts:
        by_org.setdefault(c["organization"], []).append(c)
    followup = (datetime.date.today() + datetime.timedelta(days=follow_up_days)).isoformat()

    def eligible(cat):
        out = []
        for org, r in seed.items():
            if r["source_category"] != cat:
                continue
            a = audits.get(org)
            if a and a["audit_state"] not in ("VERIFIED_REAL_ORGANIZATION", "VERIFIED_MARKETPLACE_ONLY"):
                continue                                    # drop dead/unresolved from the outreach pack
            out.append(r)
        return sorted(out, key=lambda r: (0 if _best_contact(by_org, r["organization"]) else 1,
                                          _RANK.get(r["acquisition_priority"], 9), -r["estimated_fitment_claims"]))

    picks, used = [], set()
    for cat, n in _MIX:
        for r in eligible(cat):
            if len([p for p in picks if p["_cat"] == cat]) >= n:
                break
            if r["organization"] in used:
                continue
            used.add(r["organization"])
            bc = _best_contact(by_org, r["organization"])
            picks.append({
                "organization": r["organization"], "_cat": cat,
                "verified_contact_channel": (f"{bc['contact_type']}: {bc['value']}" if bc else "NONE_YET (operator to source public contact)"),
                "contact_source_url": (bc["public_source_url"] if bc else ""),
                "draft_filename": _DRAFT.get(cat, "SUPPLIER_DATA_REQUEST_EN.md"),
                "personalized_opening": f"Hello {r['organization']} — we admire your {cat.replace('_', ' ')} catalog; DAMAN POS would value an export of your existing model/template data as-is.",
                "requested_catalog_category": cat.replace("_", " "),
                "preferred_formats": _FORMATS,
                "expected_commercial_value": f"~{r['estimated_fitment_claims']} projected fitment claims / ~{r['estimated_compatibility_edges']} projected edges (PROJECTED)",
                "operator_action": "add public contact if missing, then send the named draft manually",
                "follow_up_date": followup,
                "current_state": ("CONTACT_DRAFT_READY" if bc else "QUALIFIED"),
            })
    return picks


def _sheet(wb, title, headers, rows):
    ws = wb.create_sheet(title[:31]) if wb.sheetnames != ["Sheet"] else wb.active
    ws.title = title[:31]
    ws.append(headers)
    for r in rows:
        ws.append([("" if r.get(h) is None else (json.dumps(r[h], ensure_ascii=False) if isinstance(r.get(h), (list, dict)) else r.get(h))) for h in headers])
    ws.freeze_panes = "A2"
    return ws


def main():
    os.chdir(_ROOT)
    import openpyxl
    os.makedirs(OUT, exist_ok=True)

    first10 = build_first_10()
    wb = openpyxl.Workbook()
    _sheet(wb, "first_10_manual_outreach", ["organization", "verified_contact_channel", "contact_source_url",
           "draft_filename", "personalized_opening", "requested_catalog_category", "preferred_formats",
           "expected_commercial_value", "operator_action", "follow_up_date", "current_state"], first10)
    wb.save(os.path.join(OUT, "first_10_manual_outreach.xlsx"))

    def dump(name, headers, rows):
        w = openpyxl.Workbook()
        _sheet(w, name, headers, rows)
        w.save(os.path.join(OUT, name + ".xlsx"))

    dump("verified_public_contacts", ["organization", "contact_type", "value", "public_source_url", "retrieved_at",
                                       "extraction", "verification_status", "org_match_confidence"],
         _load("verified_public_contacts.json", []))
    dump("public_catalog_candidates", ["organization", "catalog_url", "file_type", "category", "estimated_rows",
                                        "public_access_evidence", "usage_licensing_note", "download_status",
                                        "verification_result"], _load("public_catalog_candidates.json", []))
    dump("duplicate_candidate_review", ["canonical_key", "kept", "merged", "count"], _load("duplicate_candidate_review.json", []))
    dump("dead_or_unresolved_sources", ["organization", "website", "category", "url_resolves", "audit_state"],
         _load("dead_or_unresolved_sources.json", []))

    print(json.dumps({"first_10": len(first10), "exports_written": 5,
                      "first_10_with_verified_contact": sum(1 for p in first10 if p["current_state"] == "CONTACT_DRAFT_READY")},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
