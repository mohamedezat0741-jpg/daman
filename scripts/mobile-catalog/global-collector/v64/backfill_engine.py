"""V6.4 backfill engine — per-model brand-aware resolution: build official sources, extract candidates, download +
validate, dedup, and choose ONE deterministic primary. Pure given (fetch, downloader) injections."""
from __future__ import annotations

from .source_strategy import build_sources, classify_source
from .candidate_extractor import extract
from .downloader import fetch_and_validate
from .deduplicator import is_cross_model_duplicate, claim, CROSS_MODEL_DUPLICATE

_RANK = {"FRONT_BACK_COMPOSITION": 0, "FRONT": 1, "BACK": 2, "HERO_RENDER": 3, "GALLERY_RENDER": 4, "OFFICIAL_PRODUCT_RENDER": 5}
NO_CANDIDATES = "NO_CANDIDATES_FOUND"
SOURCE_UNREACHABLE = "SOURCE_PAGE_UNREACHABLE"
NO_ELIGIBLE = "NO_ELIGIBLE_OFFICIAL_IMAGE"


def resolve_model(brand: str, model: str, region: str, official_source_url: str, fetch, downloader,
                  seen_shas: dict, max_assets: int = 10) -> dict:
    """fetch(url)->(ok,html,image_urls); downloader(url)->(bytes,ctype). Returns primary/gallery/candidates/attempts/
    failures/sources_searched."""
    sources = build_sources(brand, model, region, official_source_url)
    candidates, sources_searched, reached = [], [], False
    seen = set()
    for source_type, url in sources:
        try:
            ok, html, image_urls = fetch(url)
        except Exception:
            continue
        sources_searched.append(classify_source(url))
        if not ok:
            continue
        reached = True
        for c in extract(brand, model, html or "", image_urls or []):
            if c["asset_url"] in seen:
                continue
            seen.add(c["asset_url"])
            candidates.append({**c, "source_type": classify_source(url), "source_url": url})
    candidates.sort(key=lambda c: (-c["exactness"], c["asset_url"]))

    attempts, failures, accepted = [], [], []
    for c in candidates[:max_assets]:
        att = {"brand": brand, "commercial_model": model, "asset_url": c["asset_url"], "source_type": c["source_type"], "accepted": False}
        v = fetch_and_validate(c["asset_url"], downloader)
        if not v["ok"]:
            att["reason"] = v["code"]; attempts.append(att); failures.append({**att, "code": v["code"]}); continue
        dup = is_cross_model_duplicate(v["sha256"], brand, model, seen_shas)
        if dup:
            att["reason"] = dup; attempts.append(att); failures.append({**att, "code": CROSS_MODEL_DUPLICATE, "detail": dup}); continue
        claim(v["sha256"], brand, model, seen_shas)
        att["accepted"] = True; att["image_sha256"] = v["sha256"]; att["dimensions"] = f"{v['width']}x{v['height']}"
        attempts.append(att)
        accepted.append({"brand": brand, "commercial_model": model, "candidate_class": c["candidate_class"],
                         "asset_url": c["asset_url"], "source_type": c["source_type"], "source_url": c["source_url"],
                         "image_sha256": v["sha256"], "width": v["width"], "height": v["height"], "format": v["format"],
                         "_data": v["data"], "validation": "MODEL_IMAGE_VALIDATED", "match_strength": "EXACT_OFFICIAL_MODEL_RENDER"})
    primary = None
    if accepted:
        primary = sorted(accepted, key=lambda c: (_RANK.get(c["candidate_class"], 9), -(c["width"] * c["height"]), c["asset_url"]))[0]
    else:
        failures.append({"brand": brand, "commercial_model": model,
                         "code": (NO_ELIGIBLE if candidates else (NO_CANDIDATES if reached else SOURCE_UNREACHABLE)),
                         "sources_searched": sources_searched})
    gallery = [a for a in accepted if a is not primary]
    return {"primary": primary, "gallery": gallery, "candidates": candidates, "attempts": attempts,
            "failures": failures, "sources_searched": sources_searched}
