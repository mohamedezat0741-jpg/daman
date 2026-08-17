"""V6.5 official asset resolver — download + validate candidates and choose ONE deterministic primary. Reuses the V6.4
downloader (MIME/bytes/dims/sha) + deduplicator (cross-model SHA -> review)."""
from __future__ import annotations

from v64.downloader import fetch_and_validate
from v64.deduplicator import is_cross_model_duplicate, claim, CROSS_MODEL_DUPLICATE

_RANK = {"FRONT_BACK_COMPOSITION": 0, "FRONT": 1, "BACK": 2, "HERO_RENDER": 3, "GALLERY_RENDER": 4, "OFFICIAL_PRODUCT_RENDER": 5}
NO_ELIGIBLE = "NO_ELIGIBLE_OFFICIAL_IMAGE"


def resolve_primary(brand: str, model: str, candidates: list, downloader, seen_shas: dict, max_assets: int = 10) -> dict:
    attempts, failures, accepted = [], [], []
    for c in candidates[:max_assets]:
        att = {"brand": brand, "commercial_model": model, "asset_url": c["asset_url"], "accepted": False}
        v = fetch_and_validate(c["asset_url"], downloader)
        if not v["ok"]:
            att["reason"] = v["code"]; attempts.append(att); failures.append({**att, "code": v["code"]}); continue
        dup = is_cross_model_duplicate(v["sha256"], brand, model, seen_shas)
        if dup:
            att["reason"] = dup; attempts.append(att); failures.append({**att, "code": CROSS_MODEL_DUPLICATE, "detail": dup}); continue
        claim(v["sha256"], brand, model, seen_shas)
        att["accepted"] = True; att["image_sha256"] = v["sha256"]; att["dimensions"] = f"{v['width']}x{v['height']}"
        attempts.append(att)
        accepted.append({"brand": brand, "commercial_model": model, "candidate_class": c["candidate_class"], "asset_url": c["asset_url"],
                         "image_sha256": v["sha256"], "width": v["width"], "height": v["height"], "format": v["format"],
                         "_data": v["data"], "validation": "MODEL_IMAGE_VALIDATED", "match_strength": "EXACT_OFFICIAL_MODEL_RENDER"})
    primary = None
    if accepted:
        primary = sorted(accepted, key=lambda c: (_RANK.get(c["candidate_class"], 9), -(c["width"] * c["height"]), c["asset_url"]))[0]
    elif candidates:
        failures.append({"brand": brand, "commercial_model": model, "code": NO_ELIGIBLE})
    gallery = [a for a in accepted if a is not primary]
    return {"primary": primary, "gallery": gallery, "attempts": attempts, "failures": failures}
