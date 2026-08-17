"""GMC Global Collector V5 — Apple discovery-first current catalog (PURE parsing + canonical grouping).

apple.com/iphone/ is the discovery authority; the Compare page aids discovery ONLY (never image evidence). From the
official overview/compare pages we extract each iPhone product page (name, canonical URL, store URL) and group the
colour/storage/part-number rows of ONE exact model into a canonical device. Grouping NEVER merges base/Plus/Pro/Pro
Max/Air/e/mini or different generations — only colours, storages, and part numbers proven to be the same model.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field, asdict

from collector_core import CurrentCatalogStatus, sha256_hex
from identity import variant_signature

# variant markers, longest-match first so "Pro Max" wins over "Pro"
_VARIANTS = [("pro max", "Pro Max"), ("pro_max", "Pro Max"), ("promax", "Pro Max"),
             ("plus", "Plus"), ("pro", "Pro"), ("air", "Air"), ("mini", "mini")]
_FINISHES = {"black", "white", "blue", "green", "pink", "yellow", "purple", "red", "midnight", "starlight",
             "titanium", "natural", "desert", "ultramarine", "teal", "silver", "gold", "graphite", "sierra",
             "alpine", "deep purple", "space black", "space gray", "space grey", "orange", "sage", "lavender",
             "cosmic orange", "deep blue", "cloud white", "light gold", "sky blue", "mist blue"}
_STORAGE = re.compile(r"\b(\d+)\s?(gb|tb)\b", re.IGNORECASE)
# Apple part number shape e.g. MYWD3, MU7A3, MTUW3 (5-char alnum) optionally with region suffix like LL/A, ZP/A
_PART_NUMBER = re.compile(r"\b(M[A-Z0-9]{4})\b")


def apple_variant(name: str) -> str:
    n = (name or "").lower()
    if re.search(r"\bpro\s*max\b", n):
        return "Pro Max"
    for token, label in _VARIANTS:
        if token in ("pro max", "pro_max", "promax"):
            continue
        if re.search(rf"\b{re.escape(token)}\b", n):
            return label
    if re.search(r"\b\d+\s*e\b", n) or re.search(r"\d+e\b", n):
        return "e"
    return "base"


def apple_generation(name: str) -> str:
    m = re.search(r"\biphone\s*(\d{1,2})", (name or "").lower())
    return m.group(1) if m else ""


def apple_canonical_key(name: str, region: str, canonical_url: str = "") -> tuple:
    """APPLE_V1 canonical identity key. Includes normalized name + generation + variant markers + exact model identity
    (canonical product slug) + region. base/Plus/Pro/Pro Max/Air/e/mini never collapse; generations never collapse."""
    sig = variant_signature(name)
    variant = apple_variant(name)
    gen = apple_generation(name)
    slug = re.sub(r"^https?://[^/]+", "", (canonical_url or "")).strip("/").split("/")[-1].lower()
    ident = ("url:" + slug) if slug else ("nm:" + re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-"))
    return ("APPLE_V1", region or "", "gen:" + gen, "var:" + variant,
            tuple(sorted(sig.numbers)), tuple(sorted(sig.markers))) + (ident,)


@dataclass
class AppleModel:
    commercial_name: str
    generation: str
    variant: str
    canonical_url: str
    store_url: str
    model_family: str
    part_number: str
    finishes: list = field(default_factory=list)
    storages: list = field(default_factory=list)
    region: str = ""
    discovery_evidence_url: str = ""
    discovery_evidence_hash: str = ""
    discovery_method: str = ""
    status: str = CurrentCatalogStatus.CURRENT_APPLE_MODEL_CONFIRMED.value

    def to_json(self):
        return asdict(self)


_PRODUCT_HREF = re.compile(r'href="(/([a-z]{2}(?:-[a-z]{2})?/)?(iphone-[a-z0-9-]+?))/?"', re.IGNORECASE)
# only real product slugs (iphone-16, iphone-16-pro, iphone-16-pro-max, iphone-air, iphone-16e). Exclude sections.
_VALID_SLUG = re.compile(r"^iphone-(?:\d{1,2}(?:e)?(?:-(?:plus|pro|pro-max|mini))?|air)$", re.IGNORECASE)
_EXCLUDE_SLUG = ("compare", "accessories", "cases", "battery", "chargers", "airpods", "specs", "why-", "trade")


def _name_from_slug(slug: str) -> str:
    body = slug[len("iphone-"):]
    if body == "air":
        return "iPhone Air"
    m = re.match(r"^(\d{1,2})(e)?(?:-(plus|pro-max|pro|mini))?$", body)
    if not m:
        return "iPhone " + body.replace("-", " ").title()
    num, e, var = m.group(1), m.group(2), m.group(3)
    label = f"iPhone {num}"
    if e:
        label += "e"
    if var:
        label += " " + {"plus": "Plus", "pro-max": "Pro Max", "pro": "Pro", "mini": "mini"}[var]
    return label


def parse_apple_lineup(html: str, region: str = "", source_url: str = "", discovery_method: str = "apple_overview") -> list[AppleModel]:
    """Extract iPhone product pages from an official overview/compare page. Compare is discovery-only (the caller marks
    method='apple_compare'); it never yields image evidence. Returns one AppleModel per distinct product slug."""
    out: list[AppleModel] = []
    seen: set[str] = set()
    for full_path, _reg, slug in _PRODUCT_HREF.findall(html or ""):
        slug_l = slug.lower()
        if any(x in slug_l for x in _EXCLUDE_SLUG):
            continue
        if not _VALID_SLUG.match(slug_l):
            continue
        if slug_l in seen:
            continue
        seen.add(slug_l)
        name = _name_from_slug(slug_l)
        canonical_url = "https://www.apple.com" + full_path + "/"
        out.append(AppleModel(
            commercial_name=name, generation=apple_generation(name), variant=apple_variant(name),
            canonical_url=canonical_url, store_url=f"https://www.apple.com/shop/buy-iphone/{slug_l}",
            model_family="iphone", part_number="", region=region,
            discovery_evidence_url=source_url, discovery_evidence_hash=sha256_hex(f"{source_url}|{slug_l}"),
            discovery_method=discovery_method,
        ))
    return out


def group_apple_canonical(models: list[AppleModel], region: str = "") -> list[dict]:
    """Group discovered rows into canonical devices by APPLE_V1 key. Colours/storages/part-numbers of the SAME model
    merge; distinct variants/generations never merge. Returns canonical dicts with variant rows preserved."""
    groups: dict[tuple, list[AppleModel]] = {}
    order: list[tuple] = []
    for m in models:
        k = apple_canonical_key(m.commercial_name, m.region or region, m.canonical_url)
        if k not in groups:
            groups[k] = []
            order.append(k)
        groups[k].append(m)
    out = []
    for k in order:
        members = groups[k]
        primary = members[0]
        out.append({
            "canonical_name": primary.commercial_name, "generation": primary.generation, "variant": primary.variant,
            "model_family": primary.model_family, "region": primary.region or region,
            "canonical_url": primary.canonical_url, "store_url": primary.store_url,
            "part_number": primary.part_number, "finishes": primary.finishes, "storages": primary.storages,
            "canonical_key": list(k), "status": primary.status,
            "variants": [m.to_json() for m in members],
            "discovery_evidence_url": primary.discovery_evidence_url,
            "discovery_evidence_hash": primary.discovery_evidence_hash,
            "discovery_method": primary.discovery_method,
        })
    return out


def extract_part_numbers(text: str) -> list[str]:
    return sorted(set(_PART_NUMBER.findall(text or "")))


def extract_finishes(text: str) -> list[str]:
    t = (text or "").lower()
    return sorted({f for f in _FINISHES if f in t})


def extract_storages(text: str) -> list[str]:
    return sorted({f"{n}{u.upper()}" for n, u in _STORAGE.findall(text or "")}, key=lambda s: (len(s), s))
