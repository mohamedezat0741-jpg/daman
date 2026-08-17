"""V6.7 external-source validator — a source may act as EXTERNAL evidence only if it is a real, identifiable,
stable source. Tier 1 / authorized-distributor / official-manufacturer status is NEVER inferred — it must be
declared explicitly in the manifest. The internal V6.6 seed can never validate as external.
"""
from __future__ import annotations

import re

from v66 import evidence_tiers as T

REQUIRED_FIELDS = ("source_id", "source_name", "source_type", "source_tier", "imported_at")
_SECRET_RE = re.compile(r"(cookie=|token=|sessionid=|session_id=|authorization=|set-cookie|password=|secret=)", re.IGNORECASE)


def _has_stable_identity(decl: dict) -> bool:
    """A real external source must be locatable: a stable source_url OR a source_file identity."""
    return bool((decl.get("source_url") or "").strip() or (decl.get("source_file") or "").strip())


def _has_secret(decl: dict) -> bool:
    blob = " ".join(str(decl.get(k, "")) for k in ("source_url", "source_file", "notes"))
    return bool(_SECRET_RE.search(blob))


def validate(decl: dict) -> dict:
    """Return {ok, reasons[], normalized}. Does NOT infer tier — an undeclared/blank tier fails."""
    reasons = []
    for f in REQUIRED_FIELDS:
        if not str(decl.get(f, "")).strip():
            reasons.append(f"missing:{f}")
    tier = decl.get("source_tier", "")
    if tier == T.TIER_4_SEED:
        reasons.append("internal_seed_not_external")           # seed can never be an external source
    elif not T.is_external(tier):
        reasons.append("tier_not_external_or_unknown")
    if not _has_stable_identity(decl):
        reasons.append("no_stable_source_url_or_file")
    if _has_secret(decl):
        reasons.append("secret_in_source_identity")
    # authorized/official flags must be explicit booleans; never inferred
    if decl.get("official_manufacturer") and tier != T.TIER_1:
        reasons.append("official_manufacturer_flag_requires_tier1")
    return {"ok": not reasons, "reasons": reasons, "normalized": _normalize(decl)}


def _normalize(decl: dict) -> dict:
    return {
        "source_id": decl.get("source_id", ""),
        "source_name": decl.get("source_name", ""),
        "source_type": decl.get("source_type", ""),
        "source_tier": decl.get("source_tier", ""),
        "organization": decl.get("organization", ""),
        "region": decl.get("region", ""),
        "imported_at": decl.get("imported_at", ""),
        "source_file": decl.get("source_file", ""),
        "source_url": decl.get("source_url", ""),
        "authorized_distributor": bool(decl.get("authorized_distributor", False)),
        "official_manufacturer": bool(decl.get("official_manufacturer", False)),
        "notes": decl.get("notes", ""),
    }
