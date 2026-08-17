"""V7.0 device matcher — resolve a part's claimed_compatible_models into concrete canonical device targets.
Resolved (exact/model-code) targets become candidate edges; ambiguous / variant-mismatched / unmatched claims are
returned separately and NEVER auto-create edges.
"""
from __future__ import annotations

from v70 import model_alias_resolver as AR


def match_claims(claimed_models: list, index: dict, hint_brand: str = "") -> dict:
    """Return {matched: [device...], resolutions: [alias_record...], ambiguous: [...], unmatched: [...]}."""
    matched, resolutions, ambiguous, unmatched = [], [], [], []
    for name in (claimed_models or []):
        r = AR.resolve(name, index, hint_brand)
        resolutions.append({k: v for k, v in r.items() if k != "matched_device"})
        if r["match_type"] in (AR.EXACT_IDENTITY, AR.MODEL_CODE_EXACT) and not r["human_review_required"]:
            matched.append(r["matched_device"])
        elif r["match_type"] in (AR.VARIANT_AMBIGUOUS, AR.AMBIGUOUS):
            ambiguous.append(r)
        else:
            unmatched.append(r)
    return {"matched": matched, "resolutions": resolutions, "ambiguous": ambiguous, "unmatched": unmatched}
