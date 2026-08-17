"""Resolve a candidate against the canonical catalog (reuses V7.0 alias resolver)."""
from v70 import model_alias_resolver as AR
def resolve(candidate, canonical_devices):
    idx=AR.build_index(canonical_devices)
    return AR.resolve(candidate["commercial_model"], idx, candidate.get("brand",""))
