"""V6.6 model identity — brand-normalised canonical identity across ALL major brands.

Canonical identity = brand + commercial_model + material network variant + material commercial variant + region
(region only when commercial identity materially differs). Keeps separate: Pro/Pro+, Pro/Pro Max, base/Plus/Ultra,
4G/5G, T/T Pro, Note/standard, Fold/Flip, FE/base, Lite/base, Neo/base, GT/base, NFC-as-distinct-name.
NEVER splits canonical devices by colour / storage / RAM / carrier / part number.
"""
from __future__ import annotations

import hashlib
import re

# brand name canonicalisation (aliases -> registry brand name)
_BRAND_ALIASES = {
    "apple": "Apple", "iphone": "Apple",
    "samsung": "Samsung", "galaxy": "Samsung",
    "xiaomi": "Xiaomi", "mi": "Xiaomi",
    "redmi": "Redmi",
    "poco": "POCO",
    "oppo": "OPPO",
    "realme": "realme",
    "vivo": "vivo",
    "honor": "Honor",
    "huawei": "Huawei",
    "oneplus": "OnePlus", "one plus": "OnePlus",
    "motorola": "Motorola", "moto": "Motorola",
    "nokia": "Nokia",
    "google": "Google Pixel", "pixel": "Google Pixel", "google pixel": "Google Pixel",
    "nothing": "Nothing",
    "tecno": "Tecno",
    "infinix": "Infinix",
    "itel": "itel",
    "zte": "ZTE",
    "nubia": "nubia",
    "asus": "ASUS",
    "sony": "Sony", "xperia": "Sony",
    "lenovo": "Lenovo",
    "meizu": "Meizu",
}

# strong commercial-variant markers (longest first); each is a MATERIAL identity distinction
_VARIANT_MARKERS = [
    (r"\bpro\s*max\b", "Pro Max"),
    (r"\bultra\b", "Ultra"),
    (r"\bpro\s*\+|\bpro\s*plus\b", "Pro+"),
    (r"\bt\s*pro\b", "T Pro"),
    (r"\bgt\s*neo\b", "GT Neo"),
    (r"\bpro\b", "Pro"),
    (r"\bplus\b|\+(?!\w)", "Plus"),
    (r"\bmax\b", "Max"),
    (r"\bfusion\b", "Fusion"),
    (r"\bturbo\b", "Turbo"),
    (r"\bneo\b", "Neo"),
    (r"\bgt\b", "GT"),
    (r"\bfe\b", "FE"),
    (r"\blite\b", "Lite"),
    (r"\bmini\b", "Mini"),
    (r"\bfold\d*", "Fold"),
    (r"\bflip\d*", "Flip"),
    (r"\bnote\b", "Note"),
    (r"\bair\b", "Air"),
    (r"(?<=\d)t\b", "T"),
]
_NETWORK = [(r"\b5g\b", "5G"), (r"\b4g\b", "4G"), (r"\blte\b", "4G")]
_NON_PHONE = ("watch", "band", "buds", "tv", "tab", "pad", "tablet", "book", "matebook", "router", "charger",
              "case", "cover", "power bank", "earphone", "earbud", "speaker", "scooter", "vacuum", "camera",
              "watch", "keyboard", "stylus", "pencil", "adapter", "cable", "dock")


def canon_brand(raw: str) -> str:
    n = (raw or "").strip().lower()
    if n in _BRAND_ALIASES:
        return _BRAND_ALIASES[n]
    for alias, brand in _BRAND_ALIASES.items():
        if re.search(r"\b" + re.escape(alias) + r"\b", n):
            return brand
    return (raw or "").strip()


def is_phone_like(name: str) -> bool:
    low = (name or "").lower()
    return not any(t in low for t in _NON_PHONE)


def extract_generation(model: str) -> str:
    # first digit run (handles both "iPhone 16" and glued forms like "Galaxy S24" / "Galaxy A54")
    m = re.search(r"(\d{1,4})", model or "")
    return m.group(1) if m else ""


def extract_variant(model: str) -> str:
    n = (model or "").lower()
    parts = []
    for pat, label in _VARIANT_MARKERS:
        if re.search(pat, n):
            parts.append(label)
            break
    if "note" in n and "Note" not in parts:
        parts.insert(0, "Note")
    for pat, label in _NETWORK:
        if re.search(pat, n):
            parts.append(label)
            break
    if re.search(r"\bnfc\b", n):
        parts.append("NFC")
    return " ".join(dict.fromkeys(parts)) if parts else "base"


def extract_family(brand: str, model: str) -> str:
    low = (model or "").lower()
    fams = {
        "Samsung": ["galaxy z fold", "galaxy z flip", "galaxy s", "galaxy a", "galaxy m", "galaxy f", "galaxy note", "galaxy xcover"],
        "Apple": ["iphone se", "iphone"],
        "Xiaomi": ["xiaomi", "mi"],
        "Redmi": ["redmi note", "redmi turbo", "redmi k", "redmi"],
        "POCO": ["poco f", "poco x", "poco m", "poco c", "poco"],
        "Google Pixel": ["pixel"],
        "OnePlus": ["oneplus nord", "oneplus"],
        "realme": ["realme gt", "realme narzo", "realme"],
        "OPPO": ["oppo find", "oppo reno", "oppo a", "oppo"],
        "vivo": ["vivo x", "vivo v", "vivo y", "iqoo", "vivo"],
        "Honor": ["honor magic", "honor x", "honor"],
        "Huawei": ["huawei mate", "huawei p", "huawei nova", "huawei"],
        "Motorola": ["motorola edge", "motorola razr", "moto g", "moto e", "motorola"],
        "Nokia": ["nokia"],
        "Tecno": ["tecno camon", "tecno spark", "tecno phantom", "tecno pova", "tecno"],
        "Infinix": ["infinix note", "infinix hot", "infinix zero", "infinix smart", "infinix"],
    }
    for key in fams.get(brand, []):
        if key in low:
            return key.title() if key != model else model
    return brand


# brands whose commercial names are self-identifying without the brand word (Apple iPhone, Samsung Galaxy)
_SELF_ID = {"Apple": ("iphone",), "Samsung": ("galaxy",)}


def normalize_model_name(brand: str, raw: str) -> str:
    n = re.sub(r"\s+", " ", (raw or "").strip())
    n = re.sub(r"\s*[|–\-]\s*(official|global|price|buy|specs?|specifications).*$", "", n, flags=re.IGNORECASE)
    n = re.sub(r"\s*\(.*?\)\s*$", "", n)
    low = n.lower()
    lead_ok = (not brand) or low.startswith(brand.split()[0].lower()) or any(low.startswith(t) for t in _SELF_ID.get(brand, ()))
    if brand and not lead_ok:
        n = f"{brand} {n}".strip()
    return n.strip()


def key_slug(brand: str, model: str) -> str:
    """Slug used for canonical merge keys — strips a leading brand-name token so 'Apple iPhone 16 Pro' and
    'iPhone 16 Pro' collapse to the same identity."""
    s = _slug(model)
    bt = (brand or "").split()[0].lower() if brand else ""
    if bt and s.startswith(bt + " "):
        s = s[len(bt) + 1:]
    return s


def identity(raw_brand: str, raw_model: str, region: str = "global") -> dict | None:
    """Return canonical identity dict, or None when the name is not a phone / not identifiable."""
    brand = canon_brand(raw_brand) or canon_brand(raw_model)
    if not brand or not (raw_model or "").strip():
        return None
    model = normalize_model_name(brand, raw_model)
    if not is_phone_like(model):
        return None
    generation = extract_generation(model)
    variant = extract_variant(model)
    family = extract_family(brand, model)
    key = (brand.lower(), key_slug(brand, model), variant.lower(), (region or "global").lower())
    return {
        "brand": brand, "commercial_model": model, "family": family, "generation": generation,
        "variant": variant, "region": region or "global",
        "canonical_key": ["V6_6", *key],
        "catalog_row_id": "v66:" + hashlib.sha1("|".join(key).encode("utf-8")).hexdigest()[:16],
    }


def _slug(model: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9+ ]", " ", (model or "").lower())).strip()
