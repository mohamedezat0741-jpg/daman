"""V7.0 deterministic model-alias resolution. Resolves a supplier model string / model code to a canonical V6.7
device WITHOUT ever merging materially different variants (4G/5G, Pro/Pro+/Pro Max, base/Plus/Ultra, Fold/Flip,
FE/base, region with different geometry). Ambiguous matches never create compatibility edges automatically.
"""
from __future__ import annotations

import re

from v66 import model_identity as MI

# match types
MODEL_CODE_EXACT = "MODEL_CODE_EXACT"
EXACT_IDENTITY = "EXACT_IDENTITY"
VARIANT_AMBIGUOUS = "VARIANT_AMBIGUOUS"
AMBIGUOUS = "AMBIGUOUS"
NO_MATCH = "NO_MATCH"

_MODEL_CODE_RE = re.compile(r"^[A-Z]{1,3}[- ]?[A-Z0-9]{3,}$", re.IGNORECASE)


def _key(brand, model, variant):
    return (brand.strip().lower(), MI.key_slug(brand, model), (variant or "base").strip().lower())


def _base_key(brand, model):
    return (brand.strip().lower(), MI.key_slug(brand, model))


def build_index(devices: list) -> dict:
    by_key, by_code, by_base = {}, {}, {}
    for d in devices:
        k = _key(d["brand"], d["commercial_model"], d.get("variant", "base"))
        by_key[k] = d
        by_base.setdefault(_base_key(d["brand"], d["commercial_model"]), []).append(d)
        for code in (d.get("model_codes") or []):
            by_code.setdefault(str(code).strip().upper(), []).append(d)
    # index approved NAME aliases (e.g. "Galaxy A14 4G" -> the "Galaxy A14" device) AFTER real device keys, so an
    # alias never shadows a distinct canonical identity (setdefault); this is what makes ALIAS_EXISTING resolve.
    for d in devices:
        for alias in (d.get("aliases") or []):
            ak = _key(d["brand"], alias, MI.extract_variant(alias))
            if ak not in by_key:
                by_key[ak] = d
    return {"by_key": by_key, "by_code": by_code, "by_base": by_base}


def _variant_tokens(model: str) -> set:
    return {re.sub(r"[^a-z0-9+]", "", p.lower()) for p in MI.extract_variant(model).split()}


def resolve(input_name: str, index: dict, hint_brand: str = "") -> dict:
    """Return an alias-resolution record. Never auto-merges ambiguous / variant-mismatched devices."""
    raw = (input_name or "").strip()
    out = {"input_name": raw, "matched_canonical_model": None, "matched_device": None, "match_type": NO_MATCH,
           "match_score": 0.0, "material_variant_match": False, "network_variant_match": False,
           "model_code_match": False, "ambiguity_reason": "", "human_review_required": True}

    # 1) model code
    code = raw.upper()
    if _MODEL_CODE_RE.match(raw) and code in index["by_code"]:
        cands = index["by_code"][code]
        if len(cands) == 1:
            d = cands[0]
            out.update({"matched_canonical_model": d["commercial_model"], "matched_device": d,
                        "match_type": MODEL_CODE_EXACT, "match_score": 1.0, "model_code_match": True,
                        "material_variant_match": True, "network_variant_match": True, "human_review_required": False})
            return out
        out.update({"match_type": AMBIGUOUS, "ambiguity_reason": f"model_code maps to {len(cands)} devices"})
        return out

    ident = MI.identity(hint_brand or raw, raw) or MI.identity("", raw)
    if not ident:
        out.update({"ambiguity_reason": "unidentifiable_name"})
        return out

    k = _key(ident["brand"], ident["commercial_model"], ident["variant"])
    if k in index["by_key"]:
        d = index["by_key"][k]
        out.update({"matched_canonical_model": d["commercial_model"], "matched_device": d,
                    "match_type": EXACT_IDENTITY, "match_score": 1.0, "material_variant_match": True,
                    "network_variant_match": True, "human_review_required": False})
        return out

    # same base name but variant differs -> NEVER auto-merge (4G/5G, Pro/Pro+, etc.)
    base = index["by_base"].get(_base_key(ident["brand"], ident["commercial_model"]), [])
    if base:
        in_tokens = _variant_tokens(ident["commercial_model"])
        reasons = []
        for d in base:
            d_tokens = _variant_tokens(d["commercial_model"])
            if "5g" in in_tokens ^ d_tokens or "4g" in in_tokens ^ d_tokens:
                reasons.append("network_variant_mismatch")
            if in_tokens != d_tokens:
                reasons.append("material_variant_mismatch")
        out.update({"match_type": VARIANT_AMBIGUOUS, "ambiguity_reason": "; ".join(sorted(set(reasons))) or "variant_mismatch",
                    "match_score": 0.5})
        return out

    out.update({"ambiguity_reason": "no_canonical_match"})
    return out
