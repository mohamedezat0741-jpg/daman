"""Build canonical candidates from normalized device-identity candidates + unresolved supplier models."""
from scale import candidate_queue as CQ
def build_from_normalized(identity_rows, unresolved_supplier=None):
    cands=[]
    for r in identity_rows or []:
        ev=[{"source_id":r.get("source_id"),"source_tier":r.get("source_tier"),"model_codes":r.get("model_codes",[])}]
        cands.append(CQ.build_candidate(r["brand"], r["commercial_model"], ev))
    for u in unresolved_supplier or []:
        cands.append(CQ.build_candidate(u.get("brand",""), u.get("commercial_model",u.get("input_name","")),
                                        [{"source_id":u.get("source_id"),"source_tier":CQ.T3,"model_codes":u.get("model_codes",[])}]))
    return cands
