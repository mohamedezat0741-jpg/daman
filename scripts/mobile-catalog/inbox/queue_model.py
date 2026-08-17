"""SCALE-02B supplier-acquisition queue model: candidate source schema, the pack-tracking state machine, and
fail-closed validators. No external messages are ever sent from here — this only models and validates queue state.

Integrity rules enforced:
  * a candidate must carry attributable discovery evidence (organization + discovery_evidence_url) — no fabrication;
  * unknown contact fields must stay EMPTY (never guessed);
  * a marketplace / aggregator source may never be a Tier-1 or Tier-2 candidate;
  * only declared state transitions are allowed.
"""
from __future__ import annotations

# ---- pack-tracking state machine -------------------------------------------------
STATES = ["DISCOVERED", "QUALIFIED", "CONTACT_DRAFT_READY", "CONTACTED", "FOLLOWUP_DUE", "CATALOG_PROMISED",
          "PACK_RECEIVED", "VERIFYING", "ACCEPTED", "PARTIAL", "REJECTED", "NO_RESPONSE", "CLOSED"]

TRANSITIONS = {
    "DISCOVERED": {"QUALIFIED", "REJECTED", "CLOSED"},
    "QUALIFIED": {"CONTACT_DRAFT_READY", "REJECTED", "CLOSED"},
    "CONTACT_DRAFT_READY": {"CONTACTED", "CLOSED"},
    "CONTACTED": {"FOLLOWUP_DUE", "CATALOG_PROMISED", "NO_RESPONSE", "REJECTED"},
    "FOLLOWUP_DUE": {"CONTACTED", "CATALOG_PROMISED", "NO_RESPONSE", "CLOSED"},
    "CATALOG_PROMISED": {"PACK_RECEIVED", "FOLLOWUP_DUE", "NO_RESPONSE", "CLOSED"},
    "PACK_RECEIVED": {"VERIFYING", "REJECTED"},
    "VERIFYING": {"ACCEPTED", "PARTIAL", "REJECTED"},
    "ACCEPTED": {"CLOSED"},
    "PARTIAL": {"VERIFYING", "CLOSED"},
    "REJECTED": {"CLOSED"},
    "NO_RESPONSE": {"FOLLOWUP_DUE", "CLOSED"},
    "CLOSED": set(),
}

# ---- candidate source record -----------------------------------------------------
REQUIRED_FIELDS = [
    "source_candidate_id", "organization", "country", "website", "source_category", "catalog_categories",
    "supported_brands", "expected_catalog_format", "estimated_rows_min", "estimated_rows_max",
    "estimated_fitment_claims", "estimated_compatibility_edges", "public_catalog_available", "contact_email",
    "WhatsApp", "Telegram", "source_tier_candidate", "authorization_status", "acquisition_priority",
    "discovery_evidence_url", "contact_status", "next_action", "notes",
]
CONTACT_FIELDS = ("contact_email", "WhatsApp", "Telegram")
_TIER_1_2 = ("TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "TIER_2_TRUSTED_REPAIR_REFERENCE")
_AGGREGATOR_CATEGORIES = ("marketplace", "aggregator", "b2b_marketplace", "directory")


def valid_transition(src, dst):
    return dst in TRANSITIONS.get(src, set())


def validate_candidate(rec: dict) -> list:
    """Return a list of problems; empty means the candidate is well-formed and attributable."""
    problems = []
    for k in REQUIRED_FIELDS:
        if k not in rec:
            problems.append(f"missing_field:{k}")
    # attributable evidence — no fabrication
    if not str(rec.get("organization", "")).strip():
        problems.append("missing_organization")
    if not str(rec.get("discovery_evidence_url", "")).strip():
        problems.append("missing_discovery_evidence")           # unattributable -> not a real candidate
    website = str(rec.get("website", "")).strip()
    if website and not (website.startswith("http://") or website.startswith("https://")):
        problems.append("website_not_a_url")
    # marketplace / aggregator may never be Tier-1/2
    cat = str(rec.get("source_category", "")).lower()
    tier = rec.get("source_tier_candidate")
    if any(a in cat for a in _AGGREGATOR_CATEGORIES) and tier in _TIER_1_2:
        problems.append("marketplace_cannot_be_tier1_or_tier2")
    if tier and tier not in _TIER_1_2 + ("TIER_3_SUPPLIER_FITMENT_CLAIM", "TIER_4_WORKSHOP_VERIFICATION",
                                         "MARKETPLACE_AGGREGATOR", "UNKNOWN"):
        problems.append(f"unknown_tier_candidate:{tier}")
    # contact fields must be empty unless explicitly marked publicly documented
    for cf in CONTACT_FIELDS:
        v = str(rec.get(cf, "")).strip()
        if v and not rec.get("contact_public_source"):
            problems.append(f"contact_not_publicly_sourced:{cf}")
    return problems


def validate_queue(records) -> dict:
    """Validate a list of candidate records; return summary with per-record problems."""
    seen_ids = set()
    per = []
    for i, rec in enumerate(records):
        probs = validate_candidate(rec)
        rid = rec.get("source_candidate_id")
        if rid in seen_ids:
            probs.append("duplicate_source_candidate_id")
        seen_ids.add(rid)
        if probs:
            per.append({"index": i, "id": rid, "problems": probs})
    return {"count": len(records), "invalid": len(per), "valid": len(records) - len(per), "problems": per}
