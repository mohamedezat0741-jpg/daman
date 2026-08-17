"""V6.5 discovery engine — per-brand Xiaomi-family SSR discovery + media resolution.

POCO: resolve official images for existing REVIEW records via their preserved URL + official page state.
Xiaomi / Redmi: discover models from official SSR listings, then resolve one official image per discovered model.
Pure given (fetch, downloader). fetch(url)->(ok, html, image_urls); downloader(url)->(bytes, ctype).
"""
from __future__ import annotations

from .page_state_detector import detect_states, safe_state_summary
from .ssr_model_discovery import discover_models
from .xiaomi_media_extractor import extract_media
from .official_asset_resolver import resolve_primary
from v64.source_strategy import build_sources

_LISTINGS = {
    "Xiaomi": ("https://www.mi.com/global/phone/", "https://www.mi.com/global/", "https://www.mi.com/global/product/list/"),
    "Redmi": ("https://www.mi.com/global/product/list/redmi/", "https://www.mi.com/global/phone/", "https://www.mi.com/global/"),
}


def _fetch_all(urls, fetch):
    states, htmls = [], []
    for u in urls:
        try:
            ok, html, image_urls = fetch(u)
        except Exception:
            continue
        if not ok:
            continue
        st = detect_states(html or "")
        for s in st:
            s["source_url"] = u
        states += st
        htmls.append({"url": u, "html": html or "", "image_urls": image_urls or []})
    return states, htmls


def resolve_poco(existing_poco: list, fetch, downloader, seen_shas: dict, max_assets: int, region: str) -> dict:
    resolved, attempts, failures, candidates, page_states = {}, [], [], [], []
    for r in existing_poco:
        model = r["commercial_model"]
        urls = [u for _t, u in build_sources("POCO", model, region, r.get("official_source_url", ""))]
        states, htmls = _fetch_all(urls, fetch)
        page_states.append({"brand": "POCO", "commercial_model": model, **safe_state_summary(states)})
        cands = extract_media("POCO", model, states, " ".join(h["html"] for h in htmls), [u for h in htmls for u in h["image_urls"]])
        candidates += [{"brand": "POCO", "commercial_model": model, **c} for c in cands]
        res = resolve_primary("POCO", model, cands, downloader, seen_shas, max_assets)
        attempts += res["attempts"]; failures += res["failures"]
        if res["primary"]:
            resolved[("POCO", model)] = res
    return {"resolved": resolved, "new_records": [], "attempts": attempts, "failures": failures, "candidates": candidates, "page_states": page_states}


def discover_brand(brand: str, fetch, downloader, seen_shas: dict, max_models: int, max_assets: int, region: str) -> dict:
    resolved, new_records, attempts, failures, candidates, page_states = {}, [], [], [], [], []
    states, htmls = _fetch_all(_LISTINGS.get(brand, ()), fetch)
    page_states.append({"brand": brand, "scope": "listing", **safe_state_summary(states)})
    models = discover_models(states, restrict_brand=brand)
    if max_models:
        models = models[:max_models]
    for m in models:
        model = m["commercial_model"]
        rec = {"brand": brand, "commercial_model": model, "region": region,
               "official_source_url": m.get("official_source_url", ""), "colors": m.get("colors", []),
               "storage": m.get("storage", []), "optional_part_numbers": [],
               "provenance": [{"commercial_model": model, "official_source_url": m.get("official_source_url", ""), "source_type": "SSR_" + (m.get("state_type") or "STATE")}],
               "brand_metadata": {"discovered_via": m.get("state_type"), "evidence": m.get("evidence")}}
        # try to resolve media from the model's own page + listing state
        purls = [u for _t, u in build_sources(brand, model, region, m.get("official_source_url", ""))]
        pstates, phtmls = _fetch_all(purls, fetch)
        cands = extract_media(brand, model, states + pstates, " ".join(h["html"] for h in phtmls), [u for h in phtmls for u in h["image_urls"]])
        candidates += [{"brand": brand, "commercial_model": model, **c} for c in cands]
        res = resolve_primary(brand, model, cands, downloader, seen_shas, max_assets)
        attempts += res["attempts"]; failures += res["failures"]
        if res["primary"]:
            resolved[(brand, model)] = res
        new_records.append(rec)
    return {"resolved": resolved, "new_records": new_records, "attempts": attempts, "failures": failures, "candidates": candidates, "page_states": page_states}
