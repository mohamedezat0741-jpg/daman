"""Workstream D — automated canonical candidate queue (lifecycle + evidence-gated auto-approval).

States: NEW, EVIDENCE_COLLECTING, AUTO_APPROVED_IDENTITY, AUTO_APPROVED_ALIAS, REVIEW_REQUIRED, REJECTED_DUPLICATE,
REJECTED_CONFLICT, INSUFFICIENT_EVIDENCE, APPLIED. Reuses V7.0 identity/alias resolution + variant separation.
NEVER weakens gates: Tier-3 alone never creates canonical; alias shadowing fails closed; 4G/5G, Pro/Pro+, base/
Plus/Ultra stay distinct unless official evidence proves alias equivalence.
"""
from __future__ import annotations

from v66 import model_identity as MI
from v70 import model_alias_resolver as AR

NEW, EVIDENCE_COLLECTING = "NEW", "EVIDENCE_COLLECTING"
AUTO_APPROVED_IDENTITY, AUTO_APPROVED_ALIAS = "AUTO_APPROVED_IDENTITY", "AUTO_APPROVED_ALIAS"
REVIEW_REQUIRED, REJECTED_DUPLICATE, REJECTED_CONFLICT = "REVIEW_REQUIRED", "REJECTED_DUPLICATE", "REJECTED_CONFLICT"
INSUFFICIENT_EVIDENCE, APPLIED = "INSUFFICIENT_EVIDENCE", "APPLIED"

T1 = "TIER_1_MANUFACTURER_SERVICE_EVIDENCE"
T2 = "TIER_2_TRUSTED_REPAIR_REFERENCE"
T3 = "TIER_3_SUPPLIER_FITMENT_CLAIM"

# Tier-2 consensus results
AGREED, PARTIAL_AGREEMENT, CONFLICT, INSUFFICIENT_INDEPENDENCE = "AGREED", "PARTIAL_AGREEMENT", "CONFLICT", "INSUFFICIENT_INDEPENDENCE"


def candidate_key(brand, model, variant):
    return (brand.strip().lower(), MI.key_slug(brand, model), (variant or "base").strip().lower())


def build_candidate(brand, model, evidence: list, proposed_alias_target: str = "") -> dict:
    variant = MI.extract_variant(model)
    codes = sorted({c for e in evidence for c in (e.get("model_codes") or [])})
    return {"candidate_key": candidate_key(brand, model, variant), "brand": brand, "commercial_model": model,
            "variant": variant, "network_variant": ("5G" if "5g" in model.lower() else ("4G" if "4g" in model.lower() else "")),
            "model_codes": codes, "evidence": evidence, "proposed_alias_target": proposed_alias_target,
            "state": NEW, "reason": ""}


def _tiers(evidence):
    return [e.get("source_tier") for e in evidence if e.get("source_tier")]


def _independent_sources(evidence, tier):
    return sorted({e.get("source_id") for e in evidence if e.get("source_tier") == tier and e.get("source_id")})


def _domain(url: str) -> str:
    import re
    m = re.search(r"https?://([^/]+)/?", url or "")
    return (m.group(1).lower().replace("www.", "") if m else "")


def _org_key(e: dict) -> str:
    """Independence key: prefer a declared organization, else the URL domain (mirror URLs on the same domain collapse)."""
    return (e.get("organization") or _domain(e.get("source_url", "")) or e.get("source_id") or "").strip().lower()


def tier2_consensus(cand: dict, evidence: list) -> dict:
    """Consensus over INDEPENDENT Tier-2 organizations. Two pages from the same org, mirror URLs (same domain), and
    duplicate content hashes are NOT independent. Returns {result, independent_orgs, conflicts}."""
    t2 = [e for e in evidence if e.get("source_tier") == T2]
    seen_content, reps = set(), {}
    for e in t2:
        ch = e.get("content_hash")
        if ch and ch in seen_content:              # duplicate content -> not independent evidence
            continue
        if ch:
            seen_content.add(ch)
        reps.setdefault(_org_key(e), e)            # one representative per independent org
    orgs = list(reps.values())
    if len(orgs) < 2:
        return {"result": INSUFFICIENT_INDEPENDENCE, "independent_orgs": len(orgs), "conflicts": []}

    def ident(e):
        b = e.get("brand", cand["brand"]); m = e.get("commercial_model", cand["commercial_model"])
        return {"brand": (b or "").lower(), "key": MI.key_slug(b, m), "variant": (e.get("variant") or cand["variant"] or "base").lower(),
                "network": (e.get("network_variant") or cand["network_variant"] or "").upper(),
                "decision": (e.get("proposed_decision") or "ADD_NEW"), "alias_target": (e.get("alias_target") or cand.get("proposed_alias_target") or "")}
    idents = [ident(e) for e in orgs]
    conflicts = [f for f in ("brand", "key", "variant", "network", "decision", "alias_target") if len({i[f] for i in idents}) > 1]
    codesets = {frozenset(e.get("model_codes") or []) for e in orgs if (e.get("model_codes"))}
    if len(codesets) > 1:                          # two orgs supply DIFFERENT non-empty model-code sets -> conflict
        conflicts.append("model_codes")
    result = CONFLICT if conflicts else AGREED     # any identity-field disagreement is a hard conflict -> review
    return {"result": result, "independent_orgs": len(orgs), "conflicts": conflicts}


def _code_owner_conflict(codes, canonical_index):
    """A candidate code already owned by a DIFFERENT canonical identity -> conflict."""
    conflicts = []
    for c in codes:
        owners = canonical_index["by_code"].get(str(c).upper(), [])
        if owners:
            conflicts.append((c, owners[0]["commercial_model"]))
    return conflicts


def decide(cand: dict, canonical_index: dict) -> dict:
    """Assign a lifecycle state using the auto-approval rules. Pure function; never writes."""
    k = cand["candidate_key"]
    ev, tiers = cand["evidence"], _tiers(cand["evidence"])
    # already canonical exactly -> duplicate
    if k in canonical_index["by_key"]:
        cand["state"], cand["reason"] = REJECTED_DUPLICATE, "exact canonical identity already exists"
        return cand
    # model-code conflict -> always review
    code_conf = _code_owner_conflict(cand["model_codes"], canonical_index)
    if code_conf:
        cand["state"], cand["reason"] = REVIEW_REQUIRED, "model_code_conflict:" + ";".join(f"{c}->{m}" for c, m in code_conf)
        return cand
    # alias proposal: must not shadow a distinct real device
    if cand["proposed_alias_target"]:
        tb, tm = cand["proposed_alias_target"].split(" ", 1)
        ak = candidate_key(tb, cand["commercial_model"], cand["variant"])
        real = canonical_index["by_key"].get(ak)
        if real and real["commercial_model"] != tm:
            cand["state"], cand["reason"] = REJECTED_CONFLICT, f"alias_shadows_real_device:{real['commercial_model']}"
            return cand
        if T1 in tiers:
            cand["state"], cand["reason"] = AUTO_APPROVED_ALIAS, "tier1_official_alias_equivalence"
            return cand
        cand["state"], cand["reason"] = REVIEW_REQUIRED, "alias_equivalence_requires_tier1_official_evidence"
        return cand
    # new identity
    if T1 in tiers:
        cand["state"], cand["reason"] = AUTO_APPROVED_IDENTITY, "tier1_manufacturer_identity_evidence"
        return cand
    if any(t == T2 for t in tiers):
        cons = tier2_consensus(cand, ev)
        cand["consensus"] = cons
        if cons["result"] == AGREED and cons["independent_orgs"] >= 2:
            cand["state"], cand["reason"] = AUTO_APPROVED_IDENTITY, "two_independent_tier2_orgs_agreed"
        elif cons["result"] == CONFLICT:
            cand["state"], cand["reason"] = REVIEW_REQUIRED, "tier2_conflict:" + ",".join(cons["conflicts"])
        else:  # INSUFFICIENT_INDEPENDENCE
            cand["state"], cand["reason"] = INSUFFICIENT_EVIDENCE, "tier2_insufficient_independence"
        return cand
    if any(t == T3 for t in tiers) and T1 not in tiers:
        cand["state"], cand["reason"] = INSUFFICIENT_EVIDENCE, "tier3_supplier_claim_alone_never_creates_canonical"
        return cand
    cand["state"], cand["reason"] = INSUFFICIENT_EVIDENCE, "insufficient_identity_evidence"
    return cand


def run_queue(candidates: list, canonical_devices: list) -> dict:
    idx = AR.build_index(canonical_devices)
    decided = [decide(dict(c), idx) for c in candidates]
    from collections import Counter
    return {"candidates": decided, "by_state": dict(Counter(c["state"] for c in decided))}
