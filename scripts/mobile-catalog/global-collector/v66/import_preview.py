"""V6.6 DAMAN POS import PREVIEW — never writes. Enumerates what a human COULD review; all approval flags false.

Under the fast-coverage taxonomy, a model is reviewable-for-import when it is CATALOG_COMPLETE or CATALOG_USABLE.
CATALOG_USABLE_WITH_GAPS / IDENTITY_ONLY remain research candidates and are NOT surfaced as import-ready.
"""
from __future__ import annotations

from v66 import readiness_engine as R

_IMPORT_READY = (R.CATALOG_COMPLETE, R.CATALOG_USABLE)


def build_import_preview(records: list) -> dict:
    ready = [{"brand": r["brand"], "commercial_model": r["commercial_model"], "readiness": r["readiness"],
              "identity_tier": r.get("identity_tier")} for r in records if r["readiness"] in _IMPORT_READY]
    return {
        "preview_only": True,
        "would_import": [],                       # PREVIEW ONLY — zero actual writes
        "reviewable_ready_models": ready,
        "human_import_approved": False,
        "production_db_approved": False,
        "note": "PREVIEW ONLY — nothing is written to DAMAN POS / Dev DB / production business data",
    }
