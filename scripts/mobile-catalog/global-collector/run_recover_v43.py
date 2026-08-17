"""V4.3 Workstream B runner — attempts LIVE dedicated-PDP gallery recovery for every missing-primary target, in the
mandated priority order, and rewrites samsung_missing_primary_images.jsonl with attempted methods + rejected counts.
Official Samsung only; no fabrication; a target with no SKU-bound official packshot stays a documented gap."""
from __future__ import annotations

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "brands"))

from global_collector import BrowserSession
from brands.samsung import ADAPTER as SAMSUNG
from recover_dedicated import recover_one

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..",
                   "data", "mobile-catalog-research", "global-collector-v4-3-samsung")


def _priority(t):
    m = t["commercial_model"].lower()
    if m.startswith("galaxy s2") and "fe" not in m and "sm-" not in (t.get("primary_sku") or "").lower():
        return 0                      # S dedicated first
    if "z fold" in m or "z flip" in m:
        return 1                      # Z dedicated
    if m.endswith(" fe") or "s25 fe" in m:
        return 3
    if "a17 5g" in m:
        return 4                      # A17 5G recheck last
    return 2


def main():
    targets = [json.loads(l) for l in open(os.path.join(OUT, "samsung_missing_primary_images.jsonl"), encoding="utf-8") if l.strip()]
    targets.sort(key=_priority)
    results = []
    seen_sha, seen_phash = {}, {}
    with BrowserSession(headless=True) as bs:
        for t in targets:
            print(f"[recover] {t['commercial_model']} -> {t['primary_pdp_url']}", flush=True)
            try:
                r = recover_one(bs, SAMSUNG, t, seen_sha, seen_phash)
            except Exception as e:
                r = {"commercial_model": t["commercial_model"], "series": t.get("series"), "region": t.get("region"),
                     "primary_pdp_url": t["primary_pdp_url"], "recovered": False, "reason": "RECOVERY_EXCEPTION:" + str(e)[:120],
                     "attempted_recovery_methods": ["open_exact_pdp"], "rejected_asset_counts": {}}
            print(f"          recovered={r.get('recovered')} sku={r.get('resolved_sku','')} reason={r.get('reason','')}", flush=True)
            results.append(r)

    with open(os.path.join(OUT, "dedicated_pdp_recovery_results.jsonl"), "w", encoding="utf-8") as f:
        for r in results:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    # rewrite missing-primary with attempted methods + rejected counts; drop any that were recovered
    recovered = {r["commercial_model"] for r in results if r.get("recovered")}
    new_missing = []
    for t in targets:
        if t["commercial_model"] in recovered:
            continue
        rr = next((r for r in results if r["commercial_model"] == t["commercial_model"]), {})
        t["attempted_recovery_methods"] = rr.get("attempted_recovery_methods", [])
        t["rejected_asset_counts"] = rr.get("rejected_asset_counts", {})
        t["recovery_reason"] = rr.get("reason", "")
        t["resolved_sku_from_recovery"] = rr.get("resolved_sku", "")
        new_missing.append(t)
    with open(os.path.join(OUT, "samsung_missing_primary_images.jsonl"), "w", encoding="utf-8") as f:
        for t in new_missing:
            f.write(json.dumps(t, ensure_ascii=False) + "\n")

    # enrich the identity-unconfirmed list with recovery-resolved CANDIDATE modelCodes (NOT auto-promoted to confirmed:
    # a page-config token lacks per-token provenance that it is the primary product's code, so it stays human-review).
    up = os.path.join(OUT, "samsung_identity_unconfirmed.jsonl")
    if os.path.exists(up):
        unconf = [json.loads(l) for l in open(up, encoding="utf-8") if l.strip()]
        by_model = {r["commercial_model"]: r for r in results}
        for u in unconf:
            rr = by_model.get(u["commercial_model"], {})
            u["recovered_candidate_modelcode"] = rr.get("resolved_sku", "")
            u["recovery_identity_source"] = rr.get("identity_source", "")
            u["confirmation_status"] = "CANDIDATE_REQUIRES_HUMAN_REVIEW" if rr.get("resolved_sku") else "UNRESOLVED"
        with open(up, "w", encoding="utf-8") as f:
            for u in unconf:
                f.write(json.dumps(u, ensure_ascii=False) + "\n")

    print(f"\n[recover] attempted={len(results)} recovered={len(recovered)} still_missing={len(new_missing)}")
    print("recovered:", sorted(recovered))
    print("candidate modelcodes surfaced (human-review):",
          {r["commercial_model"]: r.get("resolved_sku") for r in results if r.get("resolved_sku")})


if __name__ == "__main__":
    main()
