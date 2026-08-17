"""V6.7 approval-pack builder — one reviewer row per canonical model with the decision-support columns the human
review needs, plus a suggested (non-binding) reviewer action. Nothing here writes to DAMAN POS."""
from __future__ import annotations

from v66 import specification_normalizer as SPEC
from v67 import readiness_engine as R
from v67 import corroboration_engine as CORR

_CORE = SPEC.CORE_FIELDS


def _spec_coverage_pct(specs: dict) -> int:
    if not _CORE:
        return 0
    return round(100 * sum(1 for f in _CORE if specs.get(f)) / len(_CORE))


def _image_status(rec: dict) -> str:
    p = rec.get("primary_image")
    if not p:
        return "MISSING"
    return p.get("validation", "PRESENT")


def _option_coverage(rec: dict) -> str:
    have = [n for n, v in (("colors", rec.get("colors")), ("storage", rec.get("storage_options")),
                           ("ram", rec.get("ram_options"))) if v]
    return "; ".join(have) if have else "none"


def _suggested_action(rec: dict) -> str:
    rd = rec["readiness"]
    if rd == R.REVIEW_REQUIRED:
        return "RESOLVE_CONFLICT_BEFORE_IMPORT"
    if rd in (R.CATALOG_COMPLETE, R.CATALOG_USABLE):
        return "REVIEW_FOR_IMPORT"
    if rd == R.CATALOG_USABLE_WITH_GAPS:
        return "ENRICH_THEN_REVIEW"
    if rd == R.IDENTITY_ONLY_CORROBORATED:
        return "ENRICH_SPECS_AND_MEDIA"
    return "DO_NOT_IMPORT_UNTIL_CORROBORATED"     # IDENTITY_ONLY_UNCORROBORATED


def row(rec: dict) -> dict:
    conflicts = len(rec.get("review_reasons", [])) + (1 if rec.get("trust_flags", {}).get("field_conflict") else 0)
    return {
        "brand": rec["brand"], "commercial_model": rec["commercial_model"], "variant": rec.get("variant", "base"),
        "trust_state": rec.get("trust_state"), "readiness": rec["readiness"],
        "identity_sources": "; ".join(rec.get("identity_sources", [])),
        "strongest_tier": rec.get("strongest_tier"),
        "spec_coverage_pct": _spec_coverage_pct(rec.get("specifications", {})),
        "image_status": _image_status(rec),
        "option_coverage": _option_coverage(rec),
        "conflict_count": conflicts,
        "suggested_action": _suggested_action(rec),
    }


def build(records: list) -> list:
    return [row(r) for r in records]
