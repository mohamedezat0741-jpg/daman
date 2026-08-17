"""SCALE-02C candidate re-audit + duplicate-organization resolution.

Collapses candidate records that are the SAME real organization behind multiple sites/product pages into one org with
multiple evidence URLs, and models the re-audit state for each. Deterministic; no network here (the harvester feeds it
live URL-resolution results). No Dev DB writes.
"""
from __future__ import annotations

import re

AUDIT_STATES = ("VERIFIED_REAL_ORGANIZATION", "VERIFIED_MARKETPLACE_ONLY", "DUPLICATE_ORGANIZATION",
                "UNRESOLVED_IDENTITY", "DEAD_URL", "OUT_OF_SCOPE", "REVIEW_REQUIRED")

# explicit known-duplicate merges (same org, multiple sites/brands) — directive-named plus safe extensions
KNOWN_MERGES = {
    "mietubl": ["mietubl", "mietubl machine", "mietublmachine", "hydrogelmachine"],
    "jiutu": ["jiutu", "jiutu oled machine"],
    "hishell": ["hishell", "hishell (shenzhen gobay)", "phonecase.cn"],
    "gsmarena": ["gsmarena", "gsmarena model-code guide"],
}
_SUFFIXES = (" co., ltd", " co.,ltd", " co ltd", " ltd", " inc", " llc", " gmbh", " technology", " electronics",
             " machine", " oled machine", " (china phonefix)", " (shenzhen gobay)", " (ss)", " model-code guide",
             " support", " parts", " (parts)", " w.l.l")


def canonical_org_key(name: str) -> str:
    n = (name or "").strip().lower()
    for s in _SUFFIXES:
        if n.endswith(s):
            n = n[: -len(s)].strip()
    # apply explicit merge map
    for target, variants in KNOWN_MERGES.items():
        if n in variants or (name or "").strip().lower() in variants:
            return target
    n = re.sub(r"[^a-z0-9]+", "", n)
    return n


def group_duplicates(records):
    """Return {canonical_key: [records]} grouping same-organization candidates."""
    groups = {}
    for r in records:
        groups.setdefault(canonical_org_key(r.get("organization", "")), []).append(r)
    return groups


def resolve_duplicates(records):
    """Merge duplicate organizations: keep one record per org with a merged evidence_urls list.
    Returns (merged_records, duplicate_report)."""
    groups = group_duplicates(records)
    merged, dupreport = [], []
    for key, recs in groups.items():
        if len(recs) == 1:
            merged.append(dict(recs[0], evidence_urls=[recs[0].get("discovery_evidence_url", "")]))
            continue
        primary = sorted(recs, key=lambda r: (r.get("website", "") == "", len(r.get("website", ""))))[0]
        evidence = [x.get("discovery_evidence_url", "") for x in recs if x.get("discovery_evidence_url")]
        merged.append(dict(primary, evidence_urls=evidence, merged_from=[x.get("organization") for x in recs]))
        dupreport.append({"canonical_key": key, "kept": primary.get("organization"),
                          "merged": [x.get("organization") for x in recs], "count": len(recs)})
    return merged, dupreport


def audit_state_for(url_resolves: bool, is_marketplace: bool, out_of_scope: bool = False,
                    identity_confirmed: bool = True) -> str:
    if out_of_scope:
        return "OUT_OF_SCOPE"
    if not url_resolves:
        return "DEAD_URL"
    if not identity_confirmed:
        return "UNRESOLVED_IDENTITY"
    if is_marketplace:
        return "VERIFIED_MARKETPLACE_ONLY"
    return "VERIFIED_REAL_ORGANIZATION"
