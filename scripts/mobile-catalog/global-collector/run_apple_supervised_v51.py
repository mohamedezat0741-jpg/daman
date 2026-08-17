"""GMC Global Collector V5.1 — Apple supervised-store media capture (interactive shell). HOTFIX 1 + HOTFIX 2.

Drives a HEADED browser the HUMAN controls. For each pending model it opens the exact official store page, prints a
clear prompt, waits for the user to select the exact model/finish/storage and press ENTER, then READS the official
network responses + live DOM captured during that human-driven selection. No cart, no purchase, no login automation,
no CAPTCHA bypass, no anti-detection tooling, no proxy rotation.

HOTFIX 1 — failures never disappear (append-only session/failure logs before finalization; non-destructive finalize).
HOTFIX 2 — real captured-response classification + configuration/media extraction (Apple serves config in script/SSR
JSON and serves EXTENSIONLESS CDN images) + real UTC runtime timestamps + safe response inventory.

Flags: --resume --model <name> --headed --retry-failed --list-pending --skip <name> --debug --fixture <name>
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "brands"))

from apple_supervised import (PartNumberIndex, save_checkpoint, checkpoint_path, completed_models, pending_models,
                              pending_by_stage, merge_supervised, SupervisedSelection, CAPTURE_METHOD, process_capture,
                              session_row, failure_row, append_jsonl, read_jsonl, write_snapshot_jsonl, now_iso,
                              assert_live_timestamps, UNEXPECTED_EXCEPTION, BROWSER_OPEN_FAILED, audit_checkpoint,
                              _load_checkpoints, CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND, CONFIG_NOT_CAPTURED,
                              MEDIA_NOT_CAPTURED, run_media_stage, save_primary_image, logical_asset_key,
                              NO_ELIGIBLE_EXACT_PRIMARY, S_CAPTURE_COMPLETED, S_CAPTURE_FAILED, sha256_hex)
from apple_response_extract import assemble_capture, score_config_candidate, candidate_id, classify_media_asset, normalize_media_url
from aggregate_apple import build_apple_aggregate

V5_DIR = os.path.join("data", "mobile-catalog-research", "global-collector-v5-apple")
OUT = os.path.join("data", "mobile-catalog-research", "global-collector-v5-1-apple-supervised")
PROOF_ORDER = ["iPhone 17", "iPhone 17 Pro", "iPhone 17e", "iPhone Air", "iPhone 16 Pro", "iPhone 16e", "iPhone 15 Pro", "iPhone 14"]
_IMG_EXT = (".jpg", ".jpeg", ".png", ".webp", ".avif")

SESSIONS, FAILED, ATTEMPTS = "supervised_sessions.jsonl", "failed_models.jsonl", "collection_attempts.jsonl"
INV_RESP, INV_CFG, INV_MEDIA = "network_response_inventory.jsonl", "configuration_candidates.jsonl", "media_candidate_inventory.jsonl"


def _load_v5_canonical() -> list[dict]:
    return read_jsonl(os.path.join(V5_DIR, "canonical_devices.jsonl"))


def _proof_models(canon: list[dict]) -> list[str]:
    names = {c["canonical_name"] for c in canon}
    ordered = [m for m in PROOF_ORDER if m in names]
    ordered += [c["canonical_name"] for c in canon if c["canonical_name"] not in ordered]
    return ordered[:8]


def _gen_run_id() -> str:
    rid = os.environ.get("GMC_RUN_ID")
    if rid:
        return rid
    import time
    return "run-" + time.strftime("%Y%m%dT%H%M%S")


# ── deterministic offline fixtures (no browser, no human) ───────────────────────────────────────────────
def build_fixture(name: str, model: str = "iPhone 17") -> tuple:
    """Return (responses, dom, finish, storage) for an offline smoke. Models the real 156-response run."""
    responses, dom, finish, storage = [], {}, "", ""
    if name in ("no-config", "real-156-negative"):
        n = 156 if name == "real-156-negative" else 3
        for i in range(n):
            responses.append({"seq": i, "url": f"https://www.apple.com/asset/{i}.js", "status": 200,
                              "resource_type": "script", "content_type": "application/javascript", "body": "console.log(1)"})
        dom = {"heading": model, "final_url": "https://www.apple.com/shop/buy-iphone/iphone-17"}
    elif name == "config-no-media":
        responses = [{"seq": 0, "url": "https://www.apple.com/shop/api/cfg", "status": 200, "resource_type": "fetch",
                      "content_type": "application/json",
                      "body": json.dumps({"selectedProduct": {"partNumber": "MW5G3", "model": model, "finish": "Black", "storage": "256GB"}})}]
        dom = {"heading": model, "final_url": "u", "selected": [{"data_autom": "dimensionColor", "label": "Black"},
                                                               {"data_autom": "dimensionCapacity", "label": "256GB"}]}
        finish, storage = "Black", "256GB"
    elif name == "real-156-positive":
        for i in range(150):
            kind = ("script", "application/javascript", "x=1") if i % 2 else ("image", "image/webp", None)
            url = f"https://store.storeimages.cdn-apple.com/image/{i}" if kind[0] == "image" else f"https://www.apple.com/js/{i}.js"
            responses.append({"seq": i, "url": url, "status": 200, "resource_type": kind[0], "content_type": kind[1], "body": kind[2]})
        # the ONE real configuration fetch (nested SSR-style), the selected model/finish/storage
        responses.append({"seq": 150, "url": "https://www.apple.com/shop/salespitch", "status": 200, "resource_type": "fetch",
                          "content_type": "application/json",
                          "body": json.dumps({"page": {"selectedProduct": {"partNumber": "MW5G3", "model": model,
                                                                            "finish": "Cosmic Orange", "storage": "256GB",
                                                                            "heroImage": "https://store.storeimages.cdn-apple.com/hero/iphone-17-cosmic.jpg"}}})})
        # an unrelated Apple Watch part number elsewhere (must be rejected)
        responses.append({"seq": 151, "url": "https://www.apple.com/shop/nav", "status": 200, "resource_type": "xhr",
                          "content_type": "application/json",
                          "body": json.dumps({"nav": {"partNumber": "MX2X3", "productName": "Apple Watch Series 10"}})})
        # extensionless CDN image response + one direct image
        responses.append({"seq": 152, "url": "https://store.storeimages.cdn-apple.com/image/hero-extensionless", "status": 200,
                          "resource_type": "image", "content_type": "image/webp", "body": None})
        for j in range(153, 156):
            responses.append({"seq": j, "url": f"https://www.apple.com/x/{j}.js", "status": 200, "resource_type": "script",
                              "content_type": "application/javascript", "body": "y=2"})
        dom = {"heading": f"{model}", "final_url": "https://www.apple.com/shop/buy-iphone/iphone-17",
               "selected": [{"data_autom": "dimensionColor", "label": "Cosmic Orange"},
                            {"data_autom": "dimensionCapacity", "label": "256GB"}],
               "media": {"img": ["https://store.storeimages.cdn-apple.com/gallery/iphone-17-front.jpg"],
                         "srcset": ["https://store.storeimages.cdn-apple.com/gallery/iphone-17-back.jpg 2x"], "sources": [], "bg": []}}
        finish, storage = "Cosmic Orange", "256GB"
    return responses, dom, finish, storage


def _capture_selection_live(bs, store_url: str, debug: bool) -> tuple:
    """Open the store page in the HEADED browser, wait for the human to select + press ENTER, then read the official
    network responses + live DOM. Returns (responses, dom). Never reads cookies/auth/headers."""
    if not getattr(bs, "_ctx", None):
        raise RuntimeError("headed browser context unavailable; supervised capture requires --headed with a human")
    page = bs._ctx.new_page()
    responses = []
    asset_cache = {}
    seq = [0]

    def _on_response(resp):
        try:
            ct = resp.headers.get("content-type", "")
            url = resp.url
            i = seq[0]; seq[0] += 1
            body = None
            from apple_response_extract import parse_type_for, is_official_host
            pt = parse_type_for(ct, url)
            if pt in ("JSON", "HTML", "JAVASCRIPT", "TEXT"):
                try:
                    b = resp.body()
                    if b and len(b) <= 3_000_000:
                        body = b.decode("utf-8", "replace")
                except Exception:
                    body = None
            elif pt == "IMAGE" and is_official_host(url):
                # FIX 2: read each official image body ONCE and cache bytes so media selection reuses them (no redownload)
                try:
                    b = resp.body()
                    if b:
                        asset_cache[logical_asset_key(url)] = {"sha256": sha256_hex(b), "size": len(b), "mime": ct,
                                                               "method": "live_response", "_data": b}
                except Exception:
                    pass
            responses.append({"seq": i, "url": url, "status": resp.status,
                              "resource_type": getattr(resp.request, "resource_type", ""), "content_type": ct,
                              "method": resp.request.method, "redirected": False, "body": body})
        except Exception:
            pass

    page.on("response", _on_response)
    page.goto(store_url, wait_until="domcontentloaded", timeout=45000)
    print("\n" + "=" * 70)
    print("  Select the EXACT model, finish and storage in the browser.")
    print(f"  Do NOT add to cart. Store page: {store_url}")
    print("  Press ENTER in the terminal when your selection is complete.")
    print("=" * 70)
    if debug:
        print(f"[debug] stage=await_user_confirmation url={store_url}")
    input()
    dom = {"final_url": store_url, "heading": "", "selected": [], "media": {"img": [], "srcset": [], "sources": [], "bg": []}}
    try:
        dom["final_url"] = page.url
        dom["heading"] = page.eval_on_selector("h1", "e => e.textContent") or ""
        dom["selected"] = page.eval_on_selector_all(
            "[aria-checked=true],[aria-selected=true],input:checked",
            "els => els.map(e => ({data_autom: e.getAttribute('data-autom')||e.getAttribute('data-testid')||'', label: (e.getAttribute('aria-label')||e.textContent||e.value||'').trim().slice(0,60)}))") or []
        dom["media"]["img"] = page.eval_on_selector_all("img", "els => els.map(e => e.currentSrc || e.src).filter(Boolean)") or []
        dom["media"]["srcset"] = page.eval_on_selector_all("img[srcset],source[srcset]", "els => els.map(e => e.getAttribute('srcset')).filter(Boolean)") or []
    except Exception:
        pass
    finally:
        page.close()
    return responses, dom, asset_cache


def _print_debug_summary(cap: dict):
    print(f"[debug] responses_total={cap.get('network_response_count')}")
    print(f"[debug] resource_types={cap.get('resource_type_counts')}")
    print(f"[debug] content_types={cap.get('content_type_counts')}")
    print(f"[debug] body_read_success={cap.get('body_read_success_count')} body_read_failure={cap.get('body_read_failure_count')}")
    print(f"[debug] official_apple_responses={cap.get('official_apple_response_count')}")
    print(f"[debug] config_candidates={cap.get('configuration_candidate_count')} media_candidates={cap.get('media_candidate_count')}")
    print(f"[debug] dom_selection={cap.get('dom_selection')}")
    print(f"[debug] rejection_reasons={cap.get('rejection_reason_counts')}")


def attempt_model(bs, model: str, canon_by_name: dict, region: str, pn_index: PartNumberIndex, run_id: str,
                  finish: str, storage: str, debug: bool, fixture: str | None, accept_selected_variant: bool = False) -> dict:
    """Run ONE supervised attempt end to end and ALWAYS return a structured result. Real UTC timestamps in live mode;
    deterministic sentinel only under --fixture."""
    is_fixture = bool(fixture)
    c = canon_by_name[model]
    store_url = c.get("store_url") or c.get("canonical_url")
    canonical_url = c.get("canonical_url", store_url)
    started = now_iso(is_fixture)
    browser_opened = enter_received = False
    raised, tb_tail, cap = None, "", None
    asset_cache = None
    try:
        if fixture:
            responses, dom, f_fin, f_sto = build_fixture(fixture, model)
            finish, storage = finish or f_fin, storage or f_sto
            browser_opened = enter_received = True
        else:
            responses, dom, asset_cache = _capture_selection_live(bs, store_url, debug)
            browser_opened = enter_received = True
        cap = assemble_capture(responses, dom, model, finish, storage, canonical_url, store_url)
        if asset_cache:
            cap["_asset_cache"] = asset_cache          # FIX 2: reuse live image bytes during media selection
        if debug:
            _print_debug_summary(cap)
    except Exception as e:
        raised = e
        tb_tail = "\n".join("".join(traceback.format_exc()).splitlines()[-8:])
        if debug:
            print(f"[debug] stage=capture_exception type={type(e).__name__} msg={str(e)[:200]}")
    user_confirmed = now_iso(is_fixture) if enter_received else ""
    selected_iso = now_iso(is_fixture)
    res = process_capture(model, canonical_url, store_url, region, finish, storage, cap, pn_index, run_id,
                          selected_iso, downloader=(bs.browser_request if bs and not fixture else None),
                          raised=raised, traceback_tail=tb_tail, accept_selected_variant=accept_selected_variant)
    if raised is not None and res.get("failure_code") == UNEXPECTED_EXCEPTION and not browser_opened:
        res["failure_code"] = BROWSER_OPEN_FAILED
        res["stage"] = "browser"
    # attach HOTFIX-2 diagnostics + timestamps
    if cap:
        res.update({"resource_type_counts": cap.get("resource_type_counts", {}),
                    "content_type_counts": cap.get("content_type_counts", {}),
                    "body_read_success_count": cap.get("body_read_success_count", 0),
                    "body_read_failure_count": cap.get("body_read_failure_count", 0),
                    "official_apple_response_count": cap.get("official_apple_response_count", 0),
                    "dom_selection": cap.get("dom_selection", {})})
    res["_cap"] = cap
    res["_is_fixture"] = is_fixture
    res["_browser_opened"] = browser_opened
    res["_enter_received"] = enter_received
    res["_started_iso"] = started
    res["_user_confirmed_iso"] = user_confirmed
    res["_finished_iso"] = now_iso(is_fixture)
    return res


def persist_attempt(out_dir: str, res: dict, debug: bool):
    """HOTFIX 1/2/3: persist inventories + checkpoint + append session/failure rows BEFORE finalization. Append-only
    logs never truncated. Prints the exact failure reason. Fails visibly on an epoch timestamp in a live run."""
    model = res["commercial_model"]
    cap = res.pop("_cap", None)
    is_fixture = res.pop("_is_fixture", False)
    inv_paths = {"response_inventory_path": os.path.abspath(os.path.join(out_dir, INV_RESP)),
                 "config_candidate_inventory_path": os.path.abspath(os.path.join(out_dir, INV_CFG)),
                 "media_candidate_inventory_path": os.path.abspath(os.path.join(out_dir, INV_MEDIA))}
    if cap:
        for row in cap.get("_inventory", []):
            append_jsonl(os.path.join(out_dir, INV_RESP), {"run_id": res.get("run_id"), "commercial_model": model, **row})
        for row in cap.get("_config_candidates", []):
            append_jsonl(os.path.join(out_dir, INV_CFG), {"run_id": res.get("run_id"), "commercial_model": model, **{k: v for k, v in row.items() if k != "context"}})
        for row in cap.get("_media_candidates", []):
            append_jsonl(os.path.join(out_dir, INV_MEDIA), {"run_id": res.get("run_id"), "commercial_model": model, **row})
    res.update(inv_paths)

    cp = checkpoint_path(out_dir, model)
    try:
        save_checkpoint(out_dir, model, {k: v for k, v in res.items() if not k.startswith("_")})
    except Exception as e:
        res["failure_code"] = res.get("failure_code") or "CHECKPOINT_WRITE_FAILED"
        print(f"[supervised][WARN] checkpoint write failed for {model}: {e}")

    srow = session_row(res, res.get("_started_iso", ""), res.get("_user_confirmed_iso", ""), res.get("_finished_iso", ""),
                       res.get("_browser_opened", False), res.get("_enter_received", False), cp)
    frow = failure_row(res, res.get("_finished_iso", ""))
    frow.update(inv_paths)
    frow.update({"resource_type_counts": res.get("resource_type_counts", {}),
                 "content_type_counts": res.get("content_type_counts", {}),
                 "body_read_success_count": res.get("body_read_success_count", 0),
                 "body_read_failure_count": res.get("body_read_failure_count", 0),
                 "official_apple_response_count": res.get("official_apple_response_count", 0)})
    assert_live_timestamps([srow, frow], fixture=is_fixture)   # HOTFIX 7 invariant: no epoch in a live run

    append_jsonl(os.path.join(out_dir, SESSIONS), srow)
    append_jsonl(os.path.join(out_dir, ATTEMPTS), {k: v for k, v in res.items() if not k.startswith("_")})
    if res.get("failure_code") == "SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL":
        print("\n[supervised][VARIANT_MISMATCH]")
        print(f"  requested_model={res.get('requested_model')}")
        print(f"  selected_model={res.get('selected_model')}")
        print(f"  selected_size={res.get('selected_size')}")
        print(f"  finish={res.get('resolved_finish')}")
        print(f"  storage={res.get('resolved_storage')}")
        print(f"  exact_candidate={res.get('exact_candidate_part_number')}")
        print(f"  evidence={res.get('variant_evidence_sources')}")
        print("  note=NOT saved under the requested model. Re-run with --accept-selected-variant to rebind.")
    if res["status"] != "completed":
        append_jsonl(os.path.join(out_dir, FAILED), frow)
        print("\n[supervised][FAILED]")
        print(f"  model={model}")
        print(f"  stage={res.get('stage')}")
        print(f"  error_code={res.get('failure_code')}")
        print(f"  message={res.get('error_message')}")
        print(f"  responses={res.get('captured_response_count')} config_candidates={res.get('captured_candidate_config_count')} media_candidates={res.get('captured_image_count')}")
        print(f"  inventory={inv_paths['response_inventory_path']}")
        print(f"  failed_record={os.path.abspath(os.path.join(out_dir, FAILED))}")
        if res.get("config_status") == "CONFIG_CAPTURED":
            print("  note=CONFIG_CAPTURED_MEDIA_MISSING — configuration preserved; model remains media-pending")
    else:
        print(f"[supervised][OK] {model} config+media captured")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--region", default="us")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--model", default="")
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--retry-failed", action="store_true")
    ap.add_argument("--list-pending", action="store_true")
    ap.add_argument("--skip", default="")
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--audit-existing-checkpoints", dest="audit_existing_checkpoints", action="store_true")
    ap.add_argument("--replay-run-id", dest="replay_run_id", default="")
    ap.add_argument("--resume-media", dest="resume_media", action="store_true")
    ap.add_argument("--accept-selected-variant", dest="accept_selected_variant", action="store_true")
    ap.add_argument("--fixture", default="", help="offline smoke: no-config | config-no-media | real-156-positive | real-156-negative")
    ap.add_argument("--finish", default=os.environ.get("GMC_SUPERVISED_FINISH", ""))
    ap.add_argument("--storage", default=os.environ.get("GMC_SUPERVISED_STORAGE", ""))
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)

    canon = _load_v5_canonical()
    canon_by_name = {c["canonical_name"]: c for c in canon}
    proof = _proof_models(canon)

    if args.audit_existing_checkpoints:
        _audit_existing(OUT, canon, proof)
        return
    if args.replay_run_id:
        _replay(OUT, args.replay_run_id, canon_by_name, args.region, proof, args.debug)
        return
    if args.resume_media:
        _resume_media(OUT, args.model or "iPhone 17", canon_by_name, args.region, proof, args.headed, args.debug)
        return
    if args.list_pending:
        stages = pending_by_stage(OUT, proof)
        print(json.dumps({"proof_models": proof, "completed": sorted(completed_models(OUT)),
                          "config_pending": stages["config_pending"], "media_pending": stages["media_pending"]}, ensure_ascii=False, indent=2))
        write_snapshot_jsonl(os.path.join(OUT, "pending_models.jsonl"),
                             [{"commercial_model": m, "pending_stage": "config"} for m in stages["config_pending"]]
                             + [{"commercial_model": m, "pending_stage": "media"} for m in stages["media_pending"]])
        return

    targets = [args.model] if args.model else pending_models(OUT, proof)
    if args.skip:
        targets = [m for m in targets if m != args.skip]
    run_id = _gen_run_id()
    pn_index = PartNumberIndex.load(os.path.join(OUT, "part_number_index.json"))
    from global_collector import BrowserSession
    completed_now = failed_now = 0
    bs = None
    try:
        if not args.fixture:
            bs = BrowserSession(headless=not args.headed, supervised=True).__enter__()
        for model in targets:
            if model not in canon_by_name:
                continue
            res = attempt_model(bs, model, canon_by_name, args.region, pn_index, run_id,
                                args.finish, args.storage, args.debug, args.fixture or None, args.accept_selected_variant)
            persist_attempt(OUT, res, args.debug)
            completed_now += 1 if res["status"] == "completed" else 0
            failed_now += 0 if res["status"] == "completed" else 1
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    pn_index.save(os.path.join(OUT, "part_number_index.json"))
    _finalize(OUT, canon, pn_index, args.region, proof)
    print(f"\n[supervised] run_id={run_id} targets={len(targets)} completed={completed_now} failed={failed_now}")
    if failed_now:
        print(f"[supervised] failure rows -> {os.path.abspath(os.path.join(OUT, FAILED))}")


def _audit_existing(out_dir: str, canon: list[dict], proof: list[str]):
    """FIX 3 — audit persisted checkpoints; a config-captured record whose finish/storage are empty (while DOM reported
    them) or whose identity does not reference an accepted candidate is downgraded to CONFIG_CAPTURE_INVALIDATED_
    REQUIRES_REBIND and moved back to config-pending. History is PRESERVED (original appended to the audit log)."""
    invalidated = []
    for cp in _load_checkpoints(out_dir):
        a = audit_checkpoint(cp)
        if a["invalid"]:
            model = cp["commercial_model"]
            append_jsonl(os.path.join(out_dir, "checkpoint_audit.jsonl"),
                         {"auditedAtIso": now_iso(False), "commercial_model": model, "reasons": a["reasons"],
                          "invalidated_from_status": cp.get("status"), "original_selection": cp.get("selection")})
            cp["invalidated_from_status"] = cp.get("status")
            cp["status"] = CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND
            cp["config_status"] = CONFIG_NOT_CAPTURED   # -> back to config-pending
            cp["media_status"] = MEDIA_NOT_CAPTURED
            cp["audit_reasons"] = a["reasons"]
            save_checkpoint(out_dir, model, cp)
            invalidated.append(model)
    _finalize(out_dir, canon, PartNumberIndex.load(os.path.join(out_dir, "part_number_index.json")), "us", proof)
    print(json.dumps({"audited_invalidated": invalidated,
                      "note": "downgraded to CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND; moved to config-pending; history preserved"}, ensure_ascii=False, indent=2))


def _variant_scope_check(out_dir: str, canon_names: set, resolved_model: str, part_number: str, evidence: list) -> dict:
    """FIX 6 — if the resolved variant is outside the current canonical proof set, record a scope gap + a research
    candidate; NEVER expand canonical scope automatically and NEVER force the evidence into a different variant."""
    if resolved_model in canon_names:
        return {"in_scope": True, "resolved_model": resolved_model}
    gap = {"discovered_variant": resolved_model, "part_number": part_number, "evidence_sources": evidence,
           "state": "DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET",
           "note": "research candidate only; canonical scope NOT altered automatically",
           "human_identity_approved": False, "production_db_approved": False}
    append_jsonl(os.path.join(out_dir, "scope_gap.jsonl"), gap)
    append_jsonl(os.path.join(out_dir, "research_candidates.jsonl"),
                 {"commercial_model": resolved_model, "part_number": part_number, "source": "supervised_variant_resolution",
                  "status": "RESEARCH_CANDIDATE", "human_identity_approved": False, "production_db_approved": False})
    return {"in_scope": False, "resolved_model": resolved_model, "scope_gap": gap}


def _replay(out_dir: str, run_id: str, canon_by_name: dict, region: str, proof: list[str], debug: bool):
    """DETERMINISTIC REPLAY — consume the already-persisted safe inventories for a run (NO browser). Re-score
    configuration candidates with the strict finish+storage rule, decide whether identity is proven, classify + attempt
    to download eligible official media, and persist detailed decisions. Never preserves a rejected candidate."""
    import urllib.request
    all_run = (not run_id) or run_id == "latest"

    def _match(r):
        return all_run or r.get("run_id") == run_id
    cfg_rows = [r for r in read_jsonl(os.path.join(out_dir, "configuration_candidates.jsonl")) if _match(r)]
    media_rows = [r for r in read_jsonl(os.path.join(out_dir, "media_candidate_inventory.jsonl")) if _match(r)]
    model = next((r.get("commercial_model") for r in cfg_rows if r.get("commercial_model")), None) or next(iter(canon_by_name), None)
    # DOM selection: prefer the model's checkpoint; fall back to the append-only attempt history (survives a bad rerun)
    cp = next((p for p in _load_checkpoints(out_dir) if p.get("commercial_model") == model), {})
    dom = cp.get("dom_selection") or {}
    if not dom.get("finish") and not dom.get("storage"):
        for r in reversed(read_jsonl(os.path.join(out_dir, "collection_attempts.jsonl"))):
            if r.get("commercial_model") == model and (r.get("dom_selection") or {}).get("finish"):
                dom = r["dom_selection"]; break
    sel_finish, sel_storage = dom.get("finish", ""), dom.get("storage", "")

    # HOTFIX 5 — resolve the exact selected variant (Pro vs Pro Max) BEFORE binding. Recover the selected size from the
    # persisted analytics text (no tracking ids), corroborate with a config candidate, and never save under the wrong variant.
    from apple_variant_resolve import extract_selected_size_from_texts, resolve_variant
    inv_urls = [r.get("url", "") for r in read_jsonl(os.path.join(out_dir, "network_response_inventory.jsonl")) if _match(r)]
    device_size = dom.get("device_size") or extract_selected_size_from_texts(inv_urls)
    analytics_state = {"device_size": device_size, "finish": sel_finish, "storage": sel_storage, "source": "APPLE_SELECTION_ANALYTICS"} if device_size else {}
    resolution = resolve_variant(model, {**dom, "device_size": device_size}, analytics_state,
                                 [{"candidate_model": r.get("candidate_model"), "candidate_part_number": r.get("candidate_part_number"),
                                   "candidate_finish": r.get("candidate_finish"), "candidate_storage": r.get("candidate_storage")} for r in cfg_rows],
                                 selected_finish=sel_finish, selected_storage=sel_storage)
    if resolution.get("resolved_model") != model and resolution.get("variant_resolution") not in ("TRIVIAL", "", None):
        rmodel = resolution["resolved_model"]
        part = resolution.get("part_number", "")
        scope = _variant_scope_check(out_dir, set(canon_by_name), rmodel, part, resolution.get("evidence_sources", []))
        rid = "replay-" + (run_id or "latest")
        append_jsonl(os.path.join(out_dir, SESSIONS), {"run_id": rid, "commercial_model": model, "mode": "replay",
                     "status": "CAPTURE_FAILED", "startedAtIso": now_iso(False), "finishedAtIso": now_iso(False),
                     "failure_code": "SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL"})
        append_jsonl(os.path.join(out_dir, FAILED), {"run_id": rid, "commercial_model": model, "stage": "variant_resolution",
                     "error_code": "SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL", "requested_model": model,
                     "selected_model": rmodel, "selected_size": device_size, "exact_candidate": part,
                     "scope": scope.get("scope_gap", {}).get("state", "IN_SCOPE"), "failedAtIso": now_iso(False)})
        print(json.dumps({"replay_run_id": run_id, "requested_model": model, "selected_model": rmodel,
                          "selected_size": device_size, "finish": sel_finish, "storage": sel_storage,
                          "accepted_candidate": part, "variant_resolution": resolution.get("variant_resolution"),
                          "evidence_sources": resolution.get("evidence_sources"),
                          "scope": ("IN_SCOPE" if scope["in_scope"] else "DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET"),
                          "result": "SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL",
                          "note": "Pro Max evidence NOT saved under iPhone 17 Pro"}, ensure_ascii=False, indent=2))
        return

    # re-score persisted candidates against the DOM selection with the NEW strict rule
    rescored = []
    for r in cfg_rows:
        cand = {"source_url": r.get("source_url", ""), "source_type": "replay", "path": r.get("path", ""),
                "part_number": r.get("candidate_part_number", ""), "config_id": r.get("candidate_config_id", ""),
                "model": r.get("candidate_model", ""), "finish": "", "storage": "", "context": ""}
        cand["candidate_id"] = candidate_id(cand)
        rescored.append(score_config_candidate(cand, model, sel_finish, sel_storage))
    accepted = [c for c in rescored if c["accepted"]]
    distinct = {(c["candidate_part_number"], c["candidate_config_id"]) for c in accepted}
    accepted_config = None
    if len(distinct) == 1 and accepted:
        b = max(accepted, key=lambda c: c["match_score"])
        accepted_config = {"candidate_id": b["candidate_id"], "source_url": b.get("source_url"), "path": b.get("path"),
                           "score": b["match_score"], "part_number": b["candidate_part_number"],
                           "config_id": b["candidate_config_id"], "model": b["candidate_model"],
                           "finish": b["candidate_finish"], "storage": b["candidate_storage"],
                           "evidence": f"replay accepted {b['candidate_id']} score {b['match_score']}"}
    media_cands = [{"asset_url": r.get("normalized_asset_url") or r.get("asset_url"), "content_type": r.get("content_type", ""),
                    "candidate_class": r.get("candidate_class"), "model_match": r.get("model_match"),
                    "finish_match": r.get("finish_match"), "rejection_reasons": r.get("rejection_reasons", [])} for r in media_rows]
    captured = {"accepted_config": accepted_config, "config_ambiguous": len(distinct) > 1, "dom_selection": dom,
                "selected_finish": sel_finish, "selected_storage": sel_storage, "canonical_url": cp.get("canonical_url", ""),
                "store_config_url": cp.get("store_url", ""), "network_response_count": max(1, len(cfg_rows)),
                "configuration_candidate_count": len(accepted), "_media_candidates": media_cands, "image_urls": [m["asset_url"] for m in media_cands]}

    def _dl(url):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return (r.read(), r.headers.get("content-type", ""))
        except Exception:
            return (None, None)

    pn_index = PartNumberIndex.load(os.path.join(out_dir, "part_number_index.json"))
    res = process_capture(model, cp.get("canonical_url", ""), cp.get("store_url", ""), region, sel_finish, sel_storage,
                          captured, pn_index, "replay-" + (run_id or "latest"), now_iso(False), downloader=_dl)
    res.update({"_browser_opened": False, "_enter_received": True, "_started_iso": now_iso(False),
                "_user_confirmed_iso": now_iso(False), "_finished_iso": now_iso(False), "_is_fixture": False,
                "_cap": {"_inventory": [], "_config_candidates": rescored, "_media_candidates": media_cands}})
    persist_attempt(out_dir, res, debug)
    pn_index.save(os.path.join(out_dir, "part_number_index.json"))
    _finalize(out_dir, [canon_by_name[m] for m in canon_by_name], pn_index, region, proof)
    outcome = ("EXACT_CONFIG_PROVEN" if accepted_config else "CONFIGURATION_IDENTITY_NOT_PROVEN")
    print(json.dumps({"replay_run_id": run_id, "model": model, "dom_finish": sel_finish, "dom_storage": sel_storage,
                      "rescored_candidates": len(rescored), "newly_accepted": len(accepted),
                      "accepted_part_number": (accepted_config or {}).get("part_number", ""),
                      "config_outcome": outcome, "status": res["status"], "failure_code": res.get("failure_code"),
                      "media_accepted": bool(res.get("primary"))}, ensure_ascii=False, indent=2))


def _eligible_media_for(out_dir: str, model: str) -> list:
    """Load already-discovered media candidates for a model and keep only the eligible ones (model+finish match, not
    swatch/feature/rejected). Prefers the persisted media_candidate_inventory; falls back to the checkpoint provenance."""
    rows = [r for r in read_jsonl(os.path.join(out_dir, "media_candidate_inventory.jsonl")) if r.get("commercial_model") == model]
    if not rows:
        cp = next((p for p in _load_checkpoints(out_dir) if p.get("commercial_model") == model), {})
        rows = [{"asset_url": p.get("normalized_asset_url"), "candidate_class": p.get("candidate_class"),
                 "model_match": p.get("model_match"), "finish_match": p.get("finish_match")} for p in cp.get("provenance", [])]
    out, seen = [], set()
    for r in rows:
        url = normalize_media_url(r.get("normalized_asset_url") or r.get("asset_url") or "")
        if not url:
            continue
        lk = logical_asset_key(url)
        if lk in seen:
            continue
        seen.add(lk)
        klass = r.get("candidate_class")
        if klass in ("SWATCH", "FEATURE"):
            continue
        if r.get("model_match") is False or r.get("finish_match") is False:
            continue
        out.append({"asset_url": url, "candidate_class": klass, "model_match": r.get("model_match"), "finish_match": r.get("finish_match")})
    return out


def _resume_media(out_dir: str, model: str, canon_by_name: dict, region: str, proof: list[str], headed: bool, debug: bool):
    """FIX 3 — MEDIA-ONLY resume. Load the PROVEN configuration; do NOT reselect finish/storage or rescore config.
    Open the exact store page (headed) and download the already-approved eligible media through the BROWSER CONTEXT,
    then save exactly one exact primary and update the snapshot. Prior attempts are preserved."""
    cp = next((p for p in _load_checkpoints(out_dir) if p.get("commercial_model") == model), {})
    sel_d = cp.get("selection") or {}
    if not (sel_d.get("accepted_candidate_id") or sel_d.get("product_config_id")) or not sel_d.get("part_number"):
        print(json.dumps({"resume_media": model, "error": "configuration not proven — run --audit-existing-checkpoints then --replay-run-id first"}, ensure_ascii=False, indent=2))
        return
    sel = SupervisedSelection(**{k: v for k, v in sel_d.items() if k in SupervisedSelection.__dataclass_fields__})
    media_cands = _eligible_media_for(out_dir, model)
    store_url = cp.get("store_url") or (canon_by_name.get(model, {}) or {}).get("store_url") or (canon_by_name.get(model, {}) or {}).get("canonical_url")
    print("\n" + "=" * 70)
    print("  The exact configuration is already proven:")
    print(f"  {model} / {sel.finish} / {sel.storage} / {sel.part_number}")
    print("  The browser will be used only to retrieve official selected-finish media.")
    print(f"  Store page: {store_url}")
    print("  Press ENTER when the Apple product page is fully loaded.")
    print("=" * 70)

    cache = {}
    run_id = _gen_run_id()
    from global_collector import BrowserSession
    best, prov = None, []
    bs = None
    try:
        bs = BrowserSession(headless=not headed, supervised=True).__enter__()
        if getattr(bs, "_ctx", None):
            page = bs._ctx.new_page()
            try:
                page.goto(store_url, wait_until="domcontentloaded", timeout=45000)
            except Exception:
                pass
            input()
            page.close()
        # browser-context downloader (cookie-bound via ctx.request.get) — the sanctioned path for supervised Apple media
        downloader = (lambda u: bs.browser_request(u))
        best, prov = run_media_stage(model, sel, media_cands, downloader=downloader, cache=cache)
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    started = now_iso(False)
    primary = None
    if best is not None:
        saved = save_primary_image(out_dir, best["_data"], best["image_sha256"])
        primary = {"commercial_model": model, "match_strength": best["match_strength"], "image_sha256": best["image_sha256"],
                   "source_url": best["source_url"], "width": best["width"], "height": best["height"],
                   "candidate_class": best["candidate_class"], **saved}
        cp["media_status"] = "MEDIA_CAPTURED"
        cp["status"] = "completed"
        cp["session_status"] = S_CAPTURE_COMPLETED
        cp["primary"] = primary
        cp["provenance"] = (cp.get("provenance") or []) + prov     # preserve prior attempts
        cp["run_id"] = run_id
        save_checkpoint(out_dir, model, cp)
        # browser_asset_cache.json — metadata ONLY (no bytes, no cookies/headers)
        write_snapshot_jsonl(os.path.join(out_dir, "browser_asset_cache.json"),
                             [{"logical_key": k, "sha256": v.get("sha256"), "size": v.get("size"), "mime": v.get("mime"), "method": v.get("method")} for k, v in cache.items()])
    else:
        cp["provenance"] = (cp.get("provenance") or []) + prov
        cp["media_failure_code"] = NO_ELIGIBLE_EXACT_PRIMARY
        save_checkpoint(out_dir, model, cp)

    # append-only session/failure history
    srow = {"run_id": run_id, "commercial_model": model, "startedAtIso": started, "userConfirmedAtIso": now_iso(False),
            "finishedAtIso": now_iso(False), "status": (S_CAPTURE_COMPLETED if primary else S_CAPTURE_FAILED),
            "media_candidate_count": len(media_cands), "media_accepted": bool(primary), "capture_method": CAPTURE_METHOD,
            "mode": "resume-media"}
    append_jsonl(os.path.join(out_dir, SESSIONS), srow)
    if not primary:
        append_jsonl(os.path.join(out_dir, FAILED), {"run_id": run_id, "commercial_model": model, "stage": "media",
                     "error_code": NO_ELIGIBLE_EXACT_PRIMARY, "failedAtIso": now_iso(False),
                     "media_candidate_count": len(media_cands)})
    pn_index = PartNumberIndex.load(os.path.join(OUT, "part_number_index.json"))
    _finalize(out_dir, [canon_by_name[m] for m in canon_by_name], pn_index, region, proof)
    print(json.dumps({"resume_media": model, "eligible_media": len(media_cands),
                      "media_accepted": bool(primary),
                      "primary": {"class": primary["candidate_class"], "dimensions": primary["dimensions"],
                                  "sha256": primary["image_sha256"][:16], "original": primary["original_path"]} if primary else None,
                      "outcome": ("MEDIA_CAPTURED" if primary else NO_ELIGIBLE_EXACT_PRIMARY)}, ensure_ascii=False, indent=2))


def _finalize(out_dir: str, canon: list[dict], pn_index: PartNumberIndex, region: str, proof: list[str]):
    """HOTFIX 3 — NON-DESTRUCTIVE. Rebuild ONLY snapshot files atomically from checkpoints; never touch append-only
    attempt history (sessions/failed/attempts/inventories)."""
    from apple_supervised import _load_checkpoints, _cp_config_captured, _cp_media_captured
    cps = _load_checkpoints(out_dir)
    conflicted = pn_index.conflicted_models()
    sels = [SupervisedSelection(**{k: v for k, v in p["selection"].items() if k in SupervisedSelection.__dataclass_fields__})
            for p in cps if p.get("selection") and _cp_config_captured(p)]
    primaries = [p["primary"] for p in cps if _cp_media_captured(p) and p.get("primary") and p["commercial_model"] not in conflicted]
    prov = [a for p in cps for a in p.get("provenance", [])]
    merged_canon = merge_supervised(canon, sels, conflicted)
    build_apple_aggregate(merged_canon, primaries, out_dir, asset_provenance=prov, source_status=[{"source": "supervised", "status": "OK"}])

    write_snapshot_jsonl(os.path.join(out_dir, "selected_configurations.jsonl"), [s.to_json() for s in sels], protect_nonempty=True)
    write_snapshot_jsonl(os.path.join(out_dir, "product_configuration_evidence.jsonl"), [s.to_json() for s in sels], protect_nonempty=True)
    write_snapshot_jsonl(os.path.join(out_dir, "media_manifests.jsonl"),
                         [{"commercial_model": s.commercial_model, "media_manifest_url": s.media_manifest_url, "media_manifest_hash": s.media_manifest_hash} for s in sels])
    write_snapshot_jsonl(os.path.join(out_dir, "asset_provenance.jsonl"), prov)
    write_snapshot_jsonl(os.path.join(out_dir, "configuration_conflicts.jsonl"), pn_index.conflicts())
    stages = pending_by_stage(out_dir, proof)
    write_snapshot_jsonl(os.path.join(out_dir, "pending_models.jsonl"),
                         [{"commercial_model": m, "pending_stage": "config"} for m in stages["config_pending"]]
                         + [{"commercial_model": m, "pending_stage": "media"} for m in stages["media_pending"]])
    if not os.path.exists(os.path.join(out_dir, "additional_gallery_images.jsonl")):
        write_snapshot_jsonl(os.path.join(out_dir, "additional_gallery_images.jsonl"), [])
    for name in (SESSIONS, FAILED, ATTEMPTS):
        p = os.path.join(out_dir, name)
        if not os.path.exists(p):
            open(p, "a", encoding="utf-8").close()


if __name__ == "__main__":
    main()
