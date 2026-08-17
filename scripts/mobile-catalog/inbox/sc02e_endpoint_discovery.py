"""SCALE-02E endpoint-breadth closure — pure, testable helpers for attribution, probe classification and dedup.

Discovery-only: given a real attributable store domain, probe concrete public product-feed endpoints (Shopify
products.json / WooCommerce Store API), classify the real HTTP result, and deduplicate against already-discovered
organizations by registrable domain and post-redirect identity. No fabrication: an endpoint is only ever counted
from an HTTP response actually observed for a concrete requested URL. No Dev DB writes, no external messages.
"""
from __future__ import annotations

from urllib.parse import urlsplit

# second-level public suffixes where the registrable domain needs 3 labels (e.g. crazyparts.com.au)
_SLD = {"co", "com", "org", "net", "gov", "edu", "ac"}

# endpoint families probed per candidate (concrete, public, anonymous, read-only)
ENDPOINT_FAMILIES = [
    ("shopify_products_json", "/products.json?limit=5"),
    ("woo_store_api_v1", "/wp-json/wc/store/v1/products?per_page=5"),
    ("woo_store_api", "/wp-json/wc/store/products?per_page=5"),
]


def norm_host(url_or_host: str) -> str:
    """Lowercase host without scheme, leading www., or port."""
    s = url_or_host.strip()
    host = urlsplit(s if "//" in s else "//" + s).netloc or s
    host = host.lower().split("@")[-1].split(":")[0]
    return host[4:] if host.startswith("www.") else host


def registrable_domain(url_or_host: str) -> str:
    """Best-effort registrable domain (handles common 3-label suffixes like .com.au / .co.uk)."""
    host = norm_host(url_or_host)
    parts = host.split(".")
    if len(parts) <= 2:
        return host
    if parts[-2] in _SLD and len(parts[-1]) == 2:
        return ".".join(parts[-3:])
    return ".".join(parts[-2:])


def classify_probe(http_status, content_type: str, products_found: int) -> dict:
    """Classify one concrete endpoint request. `usable` requires real product JSON; a real store surface that is
    access-restricted/errored is DISCOVERED-but-unusable; a 404 / non-JSON / empty body is NOT a feed endpoint."""
    ct = (content_type or "").lower()
    if http_status == 200 and "json" in ct and products_found > 0:
        return {"usable": True, "is_endpoint": True, "reason": "OK_PRODUCTS"}
    if http_status in (401, 403, 429, 500, 502, 503):
        return {"usable": False, "is_endpoint": True, "reason": f"RESTRICTED_OR_ERROR_HTTP_{http_status}"}
    if http_status == 0:
        return {"usable": False, "is_endpoint": True, "reason": "TIMEOUT_OR_NETWORK"}
    if http_status == 200 and ("json" not in ct or products_found == 0):
        return {"usable": False, "is_endpoint": False, "reason": "NO_PRODUCT_FEED_SURFACE"}
    return {"usable": False, "is_endpoint": False, "reason": f"NOT_AN_ENDPOINT_HTTP_{http_status}"}


def dedup_key(candidate_url: str, final_url: str = "") -> str:
    """The identity used to collapse multiple endpoint URLs of the same underlying store: post-redirect registrable
    domain when a redirect occurred, else the candidate's registrable domain."""
    return registrable_domain(final_url) if final_url else registrable_domain(candidate_url)


def is_duplicate(candidate_url: str, final_url: str, existing_domains, seen) -> str:
    """Return the domain this candidate duplicates (existing or already-seen), or '' if it is new/distinct."""
    key = dedup_key(candidate_url, final_url)
    existing = {registrable_domain(d) for d in existing_domains}
    if key in existing:
        return key
    if key in seen:
        return key
    return ""


def count_discovered(results, existing_domains, count_unusable=False):
    """Count NEW distinct attributable endpoint-bearing organizations from probe results.

    A result must be a real endpoint (is_endpoint) to count. By default only USABLE endpoints (real product JSON)
    count toward the gate; set count_unusable=True to also count real-but-restricted endpoints (per directive).
    Deduped by registrable domain (post-redirect), never double-counting an already-discovered organization.
    """
    seen, counted = set(), []
    existing = {registrable_domain(d) for d in existing_domains}
    for r in results:
        if not r.get("is_endpoint"):
            continue
        if not r.get("usable") and not count_unusable:
            continue
        key = dedup_key(r["endpoint_url"], r.get("final_url", ""))
        if key in existing or key in seen:
            continue
        seen.add(key)
        counted.append({**r, "dedup_key": key})
    return counted
