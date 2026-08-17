"""GMC Global Collector V4.1 — Lane 2 historical official evidence (PURE classifier).

Semantics corrected: a Master row that was simply NOT looked up officially is HISTORICAL_EVIDENCE_NOT_YET_CHECKED —
never HISTORICAL_IDENTITY_ONLY. Presence of a name in the Master seed is NOT a historical identity. A confirmed
historical state requires OFFICIAL evidence (URL + type + hash + a sufficiently strong model binding). Only official
sources count (PDP/support/manual/regional/official CDN) — never retailers/reviews/marketplaces/fan-DBs/search thumbs.
"""
from __future__ import annotations

from collector_core import HistoricalStatus, sha256_hex
from identity import identity_match_strength, IdentityMatchStrength

OFFICIAL_HISTORICAL_HOSTS = ("samsung.com", "images.samsung.com", "img.samsung.com", "downloadcenter.samsung.com")
_STRONG = (IdentityMatchStrength.EXACT_SKU, IdentityMatchStrength.EXACT_MODEL_CODE, IdentityMatchStrength.EXACT_CANONICAL_VARIANT)


def _official(url: str) -> bool:
    return bool(url) and any(h in url.lower() for h in OFFICIAL_HISTORICAL_HOSTS)


def _binds(commercial_model: str, url: str) -> bool:
    return _official(url) and identity_match_strength(commercial_model, url)[0] in _STRONG


def classify_historical(commercial_model: str, evidence: dict | None) -> HistoricalStatus:
    """evidence keys (all optional, official only): pdp_url, support_url, manual_url, regional_url, official_image_url,
    identity_evidence_url, blocked. With NO evidence gathered -> HISTORICAL_EVIDENCE_NOT_YET_CHECKED."""
    if not evidence:
        return HistoricalStatus.HISTORICAL_EVIDENCE_NOT_YET_CHECKED
    if evidence.get("blocked"):
        return HistoricalStatus.HISTORICAL_REVIEW_REQUIRED
    if _official(evidence.get("pdp_url", "")):
        return HistoricalStatus.HISTORICAL_OFFICIAL_PDP_FOUND
    if _official(evidence.get("support_url", "")):
        return HistoricalStatus.HISTORICAL_SUPPORT_PAGE_FOUND
    if _official(evidence.get("manual_url", "")):
        return HistoricalStatus.HISTORICAL_MANUAL_FOUND
    if _official(evidence.get("regional_url", "")):
        return HistoricalStatus.HISTORICAL_REGIONAL_PAGE_FOUND
    # IDENTITY_ONLY requires an OFFICIAL evidence URL that binds strongly to the model (name-in-Master is not enough)
    idu = evidence.get("identity_evidence_url", "") or evidence.get("official_image_url", "")
    if _binds(commercial_model, idu):
        return HistoricalStatus.HISTORICAL_IDENTITY_ONLY
    # some evidence was checked but nothing official confirmed
    return HistoricalStatus.HISTORICAL_NOT_FOUND_OFFICIALLY


def historical_record(commercial_model: str, evidence: dict | None) -> dict:
    """Full historical record with the evidence chain required to CONFIRM a non-NOT_YET_CHECKED state."""
    st = classify_historical(commercial_model, evidence)
    ev = evidence or {}
    url = next((ev.get(k) for k in ("pdp_url", "support_url", "manual_url", "regional_url", "identity_evidence_url", "official_image_url") if _official(ev.get(k, ""))), "")
    ev_type = next((k for k in ("pdp_url", "support_url", "manual_url", "regional_url", "identity_evidence_url", "official_image_url") if _official(ev.get(k, ""))), "")
    return {
        "commercial_model": commercial_model, "historical_status": st.value,
        "official_evidence_url": url, "official_evidence_type": ev_type,
        "evidence_hash": sha256_hex(f"{commercial_model}|{url}") if url else "",
        "image_complete": historical_image_complete(commercial_model, ev.get("official_image_url", "")),
    }


def historical_image_complete(commercial_model: str, official_image_url: str) -> bool:
    """A historical device is image-complete ONLY with an exact-binding official image (SKU/modelCode/variant)."""
    return _binds(commercial_model, official_image_url)
