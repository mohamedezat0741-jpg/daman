"""GMC Global Collector V6.2 — multi-source official media resolver (BATCH runner).

For every V6 record still MODEL_IMAGE_MISSING, search official Apple sources in deterministic order (preserved evidence
-> product/spec/compare/support-identify/newsroom/store), extract CDN media, and resolve ONE official model-level image
per model. Fully HEADLESS + unattended — no per-device prompt, no manual finish/storage selection, no part-number
binding, no login/cart/purchase/CAPTCHA/proxy. Only official Apple domains. Idempotent: an already-validated image is
never re-fetched or downgraded.

Flags: --all-missing (default) --model "<name>" --dry-run --resume --max-assets-per-model N
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "brands"))

from multi_source_media_resolver import build_sources, resolve_model_media, classify_source, extract_source_candidates
from v6_media_backfill import save_backfill_image, reconcile_and_write, CROSS_MODEL_DUPLICATE, NO_ELIGIBLE_OFFICIAL_IMAGE

V6_DIR = os.path.join("data", "mobile-catalog-research", "global-collector-v6-apple")
V51_DIR = os.path.join("data", "mobile-catalog-research", "global-collector-v5-1-apple-supervised")
ATTEMPTS, FAILURES, CANDIDATES = "multisource_attempts.jsonl", "multisource_failures.jsonl", "multisource_candidates.jsonl"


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


def _preserved_source(model: str) -> dict | None:
    """Source 1: official CDN packshot URLs already preserved in V5.1/V6 inventories."""
    urls = []
    for f in (os.path.join(V51_DIR, "media_candidate_inventory.jsonl"),):
        for r in _jsonl(f):
            if r.get("commercial_model") == model:
                u = r.get("normalized_asset_url") or r.get("asset_url")
                if u:
                    urls.append(f'"{u}"')
    return {"source_type": "PRESERVED_EVIDENCE", "source_url": "v5.1_inventory", "html": " ".join(urls), "image_urls": []} if urls else None


def _fetch_sources(bs, model: str, region: str, debug: bool) -> list:
    fetched = []
    pre = _preserved_source(model)
    if pre:
        fetched.append(pre)
    for source_type, url in build_sources(model, region):
        try:
            br = bs.browse(url)
        except Exception:
            continue
        if not br.ok:
            continue
        fetched.append({"source_type": source_type, "source_url": url, "html": br.html or "", "image_urls": br.image_urls or []})
        if debug:
            n = len(extract_source_candidates(br.html or "", br.image_urls or [], model))
            print(f"[multisource][debug] {model} <{source_type}> {url} candidates={n}", flush=True)
    return fetched


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all-missing", dest="all_missing", action="store_true", default=True)
    ap.add_argument("--model", default="")
    ap.add_argument("--region", default="us")
    ap.add_argument("--dry-run", dest="dry_run", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--max-assets-per-model", dest="max_assets", type=int, default=10)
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
        targets = [m for m in targets if m not in validated_models]

    seen_shas = {p["image_sha256"]: p["commercial_model"] for p in existing_primaries if p.get("image_sha256")}
    new_primaries, new_gallery, all_attempts, all_failures, all_candidates, dup_reviews = {}, [], [], [], [], []
    provenance_rows = []

    bs = None
    try:
        from global_collector import BrowserSession
        bs = BrowserSession(headless=True, supervised=False).__enter__()   # headless, unattended — no human, no headed
        downloader = (lambda u: bs.browser_request(u))
        for model in targets:
            print(f"[multisource] {model}", flush=True)
            fetched = _fetch_sources(bs, model, args.region, args.debug)
            res = resolve_model_media(model, fetched, downloader, seen_shas, max_assets=args.max_assets)
            all_attempts += [{**a, "run": "v6.2"} for a in res["attempts"]]
            all_failures += res["failures"]
            all_candidates += [{"commercial_model": model, **c} for c in res["candidates"]]
            dup_reviews += [f for f in res["failures"] if f.get("code") == CROSS_MODEL_DUPLICATE]
            print(f"          sources={res['sources_searched']} candidates={len(res['candidates'])}", flush=True)
            if res["primary"] and not args.dry_run:
                saved = save_backfill_image(V6_DIR, res["primary"]["_data"], res["primary"]["format"], res["primary"]["image_sha256"])
                new_primaries[model] = {"commercial_model": model, "color": res["primary"]["color"],
                                        "candidate_class": res["primary"]["candidate_class"], "asset_url": res["primary"]["asset_url"],
                                        "source_type": res["primary"].get("source_type"), "match_strength": res["primary"]["match_strength"],
                                        "validation": "MODEL_IMAGE_VALIDATED", **saved}
                new_gallery += [{"commercial_model": model, "color": g["color"], "candidate_class": g["candidate_class"],
                                 "asset_url": g["asset_url"], "image_sha256": g["image_sha256"], "source_type": g.get("source_type"),
                                 "validation": "MODEL_IMAGE_VALIDATED"} for g in res["gallery"]]
                provenance_rows.append({"commercial_model": model, "source_type": res["primary"].get("source_type"),
                                        "source_url": res["primary"].get("source_url"), "asset_url": res["primary"]["asset_url"]})
                print(f"          RESOLVED via {res['primary'].get('source_type')} {saved['dimensions']} sha {saved['image_sha256'][:16]}", flush=True)
            elif res["primary"] and args.dry_run:
                new_primaries[model] = {"commercial_model": model, "validation": "MODEL_IMAGE_VALIDATED",
                                        "image_sha256": res["primary"]["image_sha256"], "candidate_class": res["primary"]["candidate_class"],
                                        "asset_url": res["primary"]["asset_url"], "color": res["primary"]["color"]}
            else:
                all_failures.append({"commercial_model": model, "code": NO_ELIGIBLE_OFFICIAL_IMAGE,
                                     "sources_searched": res["sources_searched"], "reason": "no eligible official image across sources"})
                print(f"          UNRESOLVED across {len(fetched)} sources", flush=True)
    finally:
        if bs is not None:
            try:
                bs.__exit__(None, None, None)
            except Exception:
                pass

    _append(os.path.join(V6_DIR, ATTEMPTS), all_attempts)
    _append(os.path.join(V6_DIR, FAILURES), all_failures)
    _append(os.path.join(V6_DIR, CANDIDATES), all_candidates)
    # merge new provenance into source_provenance.jsonl (append)
    _append(os.path.join(V6_DIR, "source_provenance.jsonl"), provenance_rows)

    report = reconcile_and_write(V6_DIR, records, existing_primaries, new_primaries, new_gallery, [], dup_reviews, dry_run=args.dry_run)
    if not args.dry_run:
        try:
            from v6_excel import build as build_excel
            build_excel(V6_DIR)
        except Exception as e:
            print(f"[multisource][warn] excel rebuild: {e}")
    print("\n" + json.dumps({"targets": len(targets), "resolved": len(new_primaries),
                             "resolved_models": sorted(new_primaries), "still_review": report["review_required"],
                             "catalog_ready": report["catalog_ready"], "with_optional_gaps": report["catalog_ready_with_optional_gaps"],
                             "invariants_all_passed": report["invariants_all_passed"], "dry_run": args.dry_run,
                             "preserved": sorted(validated_models)}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
