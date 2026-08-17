"""SCALE-02C public-contact provenance model + fail-closed validators.

Every recorded contact must be PUBLICLY DOCUMENTED and ATTRIBUTABLE: the value has to have been observed literally on a
public page (a mailto:/tel:/wa.me/t.me link, a form action, or verbatim page text), with the exact source URL and the
retrieval time. We never guess an email pattern and never infer WhatsApp from a bare phone number. No Dev DB writes.
"""
from __future__ import annotations

import re

CONTACT_TYPES = ("email", "whatsapp", "telephone", "telegram", "contact_page", "contact_form",
                 "linkedin", "distributor_inquiry")
# 'extraction' proves the value was literally present on the page (never inferred / never a guessed pattern)
EXTRACTION_METHODS = ("mailto_link", "tel_link", "wa_me_link", "wa_api_link", "t_me_link",
                      "page_url", "form_action", "verbatim_text")
VERIFICATION_STATUS = ("VERIFIED_PUBLIC", "REVIEW_REQUIRED", "UNVERIFIED")
REQUIRED = ("organization", "contact_type", "value", "public_source_url", "retrieved_at",
            "extraction", "verification_status", "org_match_confidence")

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# extraction methods that legitimately establish each contact type
_TYPE_EXTRACTION = {
    "email": {"mailto_link", "verbatim_text"},
    "whatsapp": {"wa_me_link", "wa_api_link", "verbatim_text"},   # explicit WhatsApp only, never tel inference
    "telephone": {"tel_link", "verbatim_text"},
    "telegram": {"t_me_link", "verbatim_text"},
    "contact_page": {"page_url"},
    "contact_form": {"form_action", "page_url"},
    "linkedin": {"page_url"},
    "distributor_inquiry": {"page_url"},
}


def validate_contact(rec: dict) -> list:
    problems = []
    for k in REQUIRED:
        if rec.get(k) in (None, ""):
            problems.append(f"missing:{k}")
    ctype = rec.get("contact_type")
    if ctype and ctype not in CONTACT_TYPES:
        problems.append(f"unknown_contact_type:{ctype}")
    extraction = rec.get("extraction")
    if extraction and extraction not in EXTRACTION_METHODS:
        problems.append(f"unknown_extraction:{extraction}")
    if extraction == "inferred_from_phone":                         # explicitly forbidden inference
        problems.append("whatsapp_inferred_from_phone_forbidden")
    src = str(rec.get("public_source_url", ""))
    if src and not src.startswith(("http://", "https://")):
        problems.append("public_source_url_not_a_url")
    # per-type extraction integrity (the value must have been literally observed the right way)
    if ctype and extraction and extraction not in _TYPE_EXTRACTION.get(ctype, set()):
        problems.append(f"extraction_not_valid_for_type:{ctype}<-{extraction}")
    if ctype == "email":
        v = str(rec.get("value", ""))
        if v and not _EMAIL_RE.match(v):
            problems.append("email_malformed")
    st = rec.get("verification_status")
    if st and st not in VERIFICATION_STATUS:
        problems.append(f"unknown_verification_status:{st}")
    try:
        conf = float(rec.get("org_match_confidence", 0))
        if not 0.0 <= conf <= 1.0:
            problems.append("org_match_confidence_out_of_range")
    except (TypeError, ValueError):
        problems.append("org_match_confidence_not_numeric")
    return problems


def is_verified_public(rec: dict) -> bool:
    return not validate_contact(rec) and rec.get("verification_status") == "VERIFIED_PUBLIC"


def validate_contacts(records) -> dict:
    per = [{"index": i, "org": r.get("organization"), "problems": p}
           for i, r in enumerate(records) if (p := validate_contact(r))]
    verified = [r for r in records if is_verified_public(r)]
    return {"count": len(records), "invalid": len(per), "verified_public": len(verified), "problems": per}
