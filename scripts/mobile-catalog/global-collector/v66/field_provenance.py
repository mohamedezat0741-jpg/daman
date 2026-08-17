"""V6.6 field-level provenance — every important field carries independent evidence metadata.

A FieldValue = {value, source_tier, source_url, confidence}. Fields from different sources keep different provenance;
one global source is NEVER assigned to a whole record. Merging honours tier precedence and records conflicts.
"""
from __future__ import annotations

from v66 import evidence_tiers as T

# fields whose disagreement is an IDENTITY conflict (forces REVIEW_REQUIRED), vs. specification conflicts (surfaced only)
IDENTITY_FIELDS = ("brand", "commercial_model", "family", "generation", "variant")


def make(value, tier: str, source_url: str = "", confidence: str = "medium") -> dict:
    """Build a provenance-carrying field value (secrets never included; source_url stored verbatim if non-secret)."""
    return {"value": value, "source_tier": tier, "source_url": source_url or "", "confidence": confidence or "medium"}


def _norm(v):
    if isinstance(v, list):
        return tuple(sorted(str(x).strip().lower() for x in v if str(x).strip()))
    return str(v).strip().lower()


def merge_field(field: str, existing: dict | None, incoming: dict | None):
    """Merge one field's evidence. Returns (winner, conflict_or_None).

    - If only one side has a value, it wins.
    - If both agree (normalized equal), keep the stronger-tier one and raise confidence via corroboration.
    - If both disagree, the stronger (tier, confidence) wins; the loser is emitted as a conflict record.
    """
    if not incoming or incoming.get("value") in (None, "", [], ()):
        return existing, None
    if not existing or existing.get("value") in (None, "", [], ()):
        return incoming, None

    if _norm(existing["value"]) == _norm(incoming["value"]):
        winner = existing if not T.stronger(incoming["source_tier"], existing["source_tier"]) else incoming
        winner = dict(winner)
        # corroboration by an independent source of >= same tier bumps confidence one notch (cap at high)
        winner["corroborations"] = existing.get("corroborations", 1) + 1
        if winner.get("confidence") == "medium" and winner["corroborations"] >= 2:
            winner["confidence"] = "high"
        return winner, None

    # genuine disagreement
    if T.beats(existing["source_tier"], existing.get("confidence", ""), incoming["source_tier"], incoming.get("confidence", "")):
        winner, loser = existing, incoming
    else:
        winner, loser = incoming, existing
    conflict = {
        "field": field,
        "is_identity": field in IDENTITY_FIELDS,
        "kept": {"value": winner["value"], "source_tier": winner["source_tier"], "confidence": winner.get("confidence")},
        "rejected": {"value": loser["value"], "source_tier": loser["source_tier"], "confidence": loser.get("confidence")},
    }
    return winner, conflict


def merge_record(existing: dict, incoming: dict, fields: list) -> tuple[dict, list]:
    """Field-by-field merge of two provenance maps. Returns (merged_map, conflicts)."""
    merged, conflicts = dict(existing), []
    for f in fields:
        w, c = merge_field(f, existing.get(f), incoming.get(f))
        if w is not None:
            merged[f] = w
        if c is not None:
            conflicts.append(c)
    return merged, conflicts
