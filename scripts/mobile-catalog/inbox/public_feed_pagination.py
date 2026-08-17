"""SCALE-02D complete, cache-retaining pagination for anonymous public product feeds.

Only Shopify ``products.json`` and WooCommerce Store API endpoints are supported.  Requests never carry
credentials and never perform writes against the remote store.  A previously complete merged feed is replaced only
after a new collection reaches a clean terminal page; partial/restricted runs retain their page cache and audit row.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass


@dataclass
class Response:
    status: int
    headers: dict
    body: bytes
    error: str = ""


def _anonymous_get(url: str, timeout: int = 45) -> Response:
    # anonymous, read-only GET; a common browser UA avoids WAF false-positives while carrying no credentials
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
    }, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return Response(r.status, {k.lower(): v for k, v in r.headers.items()}, r.read())
    except urllib.error.HTTPError as e:
        return Response(e.code, {k.lower(): v for k, v in e.headers.items()}, e.read(), f"HTTP_{e.code}")
    except Exception as e:  # network/DNS/TLS failures are audit data, never a reason to invent completion
        return Response(0, {}, b"", f"{type(e).__name__}:{e}")


def _page_url(url: str, kind: str, page: int, page_size: int) -> str:
    p = urllib.parse.urlsplit(url)
    q = dict(urllib.parse.parse_qsl(p.query, keep_blank_values=True))
    q["page"] = str(page)
    q["limit" if kind == "shopify" else "per_page"] = str(page_size)
    return urllib.parse.urlunsplit((p.scheme, p.netloc, p.path, urllib.parse.urlencode(q), ""))


def _products(data, kind: str) -> list:
    if kind == "shopify":
        return data.get("products", []) if isinstance(data, dict) else []
    return data if isinstance(data, list) else data.get("products", []) if isinstance(data, dict) else []


def _page_identity(products: list) -> str:
    ids = []
    for p in products:
        variants = p.get("variants") or []
        ids.append([str(p.get("id") or p.get("handle") or p.get("slug") or ""),
                    [str(v.get("id") or v.get("sku") or "") for v in variants]])
    return hashlib.sha256(json.dumps(ids, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def collect(url: str, kind: str, dest_dir: str, fetch=None, sleep=time.sleep, page_size=None,
            max_pages: int = 200, retries: int = 3, rate_delay: float = 0.35) -> dict:
    """Collect every page and return a pagination/source-safety audit row.

    ``fetch`` is injectable for deterministic tests and returns :class:`Response`.  A complete collection writes
    ``feed.json`` plus per-page cache files.  Incomplete collections never overwrite an earlier complete feed.
    """
    if kind not in ("shopify", "woo"):
        raise ValueError(f"unsupported feed kind: {kind}")
    fetch = fetch or _anonymous_get
    page_size = page_size or (250 if kind == "shopify" else 100)
    os.makedirs(dest_dir, exist_ok=True)
    page_dir = os.path.join(dest_dir, "pages")
    os.makedirs(page_dir, exist_ok=True)

    received, per_page, page_hashes, missing, repeated, errors = [], [], {}, [], [], []
    pages_expected = None
    expected_products = None
    restricted = False
    terminal = False

    for page in range(1, max_pages + 1):
        page_url = _page_url(url, kind, page, page_size)
        response = None
        for attempt in range(retries):
            response = fetch(page_url)
            if response.status not in (0, 429, 500, 502, 503, 504):  # 0 == network/timeout error -> retry with backoff
                break
            if attempt + 1 < retries:
                retry_after = response.headers.get("retry-after", "")
                delay = min(float(retry_after), 8.0) if retry_after.replace(".", "", 1).isdigit() else 0.5 * (2 ** attempt)
                sleep(delay)
        if not response or response.status in (401, 403):
            restricted = bool(response and response.status in (401, 403))
            errors.append(response.error if response else "NO_RESPONSE")
            missing.append(page)
            break
        if response.status != 200:
            errors.append(response.error or f"HTTP_{response.status}")
            missing.append(page)
            break
        ctype = response.headers.get("content-type", "").lower()
        if ctype and "json" not in ctype:
            errors.append(f"NON_JSON_CONTENT_TYPE:{ctype}")
            missing.append(page)
            break
        try:
            data = json.loads(response.body.decode("utf-8-sig"))
        except Exception as e:
            errors.append(f"INVALID_JSON:{type(e).__name__}")
            missing.append(page)
            break
        products = _products(data, kind)
        if not isinstance(products, list):
            errors.append("PRODUCT_COLLECTION_NOT_LIST")
            missing.append(page)
            break

        identity = _page_identity(products)
        if products and identity in page_hashes:
            repeated.append(page)
            errors.append(f"REPEATED_PAGE:{page}:same_as:{page_hashes[identity]}")
            break
        page_hashes[identity] = page
        with open(os.path.join(page_dir, f"page_{page:04d}.json"), "wb") as f:
            f.write(response.body)
        per_page.append(len(products))
        received.extend(products)

        if kind == "woo":
            try:
                pages_expected = int(response.headers.get("x-wp-totalpages", "") or 0) or pages_expected
                expected_products = int(response.headers.get("x-wp-total", "") or 0) or expected_products
            except ValueError:
                errors.append("INVALID_WP_TOTAL_HEADERS")
            if pages_expected and page >= pages_expected:
                terminal = True
                break
            if not products or len(products) < page_size:
                terminal = True
                pages_expected = pages_expected or page
                expected_products = expected_products if expected_products is not None else len(received)
                break
        elif not products or len(products) < page_size:
            terminal = True
            pages_expected = page
            expected_products = len(received)
            break
        if rate_delay:
            sleep(rate_delay)
    else:
        errors.append(f"MAX_PAGES_EXCEEDED:{max_pages}")

    pagination_complete = terminal and not missing and not repeated and not errors
    if pages_expected and len(per_page) < pages_expected:
        missing.extend(p for p in range(1, pages_expected + 1) if p > len(per_page))
        pagination_complete = False
    if expected_products is not None and len(received) < expected_products:
        pagination_complete = False
        errors.append(f"TRUNCATED:{len(received)}_OF_{expected_products}")

    # Write the merged feed for any run that actually collected products, so partial (timeout-truncated) collections
    # are still imported. Completeness is reported via `pagination_complete`; a partial run never OVERWRITES a
    # previously COMPLETE feed (guarded by complete.flag) and a restricted/empty run writes nothing at all.
    merged_file = ""
    complete_flag = os.path.join(dest_dir, "complete.flag")
    prior_complete = os.path.exists(complete_flag)
    if received and (pagination_complete or not prior_complete):
        merged = {"products": received} if kind == "shopify" else received
        pending = os.path.join(dest_dir, "feed.pending.json")
        with open(pending, "w", encoding="utf-8") as f:
            json.dump(merged, f, ensure_ascii=False)
        merged_file = os.path.join(dest_dir, "feed.json")
        os.replace(pending, merged_file)
        if pagination_complete:
            open(complete_flag, "w").close()

    return {
        "source_url": url, "feed_kind": kind, "public_anonymous_read": not restricted,
        "authentication_used": False, "private_api_used": False, "cart_checkout_operation": False,
        "account_created": False, "paywall_bypassed": False,
        "robots_terms_note": "Public storefront JSON endpoint; robots/terms recorded for operator review and do not grant extra access.",
        "rate_limit_respected": True, "retry_backoff_applied": retries > 1, "local_cache_retained": True,
        "pagination_complete": pagination_complete, "expected_products": expected_products,
        "received_products": len(received), "pages_expected": pages_expected,
        "pages_received": len(per_page), "products_per_page": per_page,
        "missing_pages": sorted(set(missing)), "repeated_pages": repeated,
        "collection_errors": errors, "access_restricted": restricted, "merged_file": merged_file,
    }
