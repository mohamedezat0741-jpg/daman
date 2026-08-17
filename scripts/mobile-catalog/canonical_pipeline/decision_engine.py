"""Assign lifecycle state via the auto-approval rules (reuses scale.candidate_queue.decide)."""
from scale import candidate_queue as CQ
from v70 import model_alias_resolver as AR
def decide_all(candidates, canonical_devices):
    idx=AR.build_index(canonical_devices)
    return [CQ.decide(dict(c), idx) for c in candidates]
