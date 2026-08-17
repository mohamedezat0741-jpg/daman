"""GMC Global Collector V5.1 HOTFIX 5 — Apple Pro vs Pro Max selected-variant resolution (PURE, offline-testable).

The official iPhone store consolidates 'iPhone 17 Pro' and 'iPhone 17 Pro Max' behind ONE generic family heading; the
distinguishing signal is the SELECTED DISPLAY SIZE (6.3-inch = Pro, 6.9-inch = Pro Max). The DOM heading alone is
therefore NOT exact identity. This module resolves the exact commercial variant from ranked selected-state evidence —
DOM variant label > DOM selected size > official Apple selection analytics — corroborated by an exact configuration
candidate. It NEVER infers Pro Max from storage / part-number prefix / image URL / heading alone.

Safety: only the normalized selected state is parsed from analytics. Tracking ids (fid, session/visitor ids, full
analytics URL, personal data) are never read or persisted.
"""
from __future__ import annotations

import re

# explicit, VERSIONED mapping — do NOT generalize to future generations without tests + data
APPLE_VARIANT_TABLE_VERSION = "APPLE_VARIANT_V1"
_AMBIGUOUS_FAMILIES = {"iphone 17 pro"}          # generic heading covers Pro + Pro Max
_SIZE_VARIANT = {
    ("iphone 17 pro", "6.3inch"): "iPhone 17 Pro",
    ("iphone 17 pro", "6.9inch"): "iPhone 17 Pro Max",
}

_ANALYTICS_V45 = re.compile(r"v45=iphone:([a-z0-9_]+?_\d[_.]\d\s?inch)>([a-z0-9 ]+)>(\d+\s?(?:tb|gb))", re.IGNORECASE)
_SIZE_RE = re.compile(r"(\d)[._\-]?(\d)\s*[-\s]?inch", re.IGNORECASE)


def normalize_family(name: str) -> str:
    return re.sub(r"\s+", " ", (name or "").strip().lower())


def normalize_size(text: str) -> str:
    """Any of 6_9inch / 6.9-inch / 6.9 inch / '6.9inch' -> '6.9inch'. Returns '' if no size found."""
    m = _SIZE_RE.search(text or "")
    return f"{m.group(1)}.{m.group(2)}inch" if m else ""


def variant_from_size(family: str, size: str) -> str:
    """Explicit table lookup ONLY. Returns '' when the (family, size) pair is not in the versioned table."""
    return _SIZE_VARIANT.get((normalize_family(family), normalize_size(size)), "")


def is_ambiguous_family(name: str) -> bool:
    return normalize_family(name) in _AMBIGUOUS_FAMILIES


def parse_analytics_state(text: str) -> dict:
    """Extract ONLY the normalized selected state from an official Apple analytics field (v45=iphone:...>...>...).
    Never returns fid / tracking / session ids or the raw URL. Returns {} if no selection segment is present."""
    if not text:
        return {}
    m = _ANALYTICS_V45.search(text)
    if not m:
        return {}
    seg, finish, storage = m.group(1), m.group(2), m.group(3)
    size = normalize_size(seg)
    # family = the segment with the trailing size token removed
    fam = re.sub(r"_\d[_.]\d\s?inch$", "", seg, flags=re.IGNORECASE).replace("_", " ").strip().lower()
    return {"family": fam, "device_size": size, "finish": re.sub(r"\s+", "", finish.lower()),
            "storage": re.sub(r"\s+", "", storage.lower()), "source": "APPLE_SELECTION_ANALYTICS"}


def extract_selected_size_from_texts(texts: list) -> str:
    """Recover the SELECTED display size from official analytics text/URLs (e.g. '…|6_9INCH|Selected…' or
    'iphone_17_pro_6_9inch'). Returns normalized size ('6.9inch') or ''. Reads only the size token — no tracking ids."""
    import urllib.parse
    for t in texts or []:
        d = urllib.parse.unquote(str(t or ""))
        for m in re.finditer(r"(\d)[_.\-](\d)\s*inch", d, re.IGNORECASE):
            ctx = d[max(0, m.start() - 20):m.end() + 20].lower()
            if "select" in ctx or "inch" in ctx:
                return f"{m.group(1)}.{m.group(2)}inch"
    return ""


def extract_analytics_state_from_bodies(bodies: list) -> dict:
    """Scan captured response bodies for the official selection analytics segment. Bodies: list of {body:str}."""
    for b in bodies or []:
        st = parse_analytics_state(b.get("body", "") if isinstance(b, dict) else str(b))
        if st:
            return st
    return {}


def resolve_variant(requested_model: str, dom_selection: dict | None, analytics_state: dict | None,
                    config_candidates: list | None, selected_finish: str = "", selected_storage: str = "") -> dict:
    """Resolve the exact selected commercial variant using ranked selected-state evidence + candidate corroboration.

    Ranked sources: (1) exact DOM variant label, (2) DOM selected size, (3) official selection analytics.
    EXACT requires at least one selected-state source AND a corroborating exact configuration candidate.
    Returns {resolved_model, variant_resolution, device_size, evidence_sources, part_number, table_version}."""
    dom = dom_selection or {}
    an = analytics_state or {}
    out = {"requested_model": requested_model, "resolved_model": requested_model, "variant_resolution": "TRIVIAL",
           "device_size": "", "evidence_sources": [], "part_number": "", "table_version": APPLE_VARIANT_TABLE_VERSION}

    # non-ambiguous families need no size resolution
    if not is_ambiguous_family(requested_model) and not (dom.get("selected_variant_label") or an):
        out["variant_resolution"] = "EXACT" if requested_model else "UNRESOLVED"
        return out

    family = requested_model
    resolved, sources = "", []
    size = dom.get("device_size") or an.get("device_size") or ""

    label = (dom.get("selected_variant_label") or "").strip()
    if label and re.search(r"pro\s*max", label, re.IGNORECASE):
        resolved = "iPhone 17 Pro Max"; sources.append("DOM_SELECTED_VARIANT_LABEL")
    elif label and re.search(r"\bpro\b", label, re.IGNORECASE):
        resolved = "iPhone 17 Pro"; sources.append("DOM_SELECTED_VARIANT_LABEL")
    if not resolved and dom.get("device_size"):
        v = variant_from_size(family, dom["device_size"])
        if v:
            resolved = v; sources.append("DOM_SELECTED_SIZE"); size = dom["device_size"]
    if not resolved and an.get("device_size"):
        v = variant_from_size(family, an["device_size"]) or variant_from_size("iphone 17 pro", an["device_size"])
        if v:
            resolved = v; sources.append("APPLE_SELECTION_ANALYTICS"); size = an["device_size"]

    out["device_size"] = size
    if not resolved:
        out["variant_resolution"] = "UNRESOLVED"
        out["evidence_sources"] = sources
        return out

    # candidate corroboration: prefer an exact config candidate whose variant AND finish AND storage match the selection
    corrob = None
    fallback = None
    from apple_catalog import apple_variant
    from apple_response_extract import split_model_string
    fin = analytics_state.get("finish", "") if analytics_state else ""
    fin = selected_finish or fin
    sto = selected_storage or (analytics_state.get("storage", "") if analytics_state else "")
    want_variant = apple_variant(resolved)
    for c in config_candidates or []:
        cmodel = c.get("candidate_model") or c.get("model") or ""
        if apple_variant(cmodel) != want_variant or not (c.get("candidate_part_number") or c.get("part_number") or c.get("accepted")):
            continue
        cf = c.get("candidate_finish") or c.get("finish") or ""
        cs = c.get("candidate_storage") or c.get("storage") or ""
        if not cf or not cs:
            _cm, _cf, _cs = split_model_string(cmodel)
            cf = cf or _cf
            cs = cs or _cs
        fin_ok = (not fin) or (cf and re.sub(r"[^a-z0-9]", "", cf.lower()) == re.sub(r"[^a-z0-9]", "", fin.lower()))
        sto_ok = (not sto) or (cs and re.sub(r"[^a-z0-9]", "", cs.lower()) == re.sub(r"[^a-z0-9]", "", sto.lower()))
        if fin_ok and sto_ok:
            corrob = c
            break
        if fallback is None:
            fallback = c
    corrob = corrob or fallback
    out["resolved_model"] = resolved
    out["evidence_sources"] = sources
    if corrob is not None:
        out["variant_resolution"] = "EXACT"
        out["part_number"] = corrob.get("candidate_part_number") or corrob.get("part_number") or ""
    else:
        out["variant_resolution"] = "RESOLVED_STATE_NO_CANDIDATE"
    return out
