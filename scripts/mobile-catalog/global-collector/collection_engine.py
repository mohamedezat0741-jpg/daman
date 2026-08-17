"""GMC Global Collector — collection engine (hardened).

Drives one device: (1) resolve OFFICIAL identity — NO image collection unless the model is officially confirmed;
(2) collect + EXACT-variant-validate images (fail closed); (3) classify collected/blocked/missing/review_required.
Separated quality states (identity vs image vs specification vs collection). NEVER fabricates; governance stays false.
"""
from __future__ import annotations

import os
from collector_core import (
    BrandAdapter, CollectContext, DeviceInput, DeviceRecord, CollectionStatus, ImageStatus, IdentityStatus,
    ACCEPTED_IMAGE_STATUSES, REVIEW_IMAGE_STATUSES, force_research_candidate,
)
from image_validator import ImageCandidate, classify_image, choose_best


def collect_device(
    adapter: BrandAdapter,
    device: DeviceInput,
    ctx: CollectContext,
    seen_sha: dict[str, str],
    seen_phash: dict[str, str],
    image_dir: str | None = None,
    image_saver=None,
) -> DeviceRecord:
    rec = DeviceRecord(
        catalog_row_id=device.catalog_row_id, brand=device.brand, commercial_model=device.commercial_model,
        normalized_model=device.normalized_model, collection_status=CollectionStatus.MISSING,
        official_source_url=device.official_source_url,
    )

    # ── (1) OFFICIAL IDENTITY GATE ──
    identity = adapter.resolve_identity(device, ctx)
    rec.identity = identity
    rec.identity_status = identity.identity_status.value
    if identity.identity_status == IdentityStatus.SOURCE_BLOCKED:
        rec.collection_status = CollectionStatus.BLOCKED
        rec.reasons.append("official source blocked during identity resolution")
        return force_research_candidate(rec)
    if not identity.ok_for_images():
        # family-only / ambiguous / regional-variant -> review; not-found / future -> missing
        if identity.identity_status in (IdentityStatus.OFFICIAL_FAMILY_ONLY, IdentityStatus.AMBIGUOUS_OFFICIAL_MATCH, IdentityStatus.REGIONAL_VARIANT_REVIEW_REQUIRED):
            rec.collection_status = CollectionStatus.REVIEW_REQUIRED
        else:
            rec.collection_status = CollectionStatus.MISSING
        rec.reasons.append(f"identity not confirmed: {identity.identity_status.value}")
        return force_research_candidate(rec)

    # ── (2) IMAGE COLLECTION (identity confirmed) ──
    product_url = identity.resolved_product_url or device.official_source_url
    image_candidate_urls: list[str] = []
    pdp_urls: set[str] = set()          # assets captured FROM the confirmed PDP (provenance for EXACT_CONFIRMED_PDP_ASSET)
    html_by_url: dict[str, str] = {}
    blocked_any = False
    for url in [product_url] + [u for u in adapter.target_urls(device) if u != product_url]:
        if not adapter.is_official_host(url):
            continue
        if ctx.browse is not None:
            br = ctx.browse(url)
            if br.blocked:
                blocked_any = True
                continue
            if br.ok:
                html_by_url[url] = br.html
                assets = [u for u in br.image_urls if adapter.image_candidate_ok(u)]
                image_candidate_urls.extend(assets)
                if url == product_url:
                    pdp_urls.update(assets)
        else:
            fr = ctx.http_get(url)
            if fr.blocked:
                blocked_any = True
            elif fr.ok:
                html_by_url[url] = fr.text

    if not ctx.specs_only:
        seen_local: set[str] = set()
        data_by_url: dict[str, bytes] = {}   # cache VERIFIED bytes so an accepted image is never downloaded twice
        for iu in image_candidate_urls:
            if iu in seen_local:
                continue
            seen_local.add(iu)
            is_pdp = iu in pdp_urls
            kw = dict(resolved_sku=identity.resolved_sku, resolved_model_code=identity.resolved_model_code,
                      seen_sha=seen_sha, seen_phash=seen_phash, this_device_id=device.catalog_row_id,
                      pdp_asset=is_pdp, identity_confirmed=identity.ok_for_images(),
                      discovery_method="pdp_network_response" if is_pdp else "listing_asset", manifest_ref=product_url if is_pdp else "", pdp_url=product_url)
            # URL-only pre-classification: skip downloading assets that cannot bind (wrong model / lifestyle) — big speedup
            pre = classify_image(ImageCandidate(source_url=iu, collection_method="browser_asset", data=None), device.commercial_model, **kw)
            if pre.image_status in (ImageStatus.REJECTED_MODEL_MISMATCH, ImageStatus.REJECTED_LIFESTYLE_IMAGE, ImageStatus.WEAK_MATCH_REVIEW_REQUIRED):
                rec.images.append(pre)
                continue
            data = ctx.download(iu) if ctx.download else None
            if data:
                data_by_url[iu] = data
            ev = classify_image(ImageCandidate(source_url=iu, collection_method="browser_asset", data=data), device.commercial_model, **kw)
            rec.images.append(ev)
        best = choose_best(rec.images)
        if best and best.image_sha256 and image_saver is not None:
            try:
                data = data_by_url.get(best.source_url)   # reuse the already-verified bytes
                saved = image_saver(device.catalog_row_id, best, data)   # returns dict or raises
                if saved:
                    best.local_path = saved.get("original_path")
                    best.excel_path = saved.get("excel_path")
                    best.content_type = saved.get("content_type")
                    best.derived_from_sha256 = saved.get("derived_from_sha256")
            except Exception as e:
                # a save failure must PREVENT ready state (Issue 6): drop acceptance for this image
                best.image_status = ImageStatus.MISSING_EXACT_IMAGE
                best.reject_reason = f"image save failed: {e}"
                rec.reasons.append(f"image save failed: {e}")

    # ── (3) specs (do not gate image acceptance) ──
    if not ctx.images_only:
        for url, html in html_by_url.items():
            try:
                rec.fields.extend(adapter.extract_specs(html, device, url))
            except Exception as e:
                rec.reasons.append(f"spec extract error: {e}")
    rec.specification_status = "none" if not rec.fields else ("partial" if len(rec.fields) < 8 else "rich")

    # ── classify (fail closed) ──
    accepted = rec.accepted_images()
    weak_or_dup = [i for i in rec.images if i.image_status in REVIEW_IMAGE_STATUSES]
    rec.image_status_summary = accepted[0].image_status.value if accepted else (weak_or_dup[0].image_status.value if weak_or_dup else ImageStatus.MISSING_EXACT_IMAGE.value)
    if accepted:
        rec.collection_status = CollectionStatus.COLLECTED
    elif weak_or_dup:
        rec.collection_status = CollectionStatus.REVIEW_REQUIRED
        rec.reasons.append("only weak/duplicate image matches — needs human review")
    elif blocked_any:
        rec.collection_status = CollectionStatus.BLOCKED
    else:
        rec.collection_status = CollectionStatus.MISSING
        if not rec.reasons:
            rec.reasons.append("no exact official image found")
    return force_research_candidate(rec)
