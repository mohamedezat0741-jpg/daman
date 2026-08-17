"""DAMAN V7.0 — read-only bulk adapter for mobizil.com (Arabic device technical-reference site).

Classification: TIER_2_TRUSTED_REPAIR_REFERENCE (never Tier 1 / never manufacturer). Read-only: GET only, rate-limited,
cached HTML, no login / forms / cart / purchase / account. Extracts ONLY visible factual spec fields; NEVER infers
front-glass dimensions, camera-island/button geometry, connector/pin/pinout/flex, or any accessory/display-module
compatibility. Keeps the raw extracted Arabic value alongside the normalized value; stores the source URL per row.

Usage: import and call collect(targets, cache_dir, sleep=1.5). Each target is a canonical device dict
({brand, commercial_model, ...}). Returns {rows, specs, failures, urls_visited}.
"""
from __future__ import annotations

import os
import re
import time
import urllib.error
import urllib.request

from v70 import measurement_units as U

UA = "Mozilla/5.0 (DAMAN-POS research adapter; read-only; contact: catalog-research)"
BASE = "https://mobizil.com/"
SOURCE_TIER = "TIER_2_TRUSTED_REPAIR_REFERENCE"


# ---------------- URL construction (targeted to canonical identities) ----------------
def _slug(model: str) -> str:
    s = (model or "").lower().replace("+", " plus ")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


def source_id_from_url(url: str) -> str:
    """Derive a UNIQUE source_id from the page slug. Deriving it from brand+model would collapse Pro vs Pro+ (the '+'
    is lost when slugifying), so the per-page slug (which encodes 'plus') is the safe identity for the source."""
    slug = url.rstrip("/").split("/")[-1]
    return re.sub(r"[^a-z0-9]+", "_", slug.lower()).strip("_") + "_mobizil"


def candidate_urls(brand: str, model: str) -> list:
    base = _slug(model)
    cands = [f"{BASE}{base}-specs/"]
    if brand.lower() == "redmi":                       # mobizil files many Redmi pages under xiaomi-redmi-*
        cands.append(f"{BASE}xiaomi-{base}-specs/")
    if brand.lower() == "poco":
        cands.append(f"{BASE}xiaomi-{base}-specs/")
    return list(dict.fromkeys(cands))


# ---------------- read-only fetch (cache + rate limit + failure isolation) ----------------
def fetch(url: str, cache_dir: str, sleep: float = 1.5) -> tuple[int, str]:
    os.makedirs(cache_dir, exist_ok=True)
    cache = os.path.join(cache_dir, re.sub(r"[^a-z0-9]+", "_", url.lower()).strip("_")[:120] + ".html")
    if os.path.exists(cache):
        return 200, open(cache, encoding="utf-8").read()
    time.sleep(sleep)                                   # politeness / rate limit before each live request
    req = urllib.request.Request(url, headers={"User-Agent": UA}, method="GET")
    try:
        r = urllib.request.urlopen(req, timeout=25)
        html = r.read().decode("utf-8", "ignore")
        open(cache, "w", encoding="utf-8").write(html)
        return r.status, html
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception as e:                              # noqa: BLE001 — isolate any network failure
        return -1, f"{type(e).__name__}: {str(e)[:120]}"


# ---------------- Arabic spec parsing (visible factual fields only) ----------------
def _plain(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html))


def _after(txt: str, label: str, pattern: str):
    m = re.search(re.escape(label) + r"\s*[:：]?\s*" + pattern, txt)
    return m.group(1).strip() if m else None


def parse_specs(html: str) -> dict:
    """Return {field: {raw, value}} for visible spec fields. Missing fields are simply absent (never fabricated)."""
    t = _plain(html)
    out = {}

    def put(field, raw, value):
        if raw and value not in (None, "", []):
            out[field] = {"raw": raw.strip()[:120], "value": value}

    dim = re.search(r"الأبعاد\s*[:：]?\s*([\d.]+)\s*[x×]\s*([\d.]+)\s*[x×]\s*([\d.]+)\s*ملم", t)
    if dim:
        put("body_height_mm", dim.group(0), U.parse_length_mm(dim.group(1)))
        put("body_width_mm", dim.group(0), U.parse_length_mm(dim.group(2)))
        put("body_thickness_mm", dim.group(0), U.parse_length_mm(dim.group(3)))
    w = re.search(r"الوزن\s*[|:：]?\s*([\d.]+)\s*(?:جرام|جم|غرام)", t)
    if w:
        put("body_weight_g", w.group(0), U.parse_mass_g(w.group(1)))
    b = re.search(r"البطارية\s*[:：|]?\s*([\d.]+)\s*(?:مللي ?أمبير|مللى ?أمبير|mah)", t, re.I)
    if b:
        put("battery_mah", b.group(0), float(b.group(1)))
    sz = re.search(r"المقاس\s*[|:：]?\s*([\d.]+)\s*بوصة", t)
    if sz:
        put("display_size_inch", sz.group(0), U.parse_inches(sz.group(1)))
    res = re.search(r"الدقة\s*[|:：]?\s*([\d]+\s*[x×]\s*[\d]+)\s*بكسل", t)
    if res:
        put("resolution", res.group(0), re.sub(r"\s*", "", res.group(1)).replace("×", "x"))
    chip = re.search(r"المعالج\s*[:：|]?\s*(.{3,80}?)(?:\||تكنولوجيا|التخزين|نظام|$)", t)
    if chip:
        put("chipset", chip.group(0), re.sub(r"\s+", " ", chip.group(1)).strip(" .-"))
    osx = re.search(r"نظام التشغيل\s*[:：|]?\s*(.{3,40}?)(?:\||البطارية|$)", t)
    if osx:
        put("operating_system", osx.group(0), re.sub(r"\s+", " ", osx.group(1)).strip(" .-"))
    ram = re.search(r"الرامات\s*[|:：]?\s*(.{1,40}?)(?:\||المساحة|$)", t)
    if ram:
        put("ram_options", ram.group(0), re.sub(r"\s+", " ", ram.group(1)).strip(" .-"))
    st = re.search(r"(?:المساحة الداخلية|التخزين\s*/?\s*الرام|المساحة)\s*[|:：]?\s*(.{1,40}?)(?:\||مدخل|$)", t)
    if st:
        put("storage_options", st.group(0), re.sub(r"\s+", " ", st.group(1)).strip(" .-"))
    chg = re.search(r"الشحن السريع بقوة\s*([\d.]+)\s*واط", t)
    if chg:
        put("charging_power_w", chg.group(0), float(chg.group(1)))
    if re.search(r"منفذ الـ?\s*USB\s*من نوع\s*Type-?C", t, re.I) or "Type-C" in t or "USB-C" in t:
        put("charging_port_type", "USB Type-C", "USB Type-C")
    rc = re.search(r"الكاميرا\s*[:：|]?\s*(?:خلفية\s*)?(.{3,60}?)(?:/|امامية|الشاشة|$)", t)
    if rc:
        put("rear_camera_summary", rc.group(0), re.sub(r"\s+", " ", rc.group(1)).strip(" .-"))
    fc = re.search(r"امامية\s*([\d.]+\s*م\.?ب\.?)", t)
    if fc:
        put("front_camera_summary", fc.group(0), re.sub(r"\s+", " ", fc.group(1)).strip())
    # punch-hole vs notch (visible display description only; NOT front-glass geometry)
    if "ثقب صغير" in t or "ثقب" in t:
        put("punch_hole_type", "ثقب صغير", "punch_hole")
    elif "نوتش" in t:
        put("notch_type", "نوتش", "notch")
    dt = re.search(r"الشاشة\s*[:：|]?\s*[^|]*?(AMOLED|OLED|IPS|LCD|Super AMOLED|Dynamic AMOLED)", t, re.I)
    if dt:
        put("display_type", dt.group(0)[:80], dt.group(1))
    return out


def page_title(html: str) -> str:
    m = re.search(r"<title>(.*?)</title>", html, re.S)
    return re.sub(r"\s+", " ", m.group(1)).strip() if m else ""
