"""V6.3 DAMAN POS import PREVIEW — never writes. Enumerates what a human COULD review, all flags false."""
from __future__ import annotations


def build_import_preview(records: list[dict]) -> dict:
    ready = [{"brand": r["brand"], "commercial_model": r["commercial_model"], "catalog_status": r["catalog_status"]}
             for r in records if r["catalog_status"] in ("CATALOG_READY", "CATALOG_READY_WITH_OPTIONAL_GAPS")]
    return {
        "preview_only": True,
        "would_import": [],                      # PREVIEW ONLY — zero actual writes
        "reviewable_ready_models": ready,
        "human_import_approved": False,
        "production_db_approved": False,
        "note": "PREVIEW ONLY — nothing is written to DAMAN POS / Dev DB / production business data",
    }
