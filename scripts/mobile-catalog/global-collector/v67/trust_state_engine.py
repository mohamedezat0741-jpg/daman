"""V6.7 trust-state engine — map corroboration level + conflicts to a trust state.

Trust states: MANUFACTURER_VERIFIED / EXTERNAL_REFERENCE_CORROBORATED / DISTRIBUTOR_CORROBORATED / SUPPLIER_ONLY /
INTERNAL_SEED_UNCORROBORATED / IDENTITY_CONFLICT / FIELD_CONFLICT.

An identity conflict dominates (IDENTITY_CONFLICT -> forces review). A field conflict on an otherwise-fine record is
surfaced via the `field_conflict` flag and, when it is the only notable signal, the FIELD_CONFLICT trust marker.
"""
from __future__ import annotations

from v67 import corroboration_engine as CORR

IDENTITY_CONFLICT = "IDENTITY_CONFLICT"
FIELD_CONFLICT = "FIELD_CONFLICT"

ALL_TRUST_STATES = (
    CORR.MANUFACTURER_VERIFIED, CORR.EXTERNAL_REFERENCE_CORROBORATED, CORR.DISTRIBUTOR_CORROBORATED,
    CORR.SUPPLIER_ONLY, CORR.INTERNAL_SEED_UNCORROBORATED, IDENTITY_CONFLICT, FIELD_CONFLICT,
)


def trust_state(corroboration_level: str, has_identity_conflict: bool, has_field_conflict: bool) -> str:
    if has_identity_conflict:
        return IDENTITY_CONFLICT
    return corroboration_level


def trust_flags(has_identity_conflict: bool, has_field_conflict: bool) -> dict:
    return {"identity_conflict": bool(has_identity_conflict), "field_conflict": bool(has_field_conflict)}
