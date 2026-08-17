"""Aggregate evidence per candidate: tiers, independent organizations (mirror URLs / duplicate content excluded),
model codes, and the Tier-2 consensus verdict used by the decision engine."""
from collections import Counter
from scale import candidate_queue as CQ
def aggregate(candidate):
    ev = candidate.get("evidence", [])
    tiers = Counter(e.get("source_tier") for e in ev)
    orgs = {CQ._org_key(e) for e in ev if e.get("source_tier") == CQ.T2}
    codes = {c for e in ev for c in (e.get("model_codes") or [])}
    cons = CQ.tier2_consensus(candidate, ev)
    return {"tiers": dict(tiers), "independent_tier2_orgs": len([o for o in orgs if o]),
            "model_codes": sorted(codes), "has_tier1": CQ.T1 in tiers,
            "tier2_consensus": cons["result"], "tier2_conflicts": cons["conflicts"]}
