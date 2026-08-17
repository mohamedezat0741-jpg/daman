"""GMC Global Collector V5.1 HOTFIX 2 — Apple captured-response classification & configuration/media extraction (PURE).

The real supervised run captured 156 official responses but classified 0 configuration candidates and 0 media
candidates, because the old capture only read JSON XHR whose URL matched a keyword and only accepted images whose URL
ended in a file extension — while Apple serves configuration inside script/SSR/embedded JSON and serves EXTENSIONLESS
CDN images. This module holds the pure, offline-testable extraction: a safe response inventory, parse-type
classification, recursive nested JSON traversal with path tracking, configuration-candidate scoring (which still
rejects Watch/iPad/AirPods and wrong variants), and media-candidate discovery from responses + embedded URLs + DOM.

Safety: only URLs + safe metadata are inventoried. Cookies, authorization headers, tokens, request bodies and full
headers are NEVER read or persisted.
"""
from __future__ import annotations

import json
import re

OFFICIAL_HOSTS = ("apple.com", "cdn-apple.com", "mzstatic.com", "storeimages.cdn-apple.com")
_MAX_BODY = 3_000_000          # never parse a body larger than ~3MB
_MAX_DEPTH = 14
_MAX_NODES = 60_000

# Apple part-number shape: 5-char base starting with M (MW5G3, MYWD3, MTUW3), optional region suffix (LL/A, ZP/A)
PART_SHAPE = re.compile(r"^M[A-Z0-9]{4}(?:[A-Z]{2}/[A-Z])?$")
_PART_IN_TEXT = re.compile(r'"part(?:Number|No|_number)?"\s*:\s*"(M[A-Z0-9]{4}(?:[A-Z]{2}/[A-Z])?)"', re.IGNORECASE)
_CONFIGID_IN_TEXT = re.compile(r'"(?:configuration|config|product)Id"\s*:\s*"([A-Za-z0-9._-]{4,})"', re.IGNORECASE)
_APPLE_CDN_URL = re.compile(r'https?://(?:store\.storeimages\.cdn-apple\.com|[a-z0-9.-]*\.mzstatic\.com|www\.apple\.com)/[^\s"\')<>]+', re.IGNORECASE)
_ACCESSORY = ("watch", "ipad", "airpod", "macbook", "imac", "magsafe", "pencil", "airtag", "beats", "homepod", "accessor")

_PART_KEYS = {"partnumber", "partno", "part", "sku"}
_CONFIGID_KEYS = {"productid", "configurationid", "configid", "productconfiguration", "productconfig", "selectedproduct", "productselection"}
_MODEL_KEYS = {"model", "family", "productname", "name", "displayname", "modelname"}
_FINISH_KEYS = {"finish", "color", "selectedfinish", "selectedcolor", "dimensioncolor", "colordisplayname"}
_STORAGE_KEYS = {"storage", "capacity", "dimensioncapacity", "selectedstorage", "capacitydisplayname"}
_MEDIA_KEYS = {"heroimage", "image", "images", "gallery", "media", "src", "srcset", "asseturl"}


def is_official_host(url: str) -> bool:
    return any(h in (url or "").lower() for h in OFFICIAL_HOSTS)


def normalize_finish(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def normalize_storage(s: str) -> str:
    m = re.search(r"(\d+)\s*(gb|tb)", (s or "").lower())
    return f"{m.group(1)}{m.group(2)}" if m else re.sub(r"[^a-z0-9]", "", (s or "").lower())


_MODEL_IN_STR = re.compile(r"(iPhone\s*(?:\d{1,2}e?|Air)(?:\s*(?:Pro\s*Max|Pro|Plus|mini))?)", re.IGNORECASE)
_STORAGE_IN_STR = re.compile(r"(\d+\s?(?:GB|TB))", re.IGNORECASE)


def split_model_string(s: str) -> tuple:
    """Apple config model strings pack the finish + storage IN the name, e.g. 'iPhone 17 256GB Mist Blue' ->
    (model='iPhone 17', finish='Mist Blue', storage='256GB'). Returns (model, finish, storage)."""
    s = (s or "").strip()
    mm = _MODEL_IN_STR.search(s)
    model = re.sub(r"\s+", " ", mm.group(1)).strip() if mm else s
    sm = _STORAGE_IN_STR.search(s)
    storage = sm.group(1) if sm else ""
    rest = s
    if mm:
        rest = rest.replace(mm.group(1), " ")
    if sm:
        rest = rest.replace(sm.group(1), " ")
    finish = re.sub(r"\s+", " ", rest).strip()
    return model, finish, storage


def candidate_id(cand: dict) -> str:
    import hashlib
    raw = "|".join([cand.get("source_url", ""), cand.get("path", ""), cand.get("part_number", ""), cand.get("config_id", "")])
    return "cfg:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def parse_type_for(content_type: str, url: str) -> str:
    ct = (content_type or "").lower()
    u = (url or "").lower()
    if ct.startswith("image/"):
        return "IMAGE"
    if "application/json" in ct or "ld+json" in ct or (not ct and u.endswith(".json")):
        return "JSON"
    if "javascript" in ct or "ecmascript" in ct or u.endswith(".js"):
        return "JAVASCRIPT"
    if "html" in ct:
        return "HTML"
    if ct.startswith("text/"):
        return "TEXT"
    return "OTHER"


def _norm(key) -> str:
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


def inventory_row(seq: int, url: str, status: int, resource_type: str, content_type: str, method: str = "GET",
                  redirected: bool = False, body_read_attempted: bool = False, body_read_success: bool = False,
                  body_size: int = 0, candidate_config: int = 0, candidate_media: int = 0,
                  rejection_reasons: list | None = None) -> dict:
    """Return a SAFE inventory row — URL + metadata only. No cookies / auth / headers / bodies."""
    return {
        "seq": seq, "url": url, "http_status": status, "resource_type": resource_type,
        "content_type": content_type, "content_length": body_size, "method": method, "redirected": bool(redirected),
        "official_apple_host": is_official_host(url), "same_origin": is_official_host(url),
        "body_read_attempted": bool(body_read_attempted), "body_read_success": bool(body_read_success),
        "body_size": body_size, "parse_type": parse_type_for(content_type, url),
        "candidate_config_count": candidate_config, "candidate_media_count": candidate_media,
        "rejection_reasons": rejection_reasons or [],
    }


def walk_json(obj, path: str = "$", depth: int = 0, budget: list | None = None):
    """Yield (parent_path, key, scalar_value) for every scalar leaf, bounded by depth + node budget."""
    if budget is None:
        budget = [_MAX_NODES]
    if depth > _MAX_DEPTH or budget[0] <= 0:
        return
    budget[0] -= 1
    if isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(v, (dict, list)):
                yield from walk_json(v, f"{path}.{k}", depth + 1, budget)
            else:
                yield (path, k, v)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            if isinstance(v, (dict, list)):
                yield from walk_json(v, f"{path}[{i}]", depth + 1, budget)
            else:
                yield (path, str(i), v)


def _candidates_from_obj(root, source_url: str, source_type: str) -> list:
    """Group scalar leaves by their parent object path; a parent that carries a part number or config id becomes one
    configuration candidate with any co-located model / finish / storage hints."""
    groups: dict[str, dict] = {}
    for parent, key, val in walk_json(root):
        if not isinstance(val, (str, int, float)):
            continue
        sval = str(val).strip()
        kn = _norm(key)
        g = groups.setdefault(parent, {"source_url": source_url, "source_type": source_type, "path": parent,
                                       "part_number": "", "config_id": "", "model": "", "finish": "", "storage": "",
                                       "context": ""})
        # accumulate ALL short scalar values so an accessory token anywhere in this object is detected (Watch/iPad/…)
        if len(sval) < 60:
            g["context"] = (g["context"] + " " + sval.lower())[-400:]
        if kn in _PART_KEYS and PART_SHAPE.match(sval.upper()):
            g["part_number"] = sval.upper()
        elif kn in _CONFIGID_KEYS and len(sval) >= 4 and not g["config_id"]:
            g["config_id"] = sval
        elif kn in _MODEL_KEYS and "iphone" in sval.lower() and not g["model"]:
            # Apple packs finish + storage IN the model string ("iPhone 17 256GB Mist Blue") — split them out so the
            # candidate carries an explicit finish/storage that can be matched against the user's DOM selection.
            model, fin, sto = split_model_string(sval)
            g["model"] = model
            if fin and not g["finish"]:
                g["finish"] = fin
            if sto and not g["storage"]:
                g["storage"] = sto
        elif kn in _FINISH_KEYS and sval and len(sval) < 40 and not g["finish"]:
            g["finish"] = sval
        elif kn in _STORAGE_KEYS and re.search(r"\d+\s*(gb|tb)", sval, re.IGNORECASE) and not g["storage"]:
            g["storage"] = sval
    out = []
    for g in groups.values():
        if g["part_number"] or g["config_id"]:
            g["candidate_id"] = candidate_id(g)
            out.append(g)
    return out


def extract_config_candidates(body: str, parse_type: str, source_url: str, source_type: str) -> list:
    """Extract configuration candidates from one response body. Handles JSON directly and finds embedded JSON / regex
    hits inside HTML/JS/text (ld+json, __NEXT_DATA__, bootstrap state, inline "partNumber"/"productId")."""
    if not body or len(body) > _MAX_BODY:
        return []
    cands = []
    if parse_type == "JSON":
        try:
            cands += _candidates_from_obj(json.loads(body), source_url, source_type)
        except Exception:
            pass
    if parse_type in ("HTML", "JAVASCRIPT", "TEXT") or not cands:
        # embedded JSON blobs
        for m in re.finditer(r'<script[^>]*type="application/(?:ld\+)?json"[^>]*>(.*?)</script>', body, re.DOTALL | re.IGNORECASE):
            try:
                cands += _candidates_from_obj(json.loads(m.group(1).strip()), source_url, source_type + ":ld+json")
            except Exception:
                pass
        for m in re.finditer(r'__NEXT_DATA__\s*=\s*({.*?})\s*</script>', body, re.DOTALL):
            try:
                cands += _candidates_from_obj(json.loads(m.group(1)), source_url, source_type + ":next")
            except Exception:
                pass
        # raw regex fallback (inline "partNumber":"MW5G3", "productId":"...")
        for m in _PART_IN_TEXT.finditer(body):
            cands.append({"source_url": source_url, "source_type": source_type + ":regex", "path": "inline",
                          "part_number": m.group(1).upper(), "config_id": "", "model": "", "finish": "", "storage": ""})
        for m in _CONFIGID_IN_TEXT.finditer(body):
            cands.append({"source_url": source_url, "source_type": source_type + ":regex", "path": "inline",
                          "part_number": "", "config_id": m.group(1), "model": "", "finish": "", "storage": ""})
    return cands


def score_config_candidate(cand: dict, selected_model: str, selected_finish: str = "", selected_storage: str = "",
                           official: bool = True) -> dict:
    """Score a configuration candidate against the user's DOM-confirmed selection. A lone phone-shaped part number with
    NO model/finish/config corroboration never clears the threshold."""
    from apple_catalog import apple_generation, apple_variant
    reasons = []
    score = 0
    blob = " ".join(str(cand.get(k, "")) for k in ("part_number", "config_id", "model", "finish", "storage", "source_url", "path", "context")).lower()
    if any(a in blob for a in _ACCESSORY):
        reasons.append("accessory/watch/ipad/airpods context")
        return {**cand, "match_score": -5, "accepted": False, "rejection_reasons": reasons,
                "candidate_model": cand.get("model", ""), "candidate_finish": cand.get("finish", ""),
                "candidate_storage": cand.get("storage", ""), "candidate_part_number": cand.get("part_number", ""),
                "candidate_config_id": cand.get("config_id", "")}
    # split a packed model string if the candidate didn't already carry an explicit finish/storage
    cmodel = cand.get("model", "")
    cfin, csto = cand.get("finish", ""), cand.get("storage", "")
    if cmodel and (not cfin or not csto):
        m2, f2, s2 = split_model_string(cmodel)
        cmodel = m2 or cmodel
        cfin = cfin or f2
        csto = csto or s2
    model_compatible = False
    corroborated = False
    if cmodel:
        if apple_generation(cmodel) == apple_generation(selected_model) and apple_variant(cmodel) == apple_variant(selected_model):
            score += 3; corroborated = True; model_compatible = True
        elif apple_generation(cmodel) and apple_generation(cmodel) != apple_generation(selected_model):
            score -= 2; reasons.append("different generation")
        elif apple_variant(cmodel) != apple_variant(selected_model):
            score -= 2; reasons.append("different variant")
    finish_match = bool(cfin and selected_finish and normalize_finish(cfin) == normalize_finish(selected_finish))
    storage_match = bool(csto and selected_storage and normalize_storage(csto) == normalize_storage(selected_storage))
    if finish_match:
        score += 1; corroborated = True
    elif cfin and selected_finish:
        reasons.append(f"finish mismatch (candidate {cfin} != selected {selected_finish})")
    if storage_match:
        score += 1; corroborated = True
    elif csto and selected_storage:
        reasons.append(f"storage mismatch (candidate {csto} != selected {selected_storage})")
    if cand.get("part_number") and PART_SHAPE.match(cand["part_number"].upper()):
        score += 2
    if cand.get("config_id"):
        score += 2; corroborated = True
    if official:
        score += 1
    if not corroborated:
        reasons.append("insufficient corroboration (a lone part number is not accepted; needs model/finish/storage or config id)")
    # SUPERVISED strict rule (HOTFIX 3): when the user selected an exact finish AND storage, the candidate MUST match
    # BOTH — the same page lists a part number for every finish/storage, so model-only is never enough.
    strict = bool(selected_finish and selected_storage)
    has_id = bool(cand.get("part_number") or cand.get("config_id"))
    if strict:
        accepted = model_compatible and finish_match and storage_match and has_id
        if not accepted and not reasons:
            reasons.append("does not exactly match selected finish+storage")
    else:
        accepted = score >= 4 and corroborated and has_id and not any(r.startswith("different") for r in reasons)
    return {**cand, "match_score": score, "accepted": bool(accepted), "rejection_reasons": reasons,
            "model_match": model_compatible, "finish_match": finish_match, "storage_match": storage_match,
            "candidate_id": cand.get("candidate_id", candidate_id(cand)),
            "candidate_model": cmodel, "candidate_finish": cfin, "candidate_storage": csto,
            "candidate_part_number": cand.get("part_number", ""), "candidate_config_id": cand.get("config_id", "")}


_MEDIA_REJECT_TOKENS = ("/compare", "compare_", "carrier", "trade-in", "tradein", "financing", "payment", "applecard",
                        "/support", "chip", "logo", "icon", "badge", "sprite", "nav_", "chapternav", "feature", "lifestyle")


def normalize_media_url(url: str) -> str:
    """HTML-unescape &amp;, strip trailing escaped quotes/backslashes, drop malformed values."""
    import html
    u = html.unescape((url or "").strip())
    u = u.replace("\\/", "/").rstrip("\\")
    u = re.sub(r'[\\"\']+$', "", u)
    if u.endswith("&"):
        u = u[:-1]
    if not u or u.endswith(("\\", '"')) or "&amp;" in u:
        return ""
    return u


def _wid_hei(url: str) -> tuple:
    w = re.search(r"[?&]wid=(\d+)", url or "")
    h = re.search(r"[?&]hei=(\d+)", url or "")
    return (int(w.group(1)) if w else 0, int(h.group(1)) if h else 0)


def classify_media_asset(url: str, selected_model: str = "", selected_finish: str = "") -> dict:
    """Classify one media URL and match it to the selection. Returns class + model/finish match + reject reasons.
    A finish/storage-select render is a GALLERY render; a small swatch is a SWATCH (never a primary packshot)."""
    from apple_catalog import apple_generation
    u = (url or "").lower()
    reasons = []
    if any(t in u for t in _MEDIA_REJECT_TOKENS):
        reasons.append("compare/carrier/trade-in/payment/support/feature/logo asset")
    if any(a in u for a in _ACCESSORY):
        reasons.append("accessory/watch/ipad/airpods asset")
    if not is_official_host(u):
        reasons.append("non-official host")
    gen = apple_generation(selected_model)
    model_match = bool(gen and (f"iphone-{gen}" in u or f"iphone{gen}" in u))
    finish_match = bool(selected_finish and normalize_finish(selected_finish) in re.sub(r"[^a-z0-9]", "", u))
    wid, hei = _wid_hei(url)
    if "-front" in u:
        klass = "FRONT"
    elif "-back" in u:
        klass = "BACK"
    elif "front-back" in u or "frontback" in u:
        klass = "COMPOSITION"
    elif "hero" in u:
        klass = "HERO"
    elif ("finish-select" in u or "storage-select" in u or "gallery" in u):
        klass = "SWATCH" if (0 < max(wid, hei) < 400) else "GALLERY_RENDER"
    elif "feature" in u:
        klass = "FEATURE"
    else:
        klass = "GALLERY"
    return {"candidate_class": klass, "model_match": model_match, "finish_match": finish_match,
            "hint_wid": wid, "hint_hei": hei, "rejection_reasons": reasons}


def extract_media_candidates(image_responses: list, bodies: list, dom_media: dict | None,
                             selected_model: str = "", selected_finish: str = "") -> list:
    """Discover media candidates from: direct image/* responses (EXTENSIONLESS ok), Apple-CDN URLs embedded in bodies,
    and DOM (img/srcset/source/CSS bg). URLs are normalized; each carries its class + match + reject reasons. Final
    acceptance (download + hash + dims + config binding) happens downstream."""
    out = []
    seen = set()

    def add(url, source, ctype=""):
        u = normalize_media_url(url)
        if not u or u in seen or not is_official_host(u):
            return
        seen.add(u)
        cls = classify_media_asset(u, selected_model, selected_finish)
        out.append({"source": source, "asset_url": u, "normalized_asset_url": u, "content_type": ctype, **cls})

    for r in image_responses or []:
        add(r.get("url"), "image_response", r.get("content_type", "image/*"))
    for b in bodies or []:
        for m in _APPLE_CDN_URL.finditer(b.get("body", "") or ""):
            u = m.group(0)
            if re.search(r"\.(png|jpg|jpeg|webp|avif|heic)", u, re.IGNORECASE) or "image" in u.lower():
                add(u, b.get("source_type", "body"))
    dm = dom_media or {}
    for u in dm.get("img", []):
        add(u, "dom_img")
    for ss in dm.get("srcset", []):
        for part in str(ss).split(","):
            add(part.strip().split(" ")[0], "dom_srcset")
    for u in dm.get("sources", []):
        for part in str(u).split(","):
            add(part.strip().split(" ")[0], "dom_source_srcset")
    for u in dm.get("bg", []):
        m = re.search(r'url\((["\']?)(.*?)\1\)', str(u))
        if m:
            add(m.group(2), "dom_css_bg")
    return out


def assemble_capture(responses: list, dom: dict | None, selected_model: str, selected_finish: str = "",
                     selected_storage: str = "", canonical_url: str = "", store_url: str = "") -> dict:
    """Pure end-to-end assembly from captured responses + DOM → the `captured` dict process_capture consumes, plus the
    diagnostic inventories and safe counts. `responses` items: {seq,url,status,resource_type,content_type,method,
    redirected,body}. Image responses carry no body (binary). This is the offline-testable seam (no browser/human)."""
    dom = dom or {}
    dom_sel = extract_dom_selection(dom)
    requested_model = selected_model or dom_sel.get("model") or ""
    sel_finish = selected_finish or dom_sel.get("finish") or ""
    sel_storage = selected_storage or dom_sel.get("storage") or ""

    inventory, all_config, image_responses, bodies = [], [], [], []
    rtype_counts, ctype_counts, rej_counts = {}, {}, {}
    body_ok = body_fail = official_n = 0
    for i, r in enumerate(responses or []):
        seq = r.get("seq", i)
        url, ct, rt = r.get("url", ""), r.get("content_type", ""), r.get("resource_type", "")
        pt = parse_type_for(ct, url)
        rtype_counts[rt] = rtype_counts.get(rt, 0) + 1
        ck = (ct.split(";")[0] or "other").lower()
        ctype_counts[ck] = ctype_counts.get(ck, 0) + 1
        official = is_official_host(url)
        official_n += 1 if official else 0
        body = r.get("body")
        read_attempted = pt in ("JSON", "HTML", "JAVASCRIPT", "TEXT")
        read_ok = read_attempted and body is not None
        body_ok += 1 if read_ok else 0
        body_fail += 1 if (read_attempted and not read_ok) else 0
        cfg_here = extract_config_candidates(body, pt, url, rt) if read_ok else []
        all_config += cfg_here
        if pt == "IMAGE":
            image_responses.append({"url": url, "content_type": ct})
        if read_ok:
            bodies.append({"body": body, "source_type": rt})
        inventory.append(inventory_row(seq, url, r.get("status", 0), rt, ct, r.get("method", "GET"),
                                        r.get("redirected", False), read_attempted, read_ok,
                                        len(body) if body else 0, len(cfg_here), 0))

    # HOTFIX 5: resolve the exact selected variant (Pro vs Pro Max) from selected size + analytics + candidate consensus.
    # The generic 'iPhone 17 Pro' heading is NOT exact identity; the 6.9-inch selection means Pro Max.
    from apple_variant_resolve import extract_analytics_state_from_bodies, resolve_variant
    analytics_state = extract_analytics_state_from_bodies(bodies)
    resolution = resolve_variant(requested_model, dom_sel, analytics_state,
                                 [{"candidate_model": c.get("model"), "candidate_part_number": c.get("part_number"),
                                   "candidate_finish": c.get("finish"), "candidate_storage": c.get("storage")} for c in all_config],
                                 selected_finish=sel_finish, selected_storage=sel_storage)
    sel_model = resolution.get("resolved_model") or requested_model
    if analytics_state:
        sel_finish = sel_finish or analytics_state.get("finish", "")
        sel_storage = sel_storage or analytics_state.get("storage", "")

    scored = [score_config_candidate(c, sel_model, sel_finish, sel_storage, official=True) for c in all_config]
    accepted = [c for c in scored if c["accepted"]]
    for c in scored:
        for rr in c["rejection_reasons"]:
            rej_counts[rr] = rej_counts.get(rr, 0) + 1

    # HOTFIX 3: the persisted identity MUST come from an accepted candidate. If several accepted candidates carry
    # DIFFERENT part numbers/config ids, the selection is ambiguous — never choose arbitrarily.
    distinct_ids = {(c.get("candidate_part_number"), c.get("candidate_config_id")) for c in accepted}
    config_ambiguous = len(distinct_ids) > 1
    accepted_config = None
    if len(distinct_ids) == 1 and accepted:
        best = max(accepted, key=lambda c: c["match_score"])
        accepted_config = {
            "candidate_id": best.get("candidate_id"), "source_url": best.get("source_url"), "path": best.get("path"),
            "score": best.get("match_score"), "part_number": best.get("candidate_part_number"),
            "config_id": best.get("candidate_config_id"), "model": best.get("candidate_model"),
            "finish": best.get("candidate_finish"), "storage": best.get("candidate_storage"),
            "evidence": f"accepted candidate {best.get('candidate_id')} score {best.get('match_score')} "
                        f"finish_match={best.get('finish_match')} storage_match={best.get('storage_match')}",
        }

    media = extract_media_candidates(image_responses, bodies, dom.get("media"), sel_model, sel_finish)

    return {
        "canonical_url": canonical_url, "store_config_url": store_url, "final_url": dom.get("final_url", store_url),
        "accepted_config": accepted_config, "config_ambiguous": config_ambiguous,
        # legacy fields retained but NO LONGER used to bind identity (bind reads accepted_config only)
        "part_number": "", "product_config_id": "", "config_response_url": "", "config_response_body": "",
        "media_manifest_url": "", "media_manifest_body": "",
        "image_urls": [m["asset_url"] for m in media],
        "network_response_count": len(responses or []),
        "configuration_candidate_count": len(accepted),
        "media_candidate_count": len(media),
        "resource_type_counts": rtype_counts, "content_type_counts": ctype_counts,
        "body_read_success_count": body_ok, "body_read_failure_count": body_fail,
        "official_apple_response_count": official_n, "rejection_reason_counts": rej_counts,
        "dom_selection": dom_sel, "selected_model": sel_model, "requested_model": requested_model,
        "selected_finish": sel_finish, "selected_storage": sel_storage,
        "resolved_variant": resolution, "analytics_selection_state": analytics_state,
        "_inventory": inventory, "_config_candidates": scored, "_media_candidates": media,
    }


def extract_dom_selection(dom: dict | None) -> dict:
    """Establish the user's SELECTED model / finish / storage from safe DOM signals (checked/aria-selected controls,
    data-autom labels, headings). DOM text ALONE never confirms exact identity — it only guides candidate scoring."""
    from apple_variant_resolve import normalize_size
    dom = dom or {}
    out = {"model": "", "finish": "", "storage": "", "device_size": "", "selected_variant_label": "",
           "variant_source": "", "from_dom": True}
    heading = dom.get("heading", "") or ""
    m = re.search(r"iPhone\s*(?:\d{1,2}e?|Air)(?:\s*(?:Pro\s*Max|Pro|Plus|mini))?", heading, re.IGNORECASE)
    if m:
        out["model"] = re.sub(r"\s+", " ", m.group(0)).strip()   # generic family heading — NOT exact variant identity
    for ctrl in dom.get("selected", []):
        label = (ctrl.get("label") or ctrl.get("value") or ctrl.get("data_autom") or "").strip()
        autom = (ctrl.get("data_autom") or ctrl.get("data_testid") or "").lower()
        if not label:
            continue
        # FIX 1: selected display size / device option -> the true Pro vs Pro Max signal
        if not out["device_size"] and ("size" in autom or "screensize" in autom or "dimensionscreensize" in autom or re.search(r"\d[._\-]?\d\s*-?\s*inch", label, re.IGNORECASE)):
            sz = normalize_size(label)
            if sz:
                out["device_size"] = sz
                out["variant_source"] = "DOM_SELECTED_SIZE"
        if not out["selected_variant_label"] and re.search(r"pro\s*max|\bpro\b", label, re.IGNORECASE) and "iphone" in label.lower():
            out["selected_variant_label"] = re.sub(r"\s+", " ", label).strip()
            out["variant_source"] = "DOM_SELECTED_VARIANT_LABEL"
        if ("finish" in autom or "color" in autom or "dimensioncolor" in autom) and not out["finish"]:
            out["finish"] = label
        elif ("capacity" in autom or "storage" in autom or "dimensioncapacity" in autom) and not out["storage"]:
            out["storage"] = label
        elif re.search(r"\d+\s*(gb|tb)", label, re.IGNORECASE) and not out["storage"]:
            out["storage"] = re.search(r"\d+\s*(?:gb|tb)", label, re.IGNORECASE).group(0)
    return out
