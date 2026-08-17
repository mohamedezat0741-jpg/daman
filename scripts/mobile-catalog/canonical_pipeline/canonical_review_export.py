"""Export candidates needing human review (REVIEW_REQUIRED / REJECTED_CONFLICT / INSUFFICIENT_EVIDENCE)."""
from scale import candidate_queue as CQ
def to_review_rows(decided):
    states=(CQ.REVIEW_REQUIRED, CQ.REJECTED_CONFLICT, CQ.INSUFFICIENT_EVIDENCE)
    return [{"brand":c["brand"],"commercial_model":c["commercial_model"],"variant":c["variant"],
             "state":c["state"],"reason":c["reason"],"model_codes":c["model_codes"]} for c in decided if c["state"] in states]
