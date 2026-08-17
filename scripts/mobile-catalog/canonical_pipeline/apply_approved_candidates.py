"""Turn AUTO_APPROVED candidates into an evidence-backed expansion spec for the tracked apply_expansions mechanism.
Only Tier-1-backed AUTO_APPROVED identities/aliases are emitted; nothing is written to canonical here (safety:
application goes through canonical_expansions/apply_expansions.py with its evidence + collision gates)."""
from scale import candidate_queue as CQ
def to_expansion_spec(decided):
    add_new=[c for c in decided if c["state"]==CQ.AUTO_APPROVED_IDENTITY]
    aliases=[c for c in decided if c["state"]==CQ.AUTO_APPROVED_ALIAS]
    return {"add_new":[{"brand":c["brand"],"commercial_model":c["commercial_model"],"model_codes":c["model_codes"],
                        "identity_only":False,"geometry":None,"decision":"ADD_NEW"} for c in add_new],
            "alias_existing":[{"alias":c["commercial_model"],"canonical_target":c["proposed_alias_target"],
                               "model_codes":c["model_codes"],"decision":"ALIAS_EXISTING"} for c in aliases],
            "note":"Emit-only: apply via canonical_expansions/apply_expansions.py with evidence + collision gates."}
