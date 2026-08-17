"""GMC Global Official Mobile Catalog Collector — CORE.

Brand-agnostic engine: input model, adapter interface + registry, result types, and the governance invariant.
Adding a new brand means adding a `BrandAdapter` and registering it — the core never changes.

Hard governance: every collected record is a RESEARCH CANDIDATE. All human_* / production_db_approved flags are
forced to False and can never be set True by this pipeline. No Dev DB, no products/stock/price/POS.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field, asdict
from enum import Enum
from typing import Any, Callable


# ── result vocabularies ────────────────────────────────────────────────────────────────────────────────
class CollectionStatus(str, Enum):
    COLLECTED = "collected"            # exact official image + at least identity confirmed
    BLOCKED = "blocked"               # source refused (403/robots/anti-bot) — not the device's fault
    MISSING = "missing"               # reached source but no exact official image/spec available
    REVIEW_REQUIRED = "review_required"  # ambiguous identity / duplicate image / mismatch needs a human


# Sanctioned collection modes (Issue 9). NONE of these bypass protections — no CAPTCHA solving, no proxy rotation, no
# stealth. USER_SUPERVISED_BROWSER = a headed browser a human opens/consents in; the collector only reads assets after.
class CollectionMode(str, Enum):
    DIRECT_OFFICIAL = "DIRECT_OFFICIAL"
    BROWSER_OFFICIAL = "BROWSER_OFFICIAL"
    USER_SUPERVISED_BROWSER = "USER_SUPERVISED_BROWSER"
    USER_SUPERVISED_APPLE_STORE = "USER_SUPERVISED_APPLE_STORE"
    BLOCKED_BY_OFFICIAL_SOURCE = "BLOCKED_BY_OFFICIAL_SOURCE"


class ImageStatus(str, Enum):
    EXACT_OFFICIAL_PACKSHOT = "EXACT_OFFICIAL_PACKSHOT"
    OFFICIAL_PRODUCT_GALLERY = "OFFICIAL_PRODUCT_GALLERY"
    MISSING_EXACT_IMAGE = "MISSING_EXACT_IMAGE"
    REJECTED_LIFESTYLE_IMAGE = "REJECTED_LIFESTYLE_IMAGE"
    REJECTED_MODEL_MISMATCH = "REJECTED_MODEL_MISMATCH"
    DUPLICATE_IMAGE_REVIEW_REQUIRED = "DUPLICATE_IMAGE_REVIEW_REQUIRED"
    WEAK_MATCH_REVIEW_REQUIRED = "WEAK_MATCH_REVIEW_REQUIRED"   # family/numeric-only binding -> needs a human


ACCEPTED_IMAGE_STATUSES = {ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY}
REVIEW_IMAGE_STATUSES = {ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED, ImageStatus.WEAK_MATCH_REVIEW_REQUIRED}


# Identity resolution against OFFICIAL sources (the Master Catalog is only a seed, never proof).
class IdentityStatus(str, Enum):
    OFFICIAL_MODEL_CONFIRMED = "OFFICIAL_MODEL_CONFIRMED"
    OFFICIAL_MODEL_AND_SKU_CONFIRMED = "OFFICIAL_MODEL_AND_SKU_CONFIRMED"
    OFFICIAL_FAMILY_ONLY = "OFFICIAL_FAMILY_ONLY"
    MODEL_NOT_FOUND_OFFICIALLY = "MODEL_NOT_FOUND_OFFICIALLY"
    FUTURE_OR_UNVERIFIED_MODEL = "FUTURE_OR_UNVERIFIED_MODEL"
    REGIONAL_VARIANT_REVIEW_REQUIRED = "REGIONAL_VARIANT_REVIEW_REQUIRED"
    AMBIGUOUS_OFFICIAL_MATCH = "AMBIGUOUS_OFFICIAL_MATCH"
    SOURCE_BLOCKED = "SOURCE_BLOCKED"


IDENTITY_OK_FOR_IMAGES = {IdentityStatus.OFFICIAL_MODEL_CONFIRMED, IdentityStatus.OFFICIAL_MODEL_AND_SKU_CONFIRMED}


# Strength of an image->model binding. Only ACCEPTING_STRENGTHS permit an ACCEPTED image.
class IdentityMatchStrength(str, Enum):
    EXACT_SKU = "EXACT_SKU"
    EXACT_MODEL_CODE = "EXACT_MODEL_CODE"
    EXACT_CANONICAL_VARIANT = "EXACT_CANONICAL_VARIANT"
    # an asset with a possibly-generic filename, accepted ONLY because it was discovered inside the EXACT confirmed
    # product page / that page's media manifest (full provenance chain required — see AssetProvenance).
    EXACT_CONFIRMED_PDP_ASSET = "EXACT_CONFIRMED_PDP_ASSET"
    # Apple-specific exact bindings (Phase: Apple official media resolver). Each requires the full page-specific
    # provenance chain (part number / product configuration / page media manifest on an official apple host).
    EXACT_APPLE_PART_NUMBER = "EXACT_APPLE_PART_NUMBER"
    EXACT_APPLE_PRODUCT_CONFIG = "EXACT_APPLE_PRODUCT_CONFIG"
    EXACT_APPLE_MEDIA_MANIFEST = "EXACT_APPLE_MEDIA_MANIFEST"
    # exact canonical-model identity/asset: bound to the model-specific official product page (canonical/og:url), and
    # for an ASSET only when that asset is served BY the model-specific page (never a Compare/family/shared asset).
    EXACT_APPLE_CANONICAL_MODEL = "EXACT_APPLE_CANONICAL_MODEL"
    EXACT_APPLE_CANONICAL_MODEL_ASSET = "EXACT_APPLE_CANONICAL_MODEL_ASSET"
    FAMILY_ONLY = "FAMILY_ONLY"
    NUMERIC_ONLY = "NUMERIC_ONLY"
    NO_MATCH = "NO_MATCH"


ACCEPTING_STRENGTHS = {IdentityMatchStrength.EXACT_SKU, IdentityMatchStrength.EXACT_MODEL_CODE, IdentityMatchStrength.EXACT_CANONICAL_VARIANT, IdentityMatchStrength.EXACT_CONFIRMED_PDP_ASSET, IdentityMatchStrength.EXACT_APPLE_PART_NUMBER, IdentityMatchStrength.EXACT_APPLE_PRODUCT_CONFIG, IdentityMatchStrength.EXACT_APPLE_MEDIA_MANIFEST, IdentityMatchStrength.EXACT_APPLE_CANONICAL_MODEL, IdentityMatchStrength.EXACT_APPLE_CANONICAL_MODEL_ASSET}
WEAK_STRENGTHS = {IdentityMatchStrength.FAMILY_ONLY, IdentityMatchStrength.NUMERIC_ONLY}


# Discovery-first lane statuses (V4). The OFFICIAL site is the discovery authority; the Master Excel is only a seed.
class CurrentCatalogStatus(str, Enum):
    CURRENT_OFFICIAL_MODEL = "CURRENT_OFFICIAL_MODEL"
    CURRENT_OFFICIAL_VARIANT = "CURRENT_OFFICIAL_VARIANT"
    CURRENT_FAMILY_LISTING_ONLY = "CURRENT_FAMILY_LISTING_ONLY"
    CURRENT_IDENTITY_AMBIGUOUS = "CURRENT_IDENTITY_AMBIGUOUS"
    CURRENT_SOURCE_BLOCKED = "CURRENT_SOURCE_BLOCKED"
    CURRENT_SOURCE_EMPTY = "CURRENT_SOURCE_EMPTY"
    # Apple discovery-first lane (V5). apple.com/iphone/ is the discovery authority; Compare aids discovery ONLY.
    CURRENT_APPLE_MODEL_CONFIRMED = "CURRENT_APPLE_MODEL_CONFIRMED"
    CURRENT_APPLE_VARIANT_CONFIRMED = "CURRENT_APPLE_VARIANT_CONFIRMED"
    APPLE_FAMILY_LISTING_ONLY = "APPLE_FAMILY_LISTING_ONLY"
    APPLE_IDENTITY_AMBIGUOUS = "APPLE_IDENTITY_AMBIGUOUS"
    APPLE_SOURCE_BLOCKED = "APPLE_SOURCE_BLOCKED"
    APPLE_SOURCE_EMPTY = "APPLE_SOURCE_EMPTY"


CURRENT_COLLECTABLE = {CurrentCatalogStatus.CURRENT_OFFICIAL_MODEL, CurrentCatalogStatus.CURRENT_OFFICIAL_VARIANT,
                       CurrentCatalogStatus.CURRENT_APPLE_MODEL_CONFIRMED, CurrentCatalogStatus.CURRENT_APPLE_VARIANT_CONFIRMED}


class HistoricalStatus(str, Enum):
    HISTORICAL_EVIDENCE_NOT_YET_CHECKED = "HISTORICAL_EVIDENCE_NOT_YET_CHECKED"   # default: not looked up officially yet
    HISTORICAL_OFFICIAL_PDP_FOUND = "HISTORICAL_OFFICIAL_PDP_FOUND"
    HISTORICAL_SUPPORT_PAGE_FOUND = "HISTORICAL_SUPPORT_PAGE_FOUND"
    HISTORICAL_MANUAL_FOUND = "HISTORICAL_MANUAL_FOUND"
    HISTORICAL_REGIONAL_PAGE_FOUND = "HISTORICAL_REGIONAL_PAGE_FOUND"
    HISTORICAL_IDENTITY_ONLY = "HISTORICAL_IDENTITY_ONLY"   # requires official evidence url+type+hash+strong binding
    HISTORICAL_OFFICIAL_IMAGE_MISSING = "HISTORICAL_OFFICIAL_IMAGE_MISSING"
    HISTORICAL_NOT_FOUND_OFFICIALLY = "HISTORICAL_NOT_FOUND_OFFICIALLY"
    HISTORICAL_REVIEW_REQUIRED = "HISTORICAL_REVIEW_REQUIRED"


# confirmed historical states (require official evidence) — used by reconciliation to never mark a row historical
# without proof. NOT_YET_CHECKED / NOT_FOUND / REVIEW are NOT confirmations.
HISTORICAL_CONFIRMED = {
    HistoricalStatus.HISTORICAL_OFFICIAL_PDP_FOUND, HistoricalStatus.HISTORICAL_SUPPORT_PAGE_FOUND,
    HistoricalStatus.HISTORICAL_MANUAL_FOUND, HistoricalStatus.HISTORICAL_REGIONAL_PAGE_FOUND,
    HistoricalStatus.HISTORICAL_IDENTITY_ONLY,
}


class ReconciliationRecommendation(str, Enum):
    KEEP_CURRENT_CONFIRMED = "KEEP_CURRENT_CONFIRMED"
    KEEP_HISTORICAL_CONFIRMED = "KEEP_HISTORICAL_CONFIRMED"
    CORRECT_NAME_REVIEW_REQUIRED = "CORRECT_NAME_REVIEW_REQUIRED"
    MERGE_DUPLICATE_SEED_REVIEW_REQUIRED = "MERGE_DUPLICATE_SEED_REVIEW_REQUIRED"
    REGION_REVIEW_REQUIRED = "REGION_REVIEW_REQUIRED"
    UNVERIFIED_SEED_REVIEW_REQUIRED = "UNVERIFIED_SEED_REVIEW_REQUIRED"


def sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


# ── input row (from the Master Catalog) ─────────────────────────────────────────────────────────────────
@dataclass
class DeviceInput:
    catalog_row_id: str
    brand: str
    series: str
    commercial_model: str
    normalized_model: str
    official_source_url: str
    priority: str
    device_type: str = ""
    network_generation: str = ""
    form_factor: str = ""
    region: str = ""
    model_family_code: str = ""
    image_official_url: str = ""
    image_status_input: str = ""
    # governance flags (always false on input; never auto-promoted)
    human_identity_approved: bool = False
    human_fields_approved: bool = False
    human_import_approved: bool = False
    production_db_approved: bool = False

    def model_tokens(self) -> list[str]:
        return model_tokens(self.commercial_model, self.normalized_model, self.model_family_code)


# ── image evidence ──────────────────────────────────────────────────────────────────────────────────────
@dataclass
class ImageEvidence:
    source_url: str
    collection_method: str            # e.g. network_response / gallery_dom / official_cdn
    image_status: ImageStatus
    image_sha256: str | None = None
    perceptual_hash: str | None = None
    width: int | None = None
    height: int | None = None
    model_match_evidence: str = ""    # why we believe this image is THIS model/SKU
    match_strength: str = ""          # IdentityMatchStrength value
    duplicate_cluster: str | None = None
    local_path: str | None = None
    excel_path: str | None = None
    content_type: str | None = None
    derived_from_sha256: str | None = None
    reject_reason: str | None = None
    # provenance chain (Phase 4) — required for EXACT_CONFIRMED_PDP_ASSET
    asset_discovery_method: str = ""      # e.g. pdp_network_response / pdp_gallery_dom / p6pim_manifest
    asset_manifest_ref: str = ""          # manifest URL or DOM selector the asset was found under
    resolved_pdp_url: str = ""
    selection_score: int = 0


# Official-identity resolution result (Issue 1). The Master Catalog row is only the REQUEST; this is the verified answer.
@dataclass
class IdentityRecord:
    requested_commercial_model: str
    resolved_official_name: str = ""
    resolved_model_code: str = ""
    resolved_sku: str = ""
    resolved_region: str = ""
    resolved_product_url: str = ""
    identity_evidence_url: str = ""
    identity_evidence_hash: str = ""
    identity_match_tokens: list[str] = field(default_factory=list)
    identity_status: IdentityStatus = IdentityStatus.MODEL_NOT_FOUND_OFFICIALLY
    identity_confidence: float = 0.0

    def ok_for_images(self) -> bool:
        return self.identity_status in IDENTITY_OK_FOR_IMAGES


# ── spec field evidence ─────────────────────────────────────────────────────────────────────────────────
@dataclass
class FieldEvidence:
    field_key: str
    raw_value: str
    normalized_value: str
    unit: str
    source_url: str
    evidence_excerpt: str
    evidence_hash: str
    extraction_method: str
    confidence: float
    review_status: str = "review_required"  # never auto-approved


# ── per-device result ───────────────────────────────────────────────────────────────────────────────────
@dataclass
class DeviceRecord:
    catalog_row_id: str
    brand: str
    commercial_model: str
    normalized_model: str
    collection_status: CollectionStatus
    images: list[ImageEvidence] = field(default_factory=list)
    fields: list[FieldEvidence] = field(default_factory=list)
    reasons: list[str] = field(default_factory=list)
    official_source_url: str = ""
    # separated quality states (Issue: Identity vs Image vs Specification vs Collection)
    identity: IdentityRecord | None = None
    identity_status: str = ""
    image_status_summary: str = ""
    specification_status: str = ""      # e.g. none / partial / rich (never gates image acceptance)
    # governance — forced false, always
    human_identity_approved: bool = False
    human_fields_approved: bool = False
    human_import_approved: bool = False
    production_db_approved: bool = False

    def accepted_images(self) -> list[ImageEvidence]:
        return [i for i in self.images if i.image_status in ACCEPTED_IMAGE_STATUSES]

    def is_ready_candidate(self) -> bool:
        # READY only with: confirmed OFFICIAL identity + at least one EXACT accepted official image (fail-closed).
        # Human approval still stays false. Specification completeness is tracked separately and does NOT gate this.
        identity_ok = self.identity is not None and self.identity.ok_for_images()
        return self.collection_status == CollectionStatus.COLLECTED and identity_ok and len(self.accepted_images()) > 0

    def to_json(self) -> dict[str, Any]:
        d = asdict(self)
        d["collection_status"] = self.collection_status.value
        for im in d["images"]:
            im["image_status"] = im["image_status"].value if isinstance(im["image_status"], ImageStatus) else im["image_status"]
        if isinstance(d.get("identity"), dict) and isinstance(d["identity"].get("identity_status"), IdentityStatus):
            d["identity"]["identity_status"] = d["identity"]["identity_status"].value
        return d

    @staticmethod
    def from_json(d: dict[str, Any]) -> "DeviceRecord":
        """Rebuild a DeviceRecord (with enums) from a reconciled snapshot dict — used to render Excel/reports for the
        WHOLE batch, not just the current session."""
        imgs: list[ImageEvidence] = []
        for im in d.get("images", []):
            e = ImageEvidence(**{k: v for k, v in im.items() if k in ImageEvidence.__dataclass_fields__})
            e.image_status = ImageStatus(e.image_status) if not isinstance(e.image_status, ImageStatus) else e.image_status
            imgs.append(e)
        flds = [FieldEvidence(**{k: v for k, v in fl.items() if k in FieldEvidence.__dataclass_fields__}) for fl in d.get("fields", [])]
        ident = None
        if isinstance(d.get("identity"), dict):
            idata = d["identity"]
            ident = IdentityRecord(**{k: v for k, v in idata.items() if k in IdentityRecord.__dataclass_fields__})
            ident.identity_status = IdentityStatus(ident.identity_status) if not isinstance(ident.identity_status, IdentityStatus) else ident.identity_status
        return DeviceRecord(
            catalog_row_id=d.get("catalog_row_id", ""), brand=d.get("brand", ""), commercial_model=d.get("commercial_model", ""),
            normalized_model=d.get("normalized_model", ""), collection_status=CollectionStatus(d.get("collection_status", "missing")),
            images=imgs, fields=flds, reasons=d.get("reasons", []), official_source_url=d.get("official_source_url", ""),
            identity=ident, identity_status=d.get("identity_status", ""), image_status_summary=d.get("image_status_summary", ""),
            specification_status=d.get("specification_status", ""),
        )


def force_research_candidate(rec: DeviceRecord) -> DeviceRecord:
    """The single governance choke point: a collected record is ALWAYS a research candidate, never approved."""
    rec.human_identity_approved = False
    rec.human_fields_approved = False
    rec.human_import_approved = False
    rec.production_db_approved = False
    for f in rec.fields:
        if f.review_status == "approved":  # defence in depth — the collector never approves
            f.review_status = "review_required"
    return rec


# ── deterministic model/SKU tokenization + matching ─────────────────────────────────────────────────────
_STOP = {"5g", "4g", "lte", "dual", "sim", "global", "official", "smartphone", "phone", "the", "new"}


def model_tokens(commercial_model: str, normalized_model: str = "", model_family_code: str = "") -> list[str]:
    """Deterministic token set for exact model/SKU binding — brand + number tokens, never a bare family word."""
    src = " ".join([commercial_model or "", normalized_model or "", model_family_code or ""]).lower()
    raw = re.split(r"[^a-z0-9]+", src)
    toks: list[str] = []
    for t in raw:
        if not t or t in _STOP:
            continue
        toks.append(t)
    # keep alpha-numeric model codes (a56, sm-a566b bits, iphone15, 14pro, note13) and pure numbers >= 2 digits
    return sorted(set(toks))


def url_model_match(url: str, tokens: list[str], alt_text: str = "") -> tuple[bool, str]:
    """Fail-closed exact-ish match: the strongest available number/model token must appear in the URL or alt.
    Returns (matched, evidence). A bare family match (no numeric/model token) does NOT count."""
    hay = f"{url} {alt_text}".lower()
    numeric = [t for t in tokens if any(c.isdigit() for c in t)]
    if not numeric:
        return (False, "no numeric/model token to bind")
    hits = [t for t in numeric if t in re.sub(r"[^a-z0-9]+", "", hay) or t in hay]
    if hits:
        return (True, f"model token(s) in asset: {','.join(hits)}")
    return (False, f"none of model tokens {numeric} present in asset")


# ── adapter interface + registry (open for extension, closed for modification) ──────────────────────────
class BrandAdapter:
    """Base adapter. A brand implements official_hosts + collect(). The core is brand-agnostic."""
    brand_key: str = ""
    official_hosts: tuple[str, ...] = ()
    supported_modes: tuple = (CollectionMode.DIRECT_OFFICIAL, CollectionMode.BROWSER_OFFICIAL)

    def matches(self, brand: str) -> bool:
        return brand.strip().lower() == self.brand_key

    def is_official_host(self, url: str) -> bool:
        u = (url or "").lower()
        return any(h in u for h in self.official_hosts)

    def target_urls(self, device: DeviceInput) -> list[str]:
        """Ordered candidate official URLs to try for this device (product page, compare page, cdn)."""
        raise NotImplementedError

    def image_candidate_ok(self, url: str) -> bool:
        """Brand CDN pre-filter: is this asset URL plausibly an official product image worth validating?
        (Full fail-closed validation still happens in image_validator.)"""
        return self.is_official_host(url)

    def extract_identity(self, html: str, url: str, device: "DeviceInput") -> dict:
        """Resolve the EXACT official product URL / model code / sku for this device from official page evidence.
        Default: bind the requested model to the given url (a category/listing page will therefore fail to confirm an
        exact identity — as it should). Brands override this to mine JSON-LD / listing state for the real product."""
        return {"product_url": url, "evidence_text": ""}

    def resolve_identity(self, device: "DeviceInput", ctx: "CollectContext") -> "IdentityRecord":
        """Resolve OFFICIAL identity before any image collection (Issue 1). Fail-closed; never trusts the Excel row."""
        from identity import resolve_identity as _ri
        last = _ri(device.commercial_model)   # MODEL_NOT_FOUND default
        for url in self.target_urls(device):
            if not self.is_official_host(url):
                continue
            html, blocked, loaded = "", False, False
            if ctx.browse is not None:
                br = ctx.browse(url)
                blocked, html, loaded = br.blocked, br.html, br.ok
            else:
                fr = ctx.http_get(url)
                blocked, html, loaded = fr.blocked, fr.text, fr.ok
            if blocked:
                return _ri(device.commercial_model, blocked=True)
            if not loaded:
                continue   # a page that did not load (404/error) can never confirm official identity
            info = self.extract_identity(html or "", url, device)
            rec = _ri(device.commercial_model, product_url=info.get("product_url", url),
                      resolved_official_name=info.get("official_name", ""), resolved_model_code=info.get("model_code", device.model_family_code),
                      resolved_sku=info.get("sku", ""), resolved_region=info.get("region", device.region),
                      evidence_url=url, evidence_text=info.get("evidence_text", ""), future_or_unverified=info.get("future", False))
            if rec.ok_for_images():
                return rec
            last = rec
        return last

    def extract_specs(self, html: str, device: "DeviceInput", source_url: str) -> list["FieldEvidence"]:
        """Brand-specific spec extraction from official page HTML. Returns normalized FieldEvidence; never guesses.
        Default: nothing (image-first brands)."""
        return []


class AdapterRegistry:
    def __init__(self) -> None:
        self._adapters: list[BrandAdapter] = []

    def register(self, adapter: BrandAdapter) -> None:
        self._adapters.append(adapter)

    def for_brand(self, brand: str) -> BrandAdapter | None:
        for a in self._adapters:
            if a.matches(brand):
                return a
        return None

    def brands(self) -> list[str]:
        return [a.brand_key for a in self._adapters]


@dataclass
class CollectContext:
    """Injected collection helpers so adapters stay testable (real impls provided by the runner)."""
    http_get: Callable[[str], "FetchResult"]
    browse: Callable[[str], "BrowseResult"] | None = None
    download: Callable[[str], bytes | None] | None = None
    images_only: bool = False
    specs_only: bool = False


@dataclass
class FetchResult:
    url: str
    status: int
    text: str = ""
    ok: bool = False
    blocked: bool = False   # 403 / anti-bot


@dataclass
class BrowseResult:
    url: str
    ok: bool
    html: str = ""
    # image asset URLs discovered via the browser (network responses + gallery DOM), most-specific first
    image_urls: list[str] = field(default_factory=list)
    blocked: bool = False
    error: str = ""
