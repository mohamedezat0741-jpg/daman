"""Generate the SCALE-02B acquisition plan (runtime JSON, gitignored).

Ranks discovered candidate source packs by expected contribution toward the SCALE-02 real-data gates and produces
optimistic/conservative scenarios, minimum-packs-required, blocked-source accounting, and a recommended first-10.

STRICT SEPARATION: `actual_current` holds the only real, imported quantities. Everything under `projected_*` is a
planning estimate — never imported, never counted as real data. No external messages. No Dev DB writes.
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
from inbox import discovery_seed as DS, run_acquisition as RA
from inbox.run_gaps_dashboard import BASELINE

OUT = os.path.join("data", "mobile-catalog-source-acquisition")
_PRIORITY_RANK = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
# recommended first-10 balanced mix (directive): 4 hydrogel, 3 display, 1 protector, 1 case, 1 official
_FIRST10_MIX = [("hydrogel_template_system", 4), ("display_module_supplier", 3),
                ("screen_protector_supplier", 1), ("case_accessory_supplier", 1), ("official_device_evidence", 1)]


def _rank_key(r):
    return (_PRIORITY_RANK.get(r["acquisition_priority"], 9), -r["estimated_fitment_claims"])


def _has_contact(r):
    return any(str(r.get(k, "")).strip() for k in ("contact_email", "WhatsApp", "Telegram"))


def build(out=OUT):
    records = DS.build_records()
    ranked = sorted(records, key=_rank_key)
    ev = RA.evaluate_gates(dict(BASELINE))
    missing = ev["missing_quantities"]
    claim_gap = missing.get("supplier_fitment_claims", 0)
    edge_gap = missing.get("compatibility_edges", 0)

    # cumulative projection until both crown gates are covered -> minimum packs required
    cum_claims = cum_edges = 0
    min_packs = 0
    prioritized = []
    for r in ranked:
        c, e = r["estimated_fitment_claims"], r["estimated_compatibility_edges"]
        cum_claims += c; cum_edges += e
        prioritized.append({
            "source_candidate_id": r["source_candidate_id"], "organization": r["organization"],
            "source_category": r["source_category"], "priority": r["acquisition_priority"],
            "projected_fitment_claims": c, "projected_edges": e,
            "cumulative_projected_claims": cum_claims, "cumulative_projected_edges": cum_edges,
        })
        if min_packs == 0 and cum_claims >= claim_gap and cum_edges >= edge_gap:
            min_packs = len(prioritized)

    # scenarios (conservative = rows_min-scaled, optimistic = full estimate)
    conservative = sum(int(r["estimated_fitment_claims"] * (r["estimated_rows_min"] / max(r["estimated_rows_max"], 1)))
                       for r in records)
    optimistic = sum(r["estimated_fitment_claims"] for r in records)

    # first-10 balanced recommendation
    first10, used = [], set()
    for cat, n in _FIRST10_MIX:
        picks = [r for r in ranked if r["source_category"] == cat and r["source_candidate_id"] not in used][:n]
        for r in picks:
            used.add(r["source_candidate_id"])
            first10.append({
                "source_candidate_id": r["source_candidate_id"], "organization": r["organization"],
                "category": r["source_category"], "why_selected":
                    f"{r['acquisition_priority']} priority {r['source_category'].replace('_', ' ')}; {r['notes']}",
                "expected_rows": r["estimated_rows_max"], "expected_claims": r["estimated_fitment_claims"],
                "expected_edges": r["estimated_compatibility_edges"], "catalog_format": r["expected_catalog_format"],
                "contact_availability": "public contact not yet sourced — outreach draft ready" if not _has_contact(r) else "contact on file",
                "immediate_next_action": "prepare category outreach draft; operator obtains public contact, then move CONTACT_DRAFT_READY",
                "discovery_evidence_url": r["discovery_evidence_url"],
            })

    plan = {
        "disclaimer": "projected_* are PLANNING ESTIMATES ONLY — never imported, never counted as real data. "
                      "actual_current holds the only real quantities.",
        "actual_current": dict(BASELINE),
        "minimum_gates": RA.GATES,
        "missing_quantities": missing,
        "gate_status": ev["status"],
        "candidate_count": len(records),
        "prioritized_source_packs": prioritized,
        "projected_expected_contribution_note": "per-pack projected_fitment_claims / projected_edges above",
        "projected_cumulative_totals": {"fitment_claims": cum_claims, "compatibility_edges": cum_edges},
        "minimum_packs_required_for_crown_gates": min_packs or None,
        "scenarios": {"optimistic_projected_claims": optimistic, "conservative_projected_claims": conservative},
        "sources_blocked_by_missing_contact": sum(1 for r in records if not _has_contact(r)),
        "sources_blocked_by_network": 0,
        "network_status": "AVAILABLE — discovery performed via public web search; contacts still require public sourcing",
        "recommended_first_10_contacts": first10,
    }
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "acquisition_plan.json"), "w", encoding="utf-8") as f:
        json.dump(plan, f, ensure_ascii=False, indent=2)
    return plan


def main():
    os.chdir(_ROOT)
    p = build()
    summary = {k: p[k] for k in ("gate_status", "candidate_count", "minimum_packs_required_for_crown_gates",
                                 "sources_blocked_by_missing_contact", "sources_blocked_by_network")}
    summary["projected_cumulative_totals"] = p["projected_cumulative_totals"]
    summary["first_10"] = [f"{x['organization']} ({x['category']})" for x in p["recommended_first_10_contacts"]]
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
