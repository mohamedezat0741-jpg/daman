"""GMC Global Collector V6.1 — automatic official model-media backfill (BATCH runner).

Resolves ONE official model-level image for every V6 record still MODEL_IMAGE_MISSING, in a single batch, with NO
per-device prompt, NO manual finish/storage selection, NO part-number binding, NO headed/manual browser, NO login,
cart, purchase, CAPTCHA bypass or proxy rotation. Fetch transport is a HEADLESS, automated session (as V5 discovery
used). Attempts/failures are append-only; the aggregate + Excel are rebuilt atomically. Idempotent + restartable:
an already-validated image is never re-fetched or downgraded.

Flags: --all-missing (default) --model "<name>" --dry-run --resume --max-assets-per-model N
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "brands"))

from v6_media_backfill import (official_pages_for, extract_cdn_candidates, accept_model_media, save_backfill_image,
                               reconcile_and_write, CROSS_MODEL_DUPLICATE, SOURCE_PAGE_UNREACHABLE, NO_CANDIDATES_FOUND)

V6_DIR = os.path.join("data", "mobile-catalog-research", "global-collector-v6-apple")
V51_DIR = os.path.join("data", "mobile-catalog-research", "global-collector-v5-1-apple-supervised")
ATTEMPTS, FAILURES = "media_backfill_attempts.jsonl", "media_backfill_failures.jsonl"


def _jsonl(p):
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def _append(path, rows):
    if not rows:
        return
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps({k: v for k, v in r.items() if not k.startswith("_")}, ensure_ascii=False) + "\n")
        f.flush(); os.fsync(f.fileno())


def _preserved_candidates(model: str) -> list[str]:
    """Source 1/2: official CDN packshot URLs already preserved in the V5.1 media inventory for this model."""
    from v6_media_backfill import extract_cdn_candidates as _e
    from apple_response_extract import classify_media_asset, normalize_media_url, is_official_host
    urls = []
    for r in _jsonl(os.path.join(V51_DIR, "media_candidate_inventory.jsonl")):
        if r.get("commercial_model") != model:
            continue
        u = normalize_media_url(r.get("normalized_asset_url") or r.get("asset_url") or "")
        if u and is_official_host(u):
            cls = classify_media_asset(u, model, "")
            if cls["candidate_class"] in ("FRONT", "BACK", "COMPOSITION", "HERO", "HERO_RENDER", "GALLERY_RENDER", "GALLERY") and cls["model_match"] and not cls["rejection_reasons"]:
                urls.append(u)
    return urls


def _fetch_candidates(bs, model: str, region: str, debug: bool) -> tuple:
    """Source 3/4/5: fetch official Apple pages (headless, automated) and extract CDN packshot candidates."""
    urls, reached = [], False
    for page in official_pages_for(model, region):
        try:
            br = bs.browse(page)
        except Exception:
            continue
        if not br.ok:
            continue
        reached = True
        urls += extract_cdn_candidates(br.html or "", model)
        urls += [u for u in (br.image_urls or []) if extract_cdn_candidates(f'"{u}"', model)]
        if debug:
            print(f"[backfill][debug] {model} page={page} candidates so far={len(dict.fromkeys(urls))}")
        if urls:
            break
    return list(dict.fromkeys(urls)), reached


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all-missing", dest="all_missing", action="store_true", default=True)
    ap.add_argument("--model", default="")
    ap.add_argument("--region", default="us")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--max-assets-per-model", dest="max_assets", type=int, default=12)
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()

    records = _jsonl(os.path.join(V6_DIR, "canonical_devices.jsonl"))
    if not records:
        print(json.dumps({"error": "V6 canonical_devices.jsonl not found — run the V6 batch first"})); return
    existing_primaries = _jsonl(os.path.join(V6_DIR, "primary_images.jsonl"))
    validated_models = {p["commercial_model"] for p in existing_primaries if p.get("validation") == "MODEL_IMAGE_VALIDATED"}

    targets = [r["commercial_model"] for r in records if r.get("image_status") == "MODEL_IMAGE_MISSING"]
    if args.model:
        targets = [args.model] if args.model in {r["commercial_model"] for r in records} else []
    if args.resume:
        targets = [m for m in targets if m not in validated_models]   # idempotent: skip already-resolved

    # seen shas across models (existing validated + this run) for cross-model duplicate detection
    seen_shas = {p["image_sha256"]: p["commercial_model"] for p in existing_primaries if p.get("image_sha256")}
    new_primaries, new_gallery, all_attempts, all_failures, dup_reviews = {}, [], [], [], []

    bs = None
    try:
        from global_collector import BrowserSession
        bs = BrowserSession(headless=True, supervised=False).__enter__()   # headless, automated — NOT headed/manual
        downloader = (lambda u: bs.browser_request(u))
        for model in targets:
            print(f"[backfill] {model}", flush=True)
            cands = _preserved_candidates(model)
            reached = bool(cands)
            if not cands:
                cands, reached = _fetch_candidates(bs, model, args.region, args.debug)
            if not cands:
                all_failures.append({"commercial_model": model, "code": (NO_CANDIDATES_FOUND if reached else SOURCE_PAGE_UNREACHABLE),
                                     "reason": "no official CDN packshot candidate found" if reached else "official source page unreachable"})
                print(f"          no candidates ({'no packshot' if reached else 'source unreachable'})", flush=True)
                continue
            res = accept_model_media(model, cands, downloader, seen_shas, max_assets=args.max_assets)
            all_attempts += res["attempts"]; all_failures += res["failures"]
            dup_reviews += [f for f in res["failures"] if f.get("code") == CROSS_MODEL_DUPLICATE]
            if res["primary"] and not args.dry_run:
                saved = save_backfill_image(V6_DIR, res["primary"]["_data"], res["primary"]["format"], res["primary"]["image_sha256"])
                new_primaries[model] = {"commercial_model": model, "color": res["primary"]["color"],
                                        "candidate_class": res["primary"]["candidate_class"], "asset_url": res["primary"]["asset_url"],
                                        "match_strength": res["primary"]["match_strength"], "validation": "MODEL_IMAGE_VALIDATED", **saved}
                new_gallery += [{"commercial_model": model, "color": g["color"], "candidate_class": g["candidate_class"],
                                 "asset_url": g["asset_url"], "image_sha256": g["image_sha256"], "validation": "MODEL_IMAGE_VALIDATED"} for g in res["gallery"]]
                print(f"          RESOLVED primary {saved['dimensions']} sha {saved['image_sha256'][:16]}", flush=True)
            elif res["primary"] and args.dry_run:
                new_primaries[model] = {"commercial_model": model, "validation": "MODEL_IMAGE_VALIDATED",
                                        "image_sha256": res["primary"]["image_sha256"], "dimensions": f"{res['primary']['width']}x{res['primary']['height']}",
                                        "candidate_class": res["primary"]["candidate_class"], "asset_url": res["primary"]["asset_url"], "color": res["primary"]["color"]}
                print(f"          [dry-run] would resolve {res['primary']['width']}x{res['primary']['height']}", flush=True)
            else:
                print(f"          UNRESOLVED (no eligible official image)", flush=True)

        # AUTO-DISCOVERED Pro Max: collect media into a separate research file only (never canonical)
        auto_media = []
        for a in _jsonl(os.path.join(V6_DIR, "auto_discovered_candidates.jsonl")):
            m = a["commercial_model"]
            ac = _preserved_candidates(m) or _fetch_candidates(bs, m, args.region, args.debug)[0]
            if ac:
                res = accept_model_media(m, ac, downloader, dict(seen_shas), max_assets=args.max_assets)
                if res["primary"]:
                    auto_media.append({"commercial_model": m, "asset_url": res["primary"]["asset_url"],
                                       "image_sha256": res["primary"]["image_sha256"], "dimensions": f"{res['primary']['width']}x{res['primary']['height']}",
                                       "status": "AUTO_DISCOVERED_CANONICAL_CANDIDATE", "production_db_approved": False,
                                       "note": "research-candidate media; NOT in canonical"})
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    _append(os.path.join(V6_DIR, ATTEMPTS), all_attempts)
    _append(os.path.join(V6_DIR, FAILURES), all_failures)
    report = reconcile_and_write(V6_DIR, records, existing_primaries, new_primaries, new_gallery,
                                 locals().get("auto_media", []), dup_reviews, dry_run=args.dry_run)
    if not args.dry_run:
        try:
            from v6_excel import build as build_excel
            build_excel(V6_DIR)
        except Exception as e:
            print(f"[backfill][warn] excel rebuild: {e}")
    print("\n" + json.dumps({"targets": len(targets), "resolved": len(new_primaries), "still_review": report["review_required"],
                             "catalog_ready": report["catalog_ready"], "with_optional_gaps": report["catalog_ready_with_optional_gaps"],
                             "invariants_all_passed": report["invariants_all_passed"], "dry_run": args.dry_run,
                             "preserved_iphone17": "iPhone 17" in validated_models}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
