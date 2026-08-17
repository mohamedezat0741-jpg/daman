"""GMC Global Collector V5.1 — Apple supervised-store media capture (PURE logic, offline-testable).

The interactive shell (run_apple_supervised_v51.py) drives a HEADED browser the human controls: the user selects the
exact model / finish / storage and presses ENTER; the collector only READS the official network responses captured
during that selection. This module holds the pure, deterministic logic — configuration binding, media acceptance,
the persistent part-number conflict index, checkpoints, and the merge back into the V5 aggregate — so every rule is
unit-tested without a browser or a human. No cart, no purchase, no login automation, no CAPTCHA bypass, no stealth,
no proxy rotation.
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field, asdict

from collector_core import IdentityMatchStrength, sha256_hex
from apple_catalog import apple_generation, apple_variant, extract_finishes
from apple_media import apple_image_binding

CAPTURE_METHOD = "USER_SUPERVISED_APPLE_STORE"
RUNTIME_TIMESTAMP_INVALID = "RUNTIME_TIMESTAMP_INVALID"
# deterministic but NON-epoch sentinel for --fixture runs (1970 is the exact signature of the old live-mode bug and
# is what the epoch invariant flags — a fixture must therefore use a valid, non-1970 deterministic timestamp).
_FIXTURE_ISO = os.environ.get("GMC_FIXTURE_ISO", "2026-07-23T00:00:00+00:00")


def now_iso(fixture: bool = False, fixture_iso: str = _FIXTURE_ISO) -> str:
    """Real timezone-aware UTC timestamp for live runs; a deterministic sentinel ONLY when --fixture is active."""
    if fixture:
        return fixture_iso
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def is_epoch(ts: str) -> bool:
    return (ts or "").startswith("1970-01-01")


def assert_live_timestamps(rows, fixture: bool = False):
    """Fail visibly if a NON-fixture run persisted an epoch timestamp (the HOTFIX-2 timestamp defect)."""
    if fixture:
        return
    fields = ("startedAtIso", "userConfirmedAtIso", "finishedAtIso", "selectedAtIso", "failedAtIso")
    for r in rows:
        for f in fields:
            if r.get(f) and is_epoch(r[f]):
                raise ValueError(f"{RUNTIME_TIMESTAMP_INVALID}: {f}={r[f]} in live run for {r.get('commercial_model')}")

# non-iPhone / accessory assets that must never bind to an iPhone configuration
_ACCESSORY_TOKENS = ("magsafe", "airpods", "apple-watch", "applewatch", "/watch", "ipad", "macbook", "imac",
                     "/case", "-case", "silicone-case", "clear-case", "finewoven", "crossbody", "wallet",
                     "/band", "-band", "charger", "-cable", "adapter", "applecare", "accessory", "accessories",
                     "airtag", "pencil", "keyboard")
_ACCEPTING_SUPERVISED = {IdentityMatchStrength.EXACT_APPLE_PART_NUMBER, IdentityMatchStrength.EXACT_APPLE_PRODUCT_CONFIG,
                         IdentityMatchStrength.EXACT_APPLE_MEDIA_MANIFEST}


# HOTFIX 3 failure codes + media classes
DOM_SELECTION_PROPAGATION_FAILED = "DOM_SELECTION_PROPAGATION_FAILED"
CONFIGURATION_IDENTITY_NOT_PROVEN = "CONFIGURATION_IDENTITY_NOT_PROVEN"
CONFIGURATION_CANDIDATE_AMBIGUOUS = "CONFIGURATION_CANDIDATE_AMBIGUOUS"
CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND = "CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND"
SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL = "SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL"
DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET = "DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET"
_PRIMARY_MEDIA_CLASSES = {"FRONT", "BACK", "COMPOSITION", "HERO", "GALLERY_RENDER", "GALLERY"}
_MIN_PACKSHOT_DIM = 500


@dataclass
class SupervisedSelection:
    commercial_model: str
    generation: str
    variant: str
    finish: str
    storage: str
    region: str
    part_number: str
    product_config_id: str
    canonical_url: str
    store_config_url: str
    config_response_url: str
    config_response_hash: str
    media_manifest_url: str
    media_manifest_hash: str
    selectedAtIso: str
    capture_method: str = CAPTURE_METHOD
    # HOTFIX 3: the persisted identity must reference an ACCEPTED candidate (never a lone/arbitrary part number)
    accepted_candidate_id: str = ""
    accepted_candidate_source_url: str = ""
    accepted_candidate_path: str = ""
    accepted_candidate_score: int = 0
    accepted_candidate_evidence: str = ""

    def to_json(self):
        return asdict(self)


def is_compatible(model_a: str, model_b: str) -> bool:
    """Two commercial models are compatible (same device) only if same generation AND same variant."""
    return (apple_generation(model_a), apple_variant(model_a)) == (apple_generation(model_b), apple_variant(model_b))


def bind_configuration(model_name: str, region: str, finish: str, storage: str, captured: dict, selected_at_iso: str) -> tuple:
    """Bind an exact configuration from a captured official config-response. Returns (SupervisedSelection|None,
    strength, reason). Requires an exact part number OR product configuration id to confirm identity."""
    part = (captured.get("part_number") or "").strip().upper()
    config_id = (captured.get("product_config_id") or captured.get("config_id") or "").strip()
    config_url = captured.get("config_response_url", "")
    config_body = captured.get("config_response_body", "")
    manifest_url = captured.get("media_manifest_url", "")
    manifest_body = captured.get("media_manifest_body", "")
    canonical_url = captured.get("canonical_url", "")
    store_url = captured.get("store_config_url", "")
    if not part and not config_id:
        return (None, IdentityMatchStrength.NO_MATCH, "no exact part number / product configuration id in captured response")
    strength = (IdentityMatchStrength.EXACT_APPLE_PART_NUMBER if part else IdentityMatchStrength.EXACT_APPLE_PRODUCT_CONFIG)
    sel = SupervisedSelection(
        commercial_model=model_name, generation=apple_generation(model_name), variant=apple_variant(model_name),
        finish=finish, storage=storage, region=region, part_number=part, product_config_id=config_id,
        canonical_url=canonical_url, store_config_url=store_url, config_response_url=config_url,
        config_response_hash=sha256_hex(config_body or config_url), media_manifest_url=manifest_url,
        media_manifest_hash=sha256_hex(manifest_body or manifest_url), selectedAtIso=selected_at_iso,
    )
    return (sel, strength, "bound to exact " + ("part number" if part else "product configuration"))


def bind_configuration_from_candidate(model_name: str, region: str, dom_finish: str, dom_storage: str,
                                      accepted_config: dict, captured: dict, selected_at_iso: str) -> tuple:
    """HOTFIX 3 — bind ONLY from an accepted candidate, propagating the user's DOM finish/storage. Returns
    (SupervisedSelection|None, strength, reason). The part number/config id can ONLY come from accepted_config."""
    from apple_response_extract import normalize_finish, normalize_storage
    if not accepted_config:
        return (None, IdentityMatchStrength.NO_MATCH, CONFIGURATION_IDENTITY_NOT_PROVEN)
    part = (accepted_config.get("part_number") or "").strip().upper()
    config_id = (accepted_config.get("config_id") or "").strip()
    if not part and not config_id:
        return (None, IdentityMatchStrength.NO_MATCH, CONFIGURATION_IDENTITY_NOT_PROVEN)
    strength = IdentityMatchStrength.EXACT_APPLE_PART_NUMBER if part else IdentityMatchStrength.EXACT_APPLE_PRODUCT_CONFIG
    # DOM values are the user's actual selection — propagate them (normalized), never leave empty when DOM reported one
    finish = dom_finish or accepted_config.get("finish", "")
    storage = dom_storage or accepted_config.get("storage", "")
    sel = SupervisedSelection(
        commercial_model=model_name, generation=apple_generation(model_name), variant=apple_variant(model_name),
        finish=finish, storage=storage, region=region, part_number=part, product_config_id=config_id,
        canonical_url=captured.get("canonical_url", ""), store_config_url=captured.get("store_config_url", ""),
        config_response_url=accepted_config.get("source_url", ""),
        config_response_hash=sha256_hex(accepted_config.get("source_url", "") + part + config_id),
        media_manifest_url="", media_manifest_hash="", selectedAtIso=selected_at_iso,
        accepted_candidate_id=accepted_config.get("candidate_id", ""),
        accepted_candidate_source_url=accepted_config.get("source_url", ""),
        accepted_candidate_path=accepted_config.get("path", ""),
        accepted_candidate_score=int(accepted_config.get("score", 0) or 0),
        accepted_candidate_evidence=accepted_config.get("evidence", ""),
    )
    return (sel, strength, f"bound to accepted candidate {sel.accepted_candidate_id} ({part or config_id})")


# ── HOTFIX 4: browser-context media download, cache, ranking, save ─────────────────────────────────────
BROWSER_CONTEXT_IMAGE_REQUEST_FAILED = "BROWSER_CONTEXT_IMAGE_REQUEST_FAILED"
IMAGE_RESPONSE_BODY_UNAVAILABLE = "IMAGE_RESPONSE_BODY_UNAVAILABLE"
IMAGE_CONTENT_TYPE_INVALID = "IMAGE_CONTENT_TYPE_INVALID"
IMAGE_BYTES_INVALID = "IMAGE_BYTES_INVALID"
IMAGE_DIMENSIONS_TOO_SMALL = "IMAGE_DIMENSIONS_TOO_SMALL"
IMAGE_HASH_MISMATCH = "IMAGE_HASH_MISMATCH"
NO_ELIGIBLE_EXACT_PRIMARY = "NO_ELIGIBLE_EXACT_PRIMARY"
# deterministic primary ranking (Fix 4): composition > front > back > finish gallery/hero > largest
_PRIMARY_RANK = {"COMPOSITION": 0, "FRONT_BACK_COMPOSITION": 0, "FRONT": 1, "BACK": 2,
                 "GALLERY_RENDER": 3, "HERO": 3, "HERO_RENDER": 3, "GALLERY": 4}


def logical_asset_key(url: str) -> str:
    """Query-order-insensitive key so two URLs that differ only in parameter order are one logical asset."""
    from urllib.parse import urlsplit, parse_qsl
    s = urlsplit(url or "")
    q = "&".join(sorted(f"{k}={v}" for k, v in parse_qsl(s.query)))
    return f"{s.netloc}{s.path}?{q}"


def rank_primary_media(cands: list) -> dict | None:
    """Choose exactly one primary by deterministic ranking (class priority, then largest area)."""
    if not cands:
        return None
    return sorted(cands, key=lambda c: (_PRIMARY_RANK.get(c.get("candidate_class"), 9),
                                        -(int(c.get("width", 0)) * int(c.get("height", 0))),
                                        c.get("source_url", "")))[0]


def save_primary_image(out_dir: str, data: bytes, evidence_sha: str = "") -> dict:
    """Save the verified original in its REAL format + a PNG Excel derivative; rehash the saved original and assert it
    equals the evidence hash. No redownload."""
    from PIL import Image
    import io
    orig_dir = os.path.join(out_dir, "official_images", "original")
    excel_dir = os.path.join(out_dir, "official_images", "excel")
    os.makedirs(orig_dir, exist_ok=True)
    os.makedirs(excel_dir, exist_ok=True)
    im = Image.open(io.BytesIO(data))
    fmt = (im.format or "PNG").upper()
    ext = "." + {"JPEG": "jpg"}.get(fmt, fmt.lower())
    sha = sha256_hex(data)
    if evidence_sha and evidence_sha != sha:
        raise ValueError(f"{IMAGE_HASH_MISMATCH}: evidence {evidence_sha} != bytes {sha}")
    orig = os.path.join(orig_dir, sha + ext)
    with open(orig, "wb") as f:
        f.write(data)
    if sha256_hex(open(orig, "rb").read()) != sha:
        raise ValueError(f"{IMAGE_HASH_MISMATCH}: saved original hash != evidence")
    excel = os.path.join(excel_dir, sha + ".png")
    im.convert("RGB").save(excel, "PNG")
    return {"original_path": orig, "excel_path": excel, "image_sha256": sha, "saved_hash_matches": True,
            "format": fmt, "dimensions": f"{im.width}x{im.height}"}


def run_media_stage(model: str, sel: "SupervisedSelection", media_cands: list, downloader=None, cache: dict | None = None,
                    seen: dict | None = None, min_dim: int = _MIN_PACKSHOT_DIM) -> tuple:
    """Download (cache-first, then browser-context) + verify + accept media, then pick ONE exact primary by ranking.
    Returns (best_cand_with_data|None, provenance_rows). Fix 7 deterministic codes on every rejection."""
    from apple_response_extract import classify_media_asset
    seen = seen or {}
    prov, accepted = [], []

    def fetch(asset):
        lk = logical_asset_key(asset)
        if cache is not None and lk in cache and cache[lk].get("_data") is not None:
            e = cache[lk]
            return e["_data"], e.get("mime"), "cache"
        if downloader is None:
            return None, None, "none"
        try:
            data, ctype = downloader(asset)
        except Exception:
            return None, None, "browser_context_error"
        if cache is not None and data:
            cache[lk] = {"sha256": sha256_hex(data), "size": len(data), "mime": ctype, "method": "browser_context", "_data": data}
        return data, ctype, "browser_context"

    for mc in media_cands:
        asset = mc.get("asset_url") if isinstance(mc, dict) else mc
        cls = classify_media_asset(asset, model, sel.finish)   # re-derive against THIS selection (old inventory rows may lack it)
        klass = (mc.get("candidate_class") if isinstance(mc, dict) else "") or cls["candidate_class"]
        mm = mc.get("model_match") if (isinstance(mc, dict) and mc.get("model_match") is not None) else cls["model_match"]
        fm = mc.get("finish_match") if (isinstance(mc, dict) and mc.get("finish_match") is not None) else cls["finish_match"]
        if isinstance(mc, dict):
            mc = {**mc, "model_match": mm, "finish_match": fm}
        row = {"commercial_model": model, "normalized_asset_url": asset, "candidate_class": klass,
               "model_match": mm, "finish_match": fm,
               "config_binding": sel.accepted_candidate_id, "download_method": "", "downloaded": False,
               "image_sha256": "", "dimensions": "", "mime": "", "accepted": False, "rejection_reasons": [],
               "selected_as_primary": False}
        if klass in ("SWATCH", "FEATURE"):
            row["rejection_reasons"] = [f"{klass.lower()} is not a primary packshot"]; prov.append(row); continue
        if isinstance(mc, dict) and mc.get("rejection_reasons"):
            row["rejection_reasons"] = mc["rejection_reasons"]; prov.append(row); continue
        if isinstance(mc, dict) and mc.get("model_match") is False:
            row["rejection_reasons"] = ["wrong model"]; prov.append(row); continue
        if isinstance(mc, dict) and mc.get("finish_match") is False:
            row["rejection_reasons"] = [f"wrong finish for selected {sel.finish}"]; prov.append(row); continue
        data, ctype, method = fetch(asset)
        row["download_method"] = method
        if not data:
            row["rejection_reasons"] = [BROWSER_CONTEXT_IMAGE_REQUEST_FAILED if method in ("browser_context", "browser_context_error") else IMAGE_RESPONSE_BODY_UNAVAILABLE]
            prov.append(row); continue
        row["downloaded"] = True
        if not (ctype or "").startswith("image/"):
            row["rejection_reasons"] = [IMAGE_CONTENT_TYPE_INVALID]; prov.append(row); continue
        row["mime"] = ctype
        sha = sha256_hex(data); row["image_sha256"] = sha
        st, ev = accept_supervised_media(asset, sel, served_by_config=True, asset_sha=sha,
                                         shared_shas={s for s, m in seen.items() if m != model})
        if st == IdentityMatchStrength.NO_MATCH:
            fin_ok = bool(isinstance(mc, dict) and mc.get("model_match") and mc.get("finish_match"))
            if fin_ok and klass in _PRIMARY_MEDIA_CLASSES and sha not in {s for s, m in seen.items() if m != model}:
                st = IdentityMatchStrength.EXACT_APPLE_CANONICAL_MODEL_ASSET
            else:
                row["rejection_reasons"] = [ev]; prov.append(row); continue
        try:
            from PIL import Image
            import io
            w, h = Image.open(io.BytesIO(data)).size
        except Exception:
            row["rejection_reasons"] = [IMAGE_BYTES_INVALID]; prov.append(row); continue
        row["dimensions"] = f"{w}x{h}"
        if w < min_dim or h < min_dim:
            row["rejection_reasons"] = [IMAGE_DIMENSIONS_TOO_SMALL]; prov.append(row); continue
        seen[sha] = model
        row["accepted"] = True
        cand = {"commercial_model": model, "match_strength": st.value, "image_sha256": sha, "source_url": asset,
                "width": w, "height": h, "candidate_class": klass, "_data": data, "_row": row}
        accepted.append(cand)
        prov.append(row)
    best = rank_primary_media(accepted)
    if best is not None:
        best["_row"]["selected_as_primary"] = True
    return best, prov


def audit_checkpoint(cp: dict) -> dict:
    """HOTFIX 3 — decide whether a persisted checkpoint's configuration identity is trustworthy. A config-captured
    record is INVALID if finish/storage are empty while DOM reported them, OR the identity does not reference an
    accepted candidate (no accepted_candidate_id and no product_config_id)."""
    if not (cp.get("config_status") == CONFIG_CAPTURED or cp.get("status") in ("config_captured_media_missing", "completed")):
        return {"invalid": False}
    sel = cp.get("selection") or {}
    dom = cp.get("dom_selection") or {}
    reasons = []
    if dom.get("finish") and not sel.get("finish"):
        reasons.append("DOM reported a finish but the persisted selection.finish is empty")
    if dom.get("storage") and not sel.get("storage"):
        reasons.append("DOM reported a storage but the persisted selection.storage is empty")
    if not sel.get("accepted_candidate_id") and not sel.get("product_config_id"):
        reasons.append("identity does not reference an accepted candidate (no accepted_candidate_id / config id)")
    return {"invalid": bool(reasons), "reasons": reasons}


def accept_supervised_media(asset_url: str, selection: SupervisedSelection, served_by_config: bool = True,
                            shared_shas: set | None = None, asset_sha: str = "") -> tuple:
    """Accept an asset ONLY if bound to the selected configuration (part#/config/manifest), not an accessory, not a
    finish mismatch, and not a shared asset. Returns (IdentityMatchStrength, reason)."""
    u = (asset_url or "").lower()
    if any(tok in u for tok in _ACCESSORY_TOKENS):
        return (IdentityMatchStrength.NO_MATCH, "accessory / non-iPhone asset rejected")
    strength, ev = apple_image_binding(
        asset_url, selection.commercial_model, selection.generation, selection.variant,
        part_number=selection.part_number, product_config=selection.product_config_id,
        media_manifest_url=selection.media_manifest_url, page_model_specific=True, served_by_model_page=served_by_config)
    if strength == IdentityMatchStrength.NO_MATCH:
        return (strength, ev)
    # finish binding: reject an asset that carries a DIFFERENT finish than the one the user selected
    if selection.finish:
        sel_fin = selection.finish.lower().replace(" ", "")
        asset_fins = {f.replace(" ", "") for f in extract_finishes(asset_url)}
        if asset_fins and sel_fin not in asset_fins and not any(sel_fin in a or a in sel_fin for a in asset_fins):
            return (IdentityMatchStrength.NO_MATCH, f"asset finish {sorted(asset_fins)} != selected finish {selection.finish}")
    # shared-asset guard: a byte-identical asset reused across models is never an exact supervised packshot
    if shared_shas and asset_sha and asset_sha in shared_shas:
        return (IdentityMatchStrength.NO_MATCH, "shared asset (same bytes across models) — not exact")
    # supervised final acceptance requires strong config binding (not canonical-model-asset alone)
    if strength not in _ACCEPTING_SUPERVISED:
        return (IdentityMatchStrength.NO_MATCH, "canonical-model asset alone is not accepted for supervised final media")
    return (strength, ev)


class PartNumberIndex:
    """Persistent index: part_number -> list of {model, finish, storage, region, config_id}. A part number bound to
    two INCOMPATIBLE canonical models is a conflict (identity must NOT be marked confirmed)."""
    def __init__(self, data: dict | None = None):
        self.data: dict[str, list] = data or {}

    def add(self, part_number: str, model: str, finish: str = "", storage: str = "", region: str = "", config_id: str = ""):
        pn = (part_number or "").strip().upper()
        if not pn:
            return
        self.data.setdefault(pn, [])
        entry = {"model": model, "finish": finish, "storage": storage, "region": region, "config_id": config_id}
        if entry not in self.data[pn]:
            self.data[pn].append(entry)

    def conflicts(self) -> list:
        out = []
        for pn, entries in self.data.items():
            models = [e["model"] for e in entries]
            incompatible = any(not is_compatible(models[0], m) for m in models[1:])
            if incompatible:
                out.append({"part_number": pn, "models": sorted(set(models)),
                            "state": "PART_NUMBER_CONFLICT_REVIEW_REQUIRED", "entries": entries})
        return out

    def conflicted_models(self) -> set:
        bad = set()
        for c in self.conflicts():
            bad.update(c["models"])
        return bad

    def save(self, path: str):
        with open(path, "w", encoding="utf-8") as f:
            json.dump(self.data, f, ensure_ascii=False, indent=2)

    @classmethod
    def load(cls, path: str):
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                return cls(json.load(f))
        return cls()


# ── checkpoints / resume ────────────────────────────────────────────────────────────────────────────────
def checkpoint_path(out_dir: str, model: str) -> str:
    safe = model.lower().replace(" ", "-")
    return os.path.join(out_dir, "checkpoints", f"{safe}.json")


def save_checkpoint(out_dir: str, model: str, payload: dict):
    os.makedirs(os.path.join(out_dir, "checkpoints"), exist_ok=True)
    with open(checkpoint_path(out_dir, model), "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)


def _load_checkpoints(out_dir: str) -> list[dict]:
    d = os.path.join(out_dir, "checkpoints")
    out = []
    if not os.path.isdir(d):
        return out
    for fn in sorted(os.listdir(d)):
        if fn.endswith(".json"):
            try:
                with open(os.path.join(d, fn), encoding="utf-8") as f:
                    out.append(json.load(f))
            except Exception:
                pass
    return out


def _cp_config_captured(p: dict) -> bool:
    return p.get("config_status") == CONFIG_CAPTURED or p.get("status") == "completed"


def _cp_media_captured(p: dict) -> bool:
    # a fully-completed attempt (new two-stage sets media_status; legacy sets status=="completed") counts as media-done
    return p.get("media_status") == MEDIA_CAPTURED or p.get("status") == "completed"


def completed_models(out_dir: str) -> set:
    """A model is COMPLETE only when BOTH config and media are captured (fully done)."""
    return {p.get("commercial_model") for p in _load_checkpoints(out_dir) if _cp_media_captured(p) and _cp_config_captured(p)}


def config_captured_models(out_dir: str) -> set:
    return {p.get("commercial_model") for p in _load_checkpoints(out_dir) if _cp_config_captured(p)}


def pending_models(out_dir: str, all_models: list[str]) -> list[str]:
    done = completed_models(out_dir)
    return [m for m in all_models if m not in done]


def pending_by_stage(out_dir: str, all_models: list[str]) -> dict:
    """Distinguish config-pending (no exact configuration yet) from media-pending (config captured, packshot missing)."""
    cfg_done = config_captured_models(out_dir)
    media_done = completed_models(out_dir)
    config_pending = [m for m in all_models if m not in cfg_done]
    media_pending = [m for m in all_models if m in cfg_done and m not in media_done]
    return {"config_pending": config_pending, "media_pending": media_pending}


# ── HOTFIX 1: deterministic failure codes ──────────────────────────────────────────────────────────────
BROWSER_OPEN_FAILED = "BROWSER_OPEN_FAILED"
STORE_PAGE_REDIRECTED = "STORE_PAGE_REDIRECTED"
USER_CONFIRMATION_NOT_RECEIVED = "USER_CONFIRMATION_NOT_RECEIVED"
NO_NETWORK_RESPONSES_CAPTURED = "NO_NETWORK_RESPONSES_CAPTURED"
NO_CONFIGURATION_RESPONSE_FOUND = "NO_CONFIGURATION_RESPONSE_FOUND"
CONFIGURATION_PARSE_FAILED = "CONFIGURATION_PARSE_FAILED"
MODEL_BINDING_MISMATCH = "MODEL_BINDING_MISMATCH"
FINISH_NOT_RESOLVED = "FINISH_NOT_RESOLVED"
STORAGE_NOT_RESOLVED = "STORAGE_NOT_RESOLVED"
PART_NUMBER_NOT_RESOLVED = "PART_NUMBER_NOT_RESOLVED"
PRODUCT_CONFIG_ID_NOT_RESOLVED = "PRODUCT_CONFIG_ID_NOT_RESOLVED"
NO_EXACT_MEDIA_MANIFEST = "NO_EXACT_MEDIA_MANIFEST"
NO_EXACT_PRIMARY_IMAGE = "NO_EXACT_PRIMARY_IMAGE"
IMAGE_DOWNLOAD_FAILED = "IMAGE_DOWNLOAD_FAILED"
CHECKPOINT_WRITE_FAILED = "CHECKPOINT_WRITE_FAILED"
UNEXPECTED_EXCEPTION = "UNEXPECTED_EXCEPTION"

# two-stage completion labels
CONFIG_NOT_CAPTURED = "CONFIG_NOT_CAPTURED"
CONFIG_CAPTURED = "CONFIG_CAPTURED"
MEDIA_NOT_CAPTURED = "MEDIA_NOT_CAPTURED"
MEDIA_CAPTURED = "MEDIA_CAPTURED"
# session statuses
S_STARTED = "STARTED"
S_USER_CONFIRMED = "USER_CONFIRMED"
S_CAPTURE_FAILED = "CAPTURE_FAILED"
S_CAPTURE_COMPLETED = "CAPTURE_COMPLETED"


# ── HOTFIX 3: append-safe + atomic persistence ─────────────────────────────────────────────────────────
def append_jsonl(path: str, row: dict):
    """Append one row without truncating existing history (open 'a')."""
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


def read_jsonl(path: str) -> list[dict]:
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def atomic_write_text(path: str, text: str):
    """Write to a temp file, fsync, then atomically replace. If writing the temp fails, the original is untouched."""
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def write_snapshot_jsonl(path: str, rows: list, protect_nonempty: bool = False):
    """Rebuild a snapshot file atomically. If protect_nonempty and rows is empty while the existing file is non-empty,
    keep the existing file (an empty rebuild must never truncate real evidence)."""
    if protect_nonempty and not rows and read_jsonl(path):
        return
    atomic_write_text(path, "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))


def write_snapshot_json(path: str, obj):
    atomic_write_text(path, json.dumps(obj, ensure_ascii=False, indent=2))


# ── HOTFIX 5/6: two-stage capture processing (pure — no browser, no human) ─────────────────────────────
def process_capture(model: str, canonical_url: str, store_url: str, region: str, finish: str, storage: str,
                    captured: dict | None, pn_index: "PartNumberIndex", run_id: str, selected_at_iso: str,
                    downloader=None, raised: Exception | None = None, traceback_tail: str = "",
                    accept_selected_variant: bool = False) -> dict:
    """Turn a captured selection into a structured, two-stage result. NEVER raises for an expected capture failure;
    it returns a result with a deterministic failure_code. `downloader(url)->(bytes,ctype)` fetches image bytes."""
    res = {
        "run_id": run_id, "commercial_model": model, "canonical_url": canonical_url, "store_url": store_url,
        "region": region, "capture_method": CAPTURE_METHOD, "selectedAtIso": selected_at_iso,
        "config_status": CONFIG_NOT_CAPTURED, "media_status": MEDIA_NOT_CAPTURED,
        "session_status": S_CAPTURE_FAILED, "status": "failed", "failure_code": "", "stage": "capture",
        "error_type": "", "error_message": "", "traceback_tail": traceback_tail,
        "browser_url_at_failure": (captured or {}).get("final_url", store_url),
        "captured_response_count": 0, "captured_candidate_config_count": 0, "captured_image_count": 0,
        "selection": None, "primary": None, "provenance": [], "part_number_conflict": False, "retryable": True,
    }
    if raised is not None:
        res["failure_code"] = UNEXPECTED_EXCEPTION
        res["error_type"] = type(raised).__name__
        res["error_message"] = str(raised)[:400]
        return res
    if not captured:
        res["failure_code"] = NO_NETWORK_RESPONSES_CAPTURED
        res["error_message"] = "no official network responses were captured"
        return res

    from apple_response_extract import normalize_finish, normalize_storage, classify_media_asset
    resp_n = int(captured.get("network_response_count") or len(captured.get("responses", []) or []))
    accepted_config = captured.get("accepted_config")
    cfg_n = int(captured.get("configuration_candidate_count") or (1 if accepted_config else 0))
    media_cands = captured.get("_media_candidates") or [{"asset_url": u} for u in (captured.get("image_urls") or [])]
    dom = captured.get("dom_selection") or {}
    # HOTFIX 3: the user's DOM selection is authoritative for finish/storage; propagate it (normalized)
    dom_finish = normalize_finish(dom.get("finish") or captured.get("selected_finish") or finish)
    dom_storage = normalize_storage(dom.get("storage") or captured.get("selected_storage") or storage)
    res.update({"captured_response_count": resp_n, "captured_candidate_config_count": cfg_n,
                "captured_image_count": len(media_cands), "dom_selection": dom})

    if resp_n == 0:
        res["failure_code"] = NO_NETWORK_RESPONSES_CAPTURED
        res["error_message"] = "browser captured zero official network responses"
        return res

    # ---- HOTFIX 5: exact selected-variant resolution (Pro vs Pro Max) BEFORE binding ----
    resolution = captured.get("resolved_variant") or {}
    resolved_model = resolution.get("resolved_model") or model
    res["resolved_variant"] = resolution
    if resolved_model and resolved_model != model and resolution.get("variant_resolution") not in ("TRIVIAL", "", None):
        an = captured.get("analytics_selection_state") or {}
        res.update({"failure_code": SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL, "stage": "variant_resolution",
                    "requested_model": model, "selected_model": resolved_model,
                    "selected_size": resolution.get("device_size", "") or an.get("device_size", ""),
                    "resolved_finish": dom_finish, "resolved_storage": dom_storage,
                    "exact_candidate_part_number": (accepted_config or {}).get("part_number", "") or resolution.get("part_number", ""),
                    "variant_evidence_sources": resolution.get("evidence_sources", []),
                    "error_message": f"requested {model} but the selected size resolves to {resolved_model}"})
        if not accept_selected_variant:
            return res      # STRICT: never save the Pro Max result under the requested Pro
        model = resolved_model      # explicit reassignment (only with --accept-selected-variant)

    # ---- stage A: configuration binding (from an ACCEPTED candidate only) ----
    if captured.get("config_ambiguous"):
        res["failure_code"] = CONFIGURATION_CANDIDATE_AMBIGUOUS
        res["error_message"] = "multiple accepted candidates with different part numbers — selection ambiguous"
        return res
    if not accepted_config:
        res["failure_code"] = NO_CONFIGURATION_RESPONSE_FOUND if cfg_n == 0 else CONFIGURATION_IDENTITY_NOT_PROVEN
        res["error_message"] = "no accepted candidate exactly matches the selected model+finish+storage"
        return res
    # HOTFIX 1 invariant: DOM reported a value but it did not propagate -> do NOT write CONFIG_CAPTURED
    if (dom.get("finish") and not dom_finish) or (dom.get("storage") and not dom_storage):
        res["failure_code"] = DOM_SELECTION_PROPAGATION_FAILED
        res["error_message"] = "DOM reported a selected finish/storage but it did not propagate into the selection"
        return res
    sel, strength, reason = bind_configuration_from_candidate(model, region, dom_finish, dom_storage, accepted_config, captured, selected_at_iso)
    if sel is None:
        res["failure_code"] = CONFIGURATION_IDENTITY_NOT_PROVEN
        res["error_message"] = reason
        return res
    if not is_compatible(sel.commercial_model, model):
        res["failure_code"] = MODEL_BINDING_MISMATCH
        res["error_message"] = f"bound identity {sel.commercial_model} != requested {model}"
        return res
    pn_index.add(sel.part_number, model, dom_finish, dom_storage, region, sel.product_config_id)
    conflicted = model in pn_index.conflicted_models()
    res.update({"config_status": CONFIG_CAPTURED, "selection": sel.to_json(),
                "part_number_conflict": conflicted, "identity_strength": strength.value})

    # ---- stage B: media capture (independent — a config with no packshot is NOT discarded) ----
    best, prov = run_media_stage(model, sel, media_cands, downloader=downloader, cache=captured.get("_asset_cache"))
    if best is not None:
        best = {k: v for k, v in best.items() if k not in ("_data", "_row")}
    res["provenance"] = prov
    if best and not conflicted:
        # HOTFIX 8: CAPTURE_COMPLETED only when media is genuinely captured
        res.update({"media_status": MEDIA_CAPTURED, "primary": best, "status": "completed", "stage": "media",
                    "session_status": S_CAPTURE_COMPLETED})
    else:
        res.update({"media_status": MEDIA_NOT_CAPTURED, "status": "config_captured_media_missing", "stage": "media",
                    "session_status": S_CAPTURE_FAILED, "failure_code": NO_EXACT_PRIMARY_IMAGE, "retryable": True,
                    "error_message": "exact configuration captured but no exact configuration-bound packshot accepted"})
    return res


def session_row(res: dict, started_iso: str, user_confirmed_iso: str, finished_iso: str,
                browser_opened: bool, enter_received: bool, checkpoint_path_: str) -> dict:
    return {
        "run_id": res.get("run_id"), "commercial_model": res.get("commercial_model"),
        "startedAtIso": started_iso, "userConfirmedAtIso": user_confirmed_iso, "finishedAtIso": finished_iso,
        "browser_opened": browser_opened, "enter_received": enter_received,
        "status": res.get("session_status"), "final_url": res.get("browser_url_at_failure"),
        "network_response_count": res.get("captured_response_count", 0),
        "configuration_candidate_count": res.get("captured_candidate_config_count", 0),
        "media_candidate_count": res.get("captured_image_count", 0),
        "failure_code": res.get("failure_code", ""), "checkpoint_path": checkpoint_path_,
        "config_status": res.get("config_status"), "media_status": res.get("media_status"),
        "capture_method": CAPTURE_METHOD,
    }


def failure_row(res: dict, failed_iso: str) -> dict:
    return {
        "run_id": res.get("run_id"), "commercial_model": res.get("commercial_model"),
        "canonical_url": res.get("canonical_url"), "store_url": res.get("store_url"),
        "stage": res.get("stage"), "error_code": res.get("failure_code"), "error_type": res.get("error_type", ""),
        "error_message": res.get("error_message", ""), "traceback_tail": res.get("traceback_tail", ""),
        "browser_url_at_failure": res.get("browser_url_at_failure"),
        "captured_response_count": res.get("captured_response_count", 0),
        "captured_candidate_config_count": res.get("captured_candidate_config_count", 0),
        "captured_image_count": res.get("captured_image_count", 0),
        "selectedAtIso": res.get("selectedAtIso"), "failedAtIso": failed_iso,
        "retryable": res.get("retryable", True), "config_status": res.get("config_status"),
        "media_status": res.get("media_status"),
    }


# ── merge supervised results back into the V5 aggregate (preserve history) ─────────────────────────────────
def merge_supervised(v5_canonical: list[dict], selections: list[SupervisedSelection], conflicted: set | None = None) -> list[dict]:
    """Return updated V5 canonical rows: a model with a captured exact configuration (and NOT part-number-conflicted)
    is promoted to CURRENT_APPLE_MODEL_CONFIRMED; originals are preserved otherwise."""
    conflicted = conflicted or set()
    by_model = {s.commercial_model: s for s in selections}
    out = []
    for c in v5_canonical:
        c = dict(c)
        name = c.get("canonical_name")
        if name in by_model and name not in conflicted:
            c["status"] = "CURRENT_APPLE_MODEL_CONFIRMED"
            c["part_number"] = by_model[name].part_number or c.get("part_number", "")
            c["supervised"] = True
        out.append(c)
    return out
