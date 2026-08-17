"""GMC Global Official Mobile Catalog Collector — CLI orchestrator.

Reads the real Master Catalog row-by-row, runs each device through its brand adapter with fail-closed validation,
checkpoints after every device (resume / retry-failed), and writes the batch outputs + Excel. A single device failure
never aborts the run. NO Dev DB, NO products/stock/price/POS, NO auto-approval. Outputs live under a gitignored dir.

  python global_collector.py --input <xlsx> --out <dir> --brand Samsung --limit 10 --headed
  python global_collector.py --resume | --retry-failed | --images-only | --specs-only | --priority P1
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collector_core import AdapterRegistry, CollectContext, DeviceInput, DeviceRecord, FetchResult, BrowseResult, CollectionStatus, CollectionMode
from collection_engine import collect_device
from checkpoint_manager import CheckpointManager
from evidence_writer import EvidenceWriter
from persistent_index import load_persistent_image_index
from reconciliation import append_attempt, reconcile_all, current_records
from image_store import save_accepted_image
from download import make_downloader
from brands.samsung import ADAPTER as SAMSUNG
from brands.apple import ADAPTER as APPLE
from brands.xiaomi import ADAPTER as XIAOMI

FIXED_ISO = "2026-07-22T00:00:00.000Z"   # deterministic stamp (no wall-clock dependence in outputs)

DEFAULT_INPUT = "data/mobile-catalog-research/inputs/DAMAN_Master_Mobile_Catalog_Professional_V2.xlsx"
DEFAULT_OUT = "data/mobile-catalog-research/global-batch-1"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"


def build_registry() -> AdapterRegistry:
    reg = AdapterRegistry()
    for a in (SAMSUNG, APPLE, XIAOMI):
        reg.register(a)
    return reg


def read_catalog(path: str) -> list[DeviceInput]:
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["Catalog_Professional"]
    rows = list(ws.iter_rows(min_row=3, values_only=True))
    wb.close()
    header = [str(c).strip() if c is not None else "" for c in rows[0]]
    idx = {h: i for i, h in enumerate(header)}
    def g(r, key):
        i = idx.get(key)
        return "" if i is None or i >= len(r) or r[i] is None else str(r[i]).strip()
    out: list[DeviceInput] = []
    for r in rows[1:]:
        if not r or not r[0]:
            continue
        out.append(DeviceInput(
            catalog_row_id=g(r, "catalog_row_id"), brand=g(r, "brand"), series=g(r, "series"),
            commercial_model=g(r, "commercial_model"), normalized_model=g(r, "normalized_model"),
            official_source_url=g(r, "official_source_url"), priority=g(r, "priority"),
            device_type=g(r, "device_type"), network_generation=g(r, "network_generation"),
            form_factor=g(r, "form_factor"), region=g(r, "region"), model_family_code=g(r, "model_family_code"),
            image_official_url=g(r, "image_official_url"), image_status_input=g(r, "image_status"),
        ))  # governance flags default False and are never read as True
    return out


def http_get(url: str) -> FetchResult:
    import requests
    try:
        r = requests.get(url, headers={"User-Agent": UA, "Accept-Language": "en"}, timeout=15)
        blocked = r.status_code in (401, 403, 429) or (r.status_code == 200 and ("captcha" in r.text.lower() or "are you a robot" in r.text.lower()))
        return FetchResult(url=url, status=r.status_code, text=r.text if r.ok else "", ok=r.ok and not blocked, blocked=blocked)
    except Exception:
        return FetchResult(url=url, status=0, ok=False, blocked=False)


class BrowserSession:
    """Playwright chromium session capturing image network responses + DOM gallery assets, over a SHARED context so
    image downloads carry the page's cookies/UA. Falls back to HTTP-only if the browser is unavailable. No stealth,
    no proxy rotation, no CAPTCHA handling — supervised mode just waits longer for a human to open/consent."""
    def __init__(self, headless: bool = True, supervised: bool = False):
        self.headless = headless
        self.supervised = supervised
        self._pw = None
        self._browser = None
        self._ctx = None
        self._cache: dict[str, BrowseResult] = {}   # memoize heavy listing pages across devices in the session

    def __enter__(self):
        try:
            from playwright.sync_api import sync_playwright
            self._pw = sync_playwright().start()
            self._browser = self._pw.chromium.launch(headless=self.headless)
            self._ctx = self._browser.new_context(user_agent=UA, locale="en-US")
        except Exception as e:
            sys.stderr.write(f"[browser] unavailable, HTTP-only mode: {e}\n")
            self._browser = None
        return self

    def __exit__(self, *a):
        try:
            if self._ctx:
                self._ctx.close()
            if self._browser:
                self._browser.close()
            if self._pw:
                self._pw.stop()
        except Exception:
            pass

    def browse(self, url: str) -> BrowseResult:
        if url in self._cache:
            return self._cache[url]
        if not self._ctx:
            fr = http_get(url)
            res = BrowseResult(url=url, ok=fr.ok, html=fr.text, image_urls=[], blocked=fr.blocked)
            self._cache[url] = res
            return res
        page = self._ctx.new_page()
        images: list[str] = []
        page.on("response", lambda resp: images.append(resp.url) if resp.headers.get("content-type", "").startswith("image/") else None)
        blocked, html = False, ""
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=30000)
            if resp and resp.status in (401, 403, 429):
                blocked = True
            page.wait_for_timeout(20000 if self.supervised else 2500)   # supervised: human opens/consents; we only read
            # trigger lazy-loaded product grid + gallery assets (no interaction with the site's logic — just scrolling)
            try:
                for y in (1200, 3000, 6000, 9000):
                    page.evaluate(f"window.scrollTo(0, {y})")
                    page.wait_for_timeout(500)
            except Exception:
                pass
            page.wait_for_timeout(500)
            html = page.content()
            for src in page.eval_on_selector_all("img", "els => els.map(e => e.currentSrc || e.src).filter(Boolean)") or []:
                images.append(src)
        except Exception:
            html = ""
        finally:
            page.close()
        res = BrowseResult(url=url, ok=bool(html) and not blocked, html=html, image_urls=list(dict.fromkeys(images)), blocked=blocked)
        self._cache[url] = res
        return res

    def browser_request(self, url: str):
        """Fetch bytes via the SAME browser context (cookie/referer-bound). Returns (bytes|None, content_type|None)."""
        if not self._ctx:
            return (None, None)
        try:
            resp = self._ctx.request.get(url, timeout=20000)
            if resp.ok:
                return (resp.body(), resp.headers.get("content-type"))
        except Exception:
            return (None, None)
        return (None, None)


def run(args) -> int:
    reg = build_registry()
    devices = read_catalog(args.input)
    if args.brand:
        want = args.brand.strip().lower()
        devices = [d for d in devices if d.brand.strip().lower() == want or (want == "xiaomi" and d.brand.strip().lower() in ("xiaomi", "redmi", "poco"))]
    if args.priority:
        devices = [d for d in devices if d.priority.strip().lower() == args.priority.strip().lower()]
    if args.models:
        wants = [m.strip().lower() for m in args.models.split(",") if m.strip()]
        devices = [d for d in devices if d.commercial_model.strip().lower() in wants]
    if args.limit:
        devices = devices[: args.limit]

    out_dir = args.out
    os.makedirs(out_dir, exist_ok=True)
    ckpt = CheckpointManager(os.path.join(out_dir, "checkpoints"))
    writer = EvidenceWriter(out_dir)
    image_root = os.path.join(out_dir, "official_images")
    # Issue 4: rebuild the accepted-image dedup index from ALL prior evidence so duplicates are caught across sessions.
    idx = load_persistent_image_index(out_dir)
    seen_sha: dict[str, str] = dict(idx["sha"])
    seen_phash: dict[str, str] = dict(idx["phash"])
    review, dups = [], []

    with BrowserSession(headless=args.headless, supervised=args.supervised) as bs:
        download = make_downloader(browser_request=bs.browser_request)
        ctx = CollectContext(http_get=http_get, browse=bs.browse, download=download, images_only=args.images_only, specs_only=args.specs_only)
        for d in devices:
            if ckpt.should_skip(d.catalog_row_id, args.resume, args.retry_failed):
                continue
            adapter = reg.for_brand(d.brand)
            if not adapter:
                ckpt.record(d.catalog_row_id, CollectionStatus.MISSING.value, {"reason": "no adapter"})
                continue
            img_dir = os.path.join(image_root, adapter.brand_key)
            saver = (lambda rid, ev, data, _dir=img_dir: save_accepted_image(_dir, rid, ev, data))
            try:
                rec = collect_device(adapter, d, ctx, seen_sha, seen_phash, image_dir=img_dir, image_saver=saver)
            except Exception as e:  # a single device never aborts the batch
                ckpt.record(d.catalog_row_id, CollectionStatus.BLOCKED.value, {"reason": f"exception: {e}"})
                append_attempt(out_dir, {"catalog_row_id": d.catalog_row_id, "brand": d.brand, "commercial_model": d.commercial_model, "collection_status": "blocked", "reasons": [f"exception: {e}"], "images": [], "fields": []}, FIXED_ISO)
                continue
            writer.write(rec)
            append_attempt(out_dir, rec.to_json(), FIXED_ISO)   # Issue 5: append-only attempt history
            # Phase 4: identity evidence + full asset provenance chain (accepted images only)
            if rec.identity:
                with open(os.path.join(out_dir, "identity_evidence.jsonl"), "a", encoding="utf-8") as f:
                    idj = rec.identity.__dict__.copy(); idj["identity_status"] = rec.identity.identity_status.value if hasattr(rec.identity.identity_status, "value") else rec.identity.identity_status
                    idj["catalog_row_id"] = rec.catalog_row_id; f.write(json.dumps(idj, ensure_ascii=False) + "\n")
            with open(os.path.join(out_dir, "asset_provenance.jsonl"), "a", encoding="utf-8") as f:
                for im in rec.accepted_images():
                    f.write(json.dumps({
                        "catalogRowId": rec.catalog_row_id, "brand": rec.brand, "requestedModel": rec.commercial_model,
                        "resolvedOfficialName": rec.identity.resolved_official_name if rec.identity else "",
                        "resolvedPdpUrl": im.resolved_pdp_url or (rec.identity.resolved_product_url if rec.identity else ""),
                        "resolvedModelCode": rec.identity.resolved_model_code if rec.identity else "", "resolvedSku": rec.identity.resolved_sku if rec.identity else "",
                        "identityEvidenceHash": rec.identity.identity_evidence_hash if rec.identity else "",
                        "assetUrl": im.source_url, "assetDiscoveryMethod": im.asset_discovery_method, "assetManifestRef": im.asset_manifest_ref,
                        "assetResponseContentType": im.content_type, "imageSha256": im.image_sha256, "perceptualHash": im.perceptual_hash,
                        "dimensions": f"{im.width}x{im.height}", "originalPath": im.local_path, "excelDerivativePath": im.excel_path,
                        "exactBindingType": im.match_strength, "duplicateState": im.duplicate_cluster or "unique", "collectedAtIso": FIXED_ISO,
                    }, ensure_ascii=False) + "\n")
            ckpt.record(rec.catalog_row_id, rec.collection_status.value, {"identity": rec.identity_status, "accepted_images": len(rec.accepted_images()), "reasons": rec.reasons[:3]})
            if rec.collection_status == CollectionStatus.REVIEW_REQUIRED:
                review.append({"catalog_row_id": rec.catalog_row_id, "commercial_model": rec.commercial_model, "identity": rec.identity_status, "reasons": rec.reasons})
            for im in rec.images:
                if im.duplicate_cluster:
                    dups.append({"catalog_row_id": rec.catalog_row_id, "source_url": im.source_url, "duplicate_of": im.duplicate_cluster})
            print(f"  {rec.collection_status.value:16} {rec.identity_status:34} {rec.brand:8} {rec.commercial_model} (imgs={len(rec.accepted_images())})")

    # Issue 5: reconcile the whole batch (latest attempt per device) and render outputs from the RECONCILED snapshot.
    recon = reconcile_all(out_dir)
    reconciled = [DeviceRecord.from_json(d) for d in current_records(out_dir)]
    report = {
        "input": args.input, "brand_filter": args.brand, "session_devices": len(reconciled),
        "reconciled": recon,
        "human_approvals": 0, "actual_imports": 0,
        "governance": "research candidates only — all human_*/production_db_approved false; no Dev DB writes",
    }
    with open(os.path.join(out_dir, "collection_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    for name, data in (("review_required.json", review), ("duplicate_image_report.json", dups)):
        with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    try:
        from excel_exporter import export
        export(reconciled, os.path.join(out_dir, "DAMAN_Global_Mobile_Catalog_Batch1.xlsx"), image_root)
    except Exception as e:
        sys.stderr.write(f"[excel] export skipped: {e}\n")

    print("\n=== RECONCILED REPORT ===")
    print(json.dumps(recon, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="GMC Global Official Mobile Catalog Collector")
    p.add_argument("--input", default=DEFAULT_INPUT)
    p.add_argument("--out", default=DEFAULT_OUT)
    p.add_argument("--brand", default="")
    p.add_argument("--priority", default="")
    p.add_argument("--models", default="", help="comma-separated exact commercial_model names to target")
    p.add_argument("--limit", type=int, default=0)
    p.add_argument("--resume", action="store_true")
    p.add_argument("--retry-failed", dest="retry_failed", action="store_true")
    p.add_argument("--images-only", dest="images_only", action="store_true")
    p.add_argument("--specs-only", dest="specs_only", action="store_true")
    p.add_argument("--headed", dest="headless", action="store_false")
    p.add_argument("--headless", dest="headless", action="store_true")
    p.add_argument("--supervised", dest="supervised", action="store_true", help="USER_SUPERVISED_BROWSER: headed + long wait; a human opens/consents, collector only reads assets (no bypass)")
    p.set_defaults(headless=True, supervised=False)
    args = p.parse_args()
    if args.supervised:
        args.headless = False
    return run(args)


if __name__ == "__main__":
    raise SystemExit(main())
