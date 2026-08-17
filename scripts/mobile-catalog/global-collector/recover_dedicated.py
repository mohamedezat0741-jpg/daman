"""GMC Global Collector V4.3 — Workstream B: dedicated-PDP gallery recovery (LIVE, official Samsung only).

For every device flagged OFFICIAL_PRIMARY_PACKSHOT_MISSING we open its EXACT PDP in the shared browser context, let the
gallery hydrate (scroll only — no cart/login/CAPTCHA interaction), and harvest:
  - JSON-LD Product (name / sku / mpn / image)  -> identity binding
  - embedded modelCode / SKU in the page config  -> identity binding
  - P6PIM gallery asset URLs (…/p6pim/<region>/<SKU>/gallery/…) captured from network responses + DOM <img>

A P6PIM asset whose URL carries a full SKU resolves the dedicated device's identity AND binds the packshot at EXACT_SKU.
Feature / lifestyle graphics are rejected. Nothing is fabricated: a target with no SKU-bound official packshot stays a
documented gap with its attempted methods + rejected-asset counts recorded.
"""
from __future__ import annotations

import json
import re

from collector_core import ImageStatus
from image_validator import classify_image, ImageCandidate

_SKU_IN_P6PIM = re.compile(r"/p6pim/[a-z-]+/(sm-[a-z0-9]{6,})/gallery/", re.IGNORECASE)
# Samsung SMARTPHONE modelCode prefixes only (S/A/M/F/E/N/G). Excludes R=watch/ring, T/X=tablet, so a nav/promo
# accessory SKU on the PDP is NOT mistaken for the phone's identity (fail closed -> stays unresolved instead).
_SKU_TOKEN = re.compile(r"\b(SM-[SAMFENG][0-9]{3}[A-Z0-9]{0,8})\b", re.IGNORECASE)
_LDJSON = re.compile(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', re.IGNORECASE | re.DOTALL)


def _jsonld_products(html: str):
    out = []
    for m in _LDJSON.findall(html or ""):
        try:
            obj = json.loads(m.strip())
        except Exception:
            continue
        for node in (obj if isinstance(obj, list) else [obj]):
            if isinstance(node, dict) and str(node.get("@type", "")).lower() in ("product", "productmodel"):
                out.append(node)
    return out


def resolve_identity_from_pdp(html: str, image_urls: list[str]) -> dict:
    """Return {sku, model_code, source} using JSON-LD / embedded SKU / P6PIM asset SKU (in that confidence order)."""
    # 1) JSON-LD Product sku/mpn
    for p in _jsonld_products(html):
        for k in ("sku", "mpn", "productID"):
            v = str(p.get(k, "") or "")
            mt = _SKU_TOKEN.search(v)
            if mt:
                sku = mt.group(1).upper()
                return {"sku": sku, "model_code": sku[:7], "source": f"jsonld:{k}"}
    # 2) SKU embedded in P6PIM gallery asset URL
    for u in image_urls:
        m = _SKU_IN_P6PIM.search(u)
        if m:
            sku = m.group(1).upper()
            return {"sku": sku, "model_code": sku[:7], "source": "p6pim_asset_sku"}
    # 3) bare SKU token anywhere in the page config
    mt = _SKU_TOKEN.search(html or "")
    if mt:
        sku = mt.group(1).upper()
        return {"sku": sku, "model_code": sku[:7], "source": "page_config_token"}
    return {"sku": "", "model_code": "", "source": "unresolved"}


def recover_one(bs, adapter, target: dict, seen_sha: dict, seen_phash: dict) -> dict:
    """target: {commercial_model, series, region, primary_pdp_url}. Returns a recovery record (accepted OR documented gap)."""
    model = target["commercial_model"]
    pdp = target["primary_pdp_url"]
    attempted = ["open_exact_pdp", "hydrate_wait", "scroll_gallery", "capture_image_network_responses", "extract_jsonld", "extract_p6pim_sku"]
    rejected = {"lifestyle": 0, "model_mismatch": 0, "weak_no_provenance": 0, "below_min_dim": 0, "duplicate": 0, "download_failed": 0}

    br = bs.browse(pdp)
    if not br.ok:
        return {"commercial_model": model, "series": target.get("series"), "region": target.get("region"),
                "primary_pdp_url": pdp, "recovered": False, "reason": "PDP_UNREACHABLE_OR_BLOCKED" if not br.blocked else "PDP_BLOCKED",
                "attempted_recovery_methods": attempted, "rejected_asset_counts": rejected, "resolved_sku": "", "identity_source": ""}

    ident = resolve_identity_from_pdp(br.html, br.image_urls)
    sku, model_code = ident["sku"], ident["model_code"]

    # candidate official gallery packshots (P6PIM / is/image/samsung gallery), SKU-bound preferred
    cand_urls = [u for u in br.image_urls if adapter.image_candidate_ok(u)]
    if sku:
        sku_bound = [u for u in cand_urls if sku.lower() in u.lower()]
        cand_urls = sku_bound or cand_urls

    accepted = None
    for u in dict.fromkeys(cand_urls):
        data, ctype = bs.browser_request(u)
        if not data or not (ctype or "").startswith("image/"):
            rejected["download_failed"] += 1
            continue
        cand = ImageCandidate(source_url=u, alt_text="", collection_method="pdp_gallery_recovery", data=data)
        ev = classify_image(cand, model, resolved_sku=sku, resolved_model_code=model_code,
                            seen_sha=seen_sha, seen_phash=seen_phash, this_device_id=model,
                            pdp_asset=True, identity_confirmed=bool(sku), discovery_method="pdp_gallery_recovery",
                            manifest_ref=pdp, pdp_url=pdp)
        st = ev.image_status
        if st in (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY):
            accepted = ev
            break
        if st == ImageStatus.REJECTED_LIFESTYLE_IMAGE:
            rejected["lifestyle"] += 1
        elif st == ImageStatus.REJECTED_MODEL_MISMATCH:
            rejected["model_mismatch"] += 1
        elif st == ImageStatus.WEAK_MATCH_REVIEW_REQUIRED:
            rejected["weak_no_provenance"] += 1
        elif st == ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED:
            rejected["duplicate"] += 1
        else:
            rejected["below_min_dim"] += 1

    if accepted:
        return {"commercial_model": model, "series": target.get("series"), "region": target.get("region"),
                "primary_pdp_url": pdp, "recovered": True, "resolved_sku": sku, "identity_source": ident["source"],
                "match_strength": accepted.match_strength, "image_sha256": accepted.image_sha256,
                "dimensions": f"{accepted.width}x{accepted.height}", "asset_url": accepted.source_url,
                "attempted_recovery_methods": attempted, "rejected_asset_counts": rejected}
    return {"commercial_model": model, "series": target.get("series"), "region": target.get("region"),
            "primary_pdp_url": pdp, "recovered": False,
            "reason": "NO_SKU_BOUND_OFFICIAL_PACKSHOT_FOUND" if sku else "IDENTITY_UNRESOLVED_AND_NO_PACKSHOT",
            "resolved_sku": sku, "identity_source": ident["source"], "candidate_count": len(cand_urls),
            "attempted_recovery_methods": attempted, "rejected_asset_counts": rejected}
