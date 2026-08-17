"""GMC Global Collector V4 — discovery-first current catalog (PURE parsing + canonical grouping).

The OFFICIAL site is the discovery authority. From a Samsung series-listing page we extract every product PDP (name,
url, SKU, modelCode, colour, storage) and group the colour/storage SKUs into ONE canonical device while preserving the
SKU variants separately. Grouping is evidence-based (modelCode stem + normalized model name); it NEVER merges 4G/5G,
FE/non-FE, Plus/Ultra/base, or Fold generations.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field, asdict

from collector_core import CurrentCatalogStatus, sha256_hex
from identity import variant_signature

_COLORS = {
    "black", "white", "gray", "grey", "silver", "blue", "green", "navy", "lime", "lavender", "graphite", "violet",
    "titanium", "awesome", "light", "dark", "mist", "cream", "gold", "pink", "peach", "yellow", "olive", "iceblue",
    "mint", "sage", "coral", "amber", "sandstone", "lilac", "lemon", "denim", "marble", "midnight", "starlight",
    "purple", "red", "orange", "teal", "bronze", "phantom", "cobalt", "onyx", "opal", "ice", "blue-black",
    "jetblack", "icy", "icyblue", "jet", "coralred", "mintgreen", "cobaltviolet", "amberyellow", "pinkgold",
}
_MARKERS = {"pro", "max", "plus", "ultra", "edge", "fe", "mini", "air"}
_NETWORK = {"5g", "4g"}
_STORAGE = re.compile(r"^\d+(gb|tb)$")


@dataclass
class SkuEntry:
    commercial_name: str
    series: str
    pdp_url: str
    sku: str
    model_code: str
    color: str
    storage: str
    region: str
    listing_evidence_url: str
    listing_evidence_hash: str


@dataclass
class CanonicalDevice:
    canonical_name: str
    model_code_stem: str
    series: str
    region: str
    primary_sku: str
    primary_pdp_url: str
    variants: list = field(default_factory=list)   # list[SkuEntry as dict]
    status: str = CurrentCatalogStatus.CURRENT_OFFICIAL_MODEL.value

    def to_json(self):
        return asdict(self)


def _name_from_slug(slug_tokens: list[str]) -> str:
    """Reconstruct the commercial model name from slug tokens, dropping colour/storage; keep galaxy+number+network+markers."""
    keep = []
    for t in slug_tokens:
        if t in _COLORS or _STORAGE.match(t):
            continue
        keep.append(t)
    # title-case, upper-case the network suffix
    out = []
    for t in keep:
        if t in _NETWORK or t in ("fe",):
            out.append(t.upper())
        elif t == "galaxy":
            out.append("Galaxy")
        elif re.match(r"^[a-z]\d", t):        # model token like a26, s24, m35
            out.append(t.upper())
        else:
            out.append(t.capitalize())
    return " ".join(out)


def model_code_stem(sku: str) -> str:
    m = re.match(r"(SM-[A-Z]\d+[A-Z]?)", (sku or "").upper())
    return m.group(1) if m else ""


def canonical_key_v2(name: str, series: str, region: str, model_code_stem: str = "", pdp_url: str = "") -> tuple:
    """V2 canonical identity key. Never collapses on an empty modelCode stem — a dedicated PDP without a stem is keyed
    deterministically by (series, region, normalized commercial identity, PDP path). Includes series + region so no two
    genuinely different devices collide, while colour/storage SKUs of ONE device still share the key."""
    sig = variant_signature(name)
    if model_code_stem:
        ident = ("mc:" + model_code_stem.upper(),)
    else:
        pdp_tail = re.sub(r"^https?://[^/]+", "", (pdp_url or "")).rstrip("/").split("/")[-1]
        ident = ("pdp:" + pdp_tail.lower(),)
    return (series or "", region or "", tuple(sorted(sig.numbers)), tuple(sorted(sig.markers)), sig.network or "") + ident


def parse_samsung_listing(html: str, region: str = "eg", listing_url: str = "", series_slug: str | None = None) -> list[SkuEntry]:
    """Extract every Samsung PDP entry from a series-listing page HTML. Handles BOTH url shapes:
      (a) SKU-in-url PDPs  /<region>/smartphones/galaxy-a/galaxy-a26-5g-<colour>-<storage>-sm-a266bzijmea/
      (b) dedicated model PDPs  /<region>/smartphones/galaxy-s25-ultra  (SKU/modelCode resolved later, from the PDP).
    Deduplicates identical PDP hrefs; a dedicated PDP is skipped if the same model already came in via (a)."""
    seen_paths = set()
    out: list[SkuEntry] = []
    seen_keys = set()
    # (a) SKU-in-url
    for path, series, slug_body, sku_tail in re.findall(r'href="(/[a-z]{2,6}/smartphones/(galaxy-[a-z])/([a-z0-9-]+)-sm-([a-z0-9]+))/?(?:[#?][^"]*)?"', html, re.IGNORECASE):
        if path.lower() in seen_paths:
            continue
        seen_paths.add(path.lower())
        sku = ("SM-" + sku_tail).upper()
        tokens = slug_body.lower().split("-")
        name = _name_from_slug(tokens)
        seen_keys.add(_name_key(name))
        out.append(SkuEntry(commercial_name=name, series=series.lower(), pdp_url="https://www.samsung.com" + path + "/",
                            sku=sku, model_code=model_code_stem(sku), color=" ".join(t for t in tokens if t in _COLORS),
                            storage=" ".join(t for t in tokens if _STORAGE.match(t)), region=region,
                            listing_evidence_url=listing_url, listing_evidence_hash=sha256_hex(f"{listing_url}|{path}|{sku}")))
    # (b) dedicated model PDPs (galaxy-s##, galaxy-s##-ultra/plus/edge/fe, galaxy-z-fold##, galaxy-z-flip##)
    for path, slug in re.findall(r'href="(/[a-z]{2,6}/smartphones/(galaxy-(?:s\d+(?:-(?:ultra|plus|edge|fe))?|z-fold\d+|z-flip\d+)))/?"', html, re.IGNORECASE):
        if path.lower() in seen_paths:
            continue
        tokens = slug.lower().split("-")
        name = _name_from_slug(tokens)
        if _name_key(name) in seen_keys:
            continue
        seen_paths.add(path.lower()); seen_keys.add(_name_key(name))
        series = "galaxy-z" if slug.lower().startswith("galaxy-z") else "galaxy-s"
        out.append(SkuEntry(commercial_name=name, series=series, pdp_url="https://www.samsung.com" + path,
                            sku="", model_code="", color="", storage="", region=region,
                            listing_evidence_url=listing_url, listing_evidence_hash=sha256_hex(f"{listing_url}|{path}")))
    # reject cross-series NAV contamination: a galaxy-m/f/z listing links to galaxy-s models in its nav/promo — those
    # must not be attributed to the wrong series. Keep only entries whose own series matches the listing being parsed.
    if series_slug:
        out = [e for e in out if e.series == series_slug]
    return out


def _name_key(name: str) -> str:
    sig = variant_signature(name)
    return "|".join([",".join(sorted(sig.numbers)), ",".join(sorted(sig.markers)), sig.network or ""])


def _canonical_key(e: SkuEntry) -> tuple:
    # evidence-based: modelCode stem + full normalized commercial identity (markers + network preserved -> no merge).
    sig = variant_signature(e.commercial_name)
    return (e.model_code, tuple(sorted(sig.numbers)), tuple(sorted(sig.markers)), sig.network)


def group_canonical(entries: list[SkuEntry]) -> list[CanonicalDevice]:
    """Group colour/storage SKUs into canonical devices. Never merges different modelCode stems / numbers / markers /
    networks — so 4G≠5G, FE≠base, Plus≠Ultra≠base, and different Fold generations stay separate."""
    groups: dict[tuple, list[SkuEntry]] = {}
    order: list[tuple] = []
    for e in entries:
        k = _canonical_key(e)
        if k not in groups:
            groups[k] = []
            order.append(k)
        groups[k].append(e)
    out: list[CanonicalDevice] = []
    for k in order:
        members = groups[k]
        primary = sorted(members, key=lambda x: (x.storage, x.sku))[0]   # deterministic primary SKU
        has_number = bool(variant_signature(primary.commercial_name).numbers)
        # a device with a resolved modelCode OR a dedicated model PDP (numbered name) is a current official model;
        # only a name with no model number at all is ambiguous.
        status = CurrentCatalogStatus.CURRENT_OFFICIAL_MODEL.value if (primary.model_code or has_number) else CurrentCatalogStatus.CURRENT_IDENTITY_AMBIGUOUS.value
        out.append(CanonicalDevice(
            canonical_name=primary.commercial_name, model_code_stem=primary.model_code or k[0] or "", series=primary.series,
            region=primary.region, primary_sku=primary.sku, primary_pdp_url=primary.pdp_url,
            variants=[asdict(m) for m in members], status=status,
        ))
    return out
