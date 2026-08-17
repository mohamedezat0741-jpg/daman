"""GMC Global Collector V2 — hardening tests (offline; no network, no Dev DB). Non-vacuous fixtures represent a
category listing, an exact PDP, a shared compare asset, variant mismatches, and duplicates across sessions. Real
PNG/WebP bytes are generated with PIL as fixtures (not fabricated official data)."""
import csv
import glob
import io
import os
import sys
import json
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from collector_core import (
    DeviceInput, CollectionStatus, ImageStatus, IdentityStatus, IdentityMatchStrength, CollectionMode,
    ACCEPTING_STRENGTHS, WEAK_STRENGTHS, CollectContext, BrowseResult, FetchResult, sha256_hex,
)
from identity import identity_match_strength, resolve_identity, variant_signature
from image_validator import ImageCandidate, classify_image
from image_store import detect_format, save_accepted_image
from download import is_valid_image_bytes, make_downloader
from persistent_index import load_persistent_image_index
from reconciliation import append_attempt, reconcile_all, current_records
from collection_engine import collect_device
from brands.samsung import ADAPTER as SAMSUNG
from brands.apple import ADAPTER as APPLE
from brands.xiaomi import ADAPTER as XIAOMI


def strip_py(src: str) -> str:
    """Remove docstrings + # comments so a source guard scans CODE only (a comment saying 'no captcha' is not a bypass)."""
    import re as _re
    src = _re.sub(r'"""[\s\S]*?"""', " ", src)
    src = _re.sub(r"'''[\s\S]*?'''", " ", src)
    return "\n".join(line.split("#", 1)[0] for line in src.splitlines())


def code_files():
    return glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "brands", "*.py"))


def png(w=400, h=420, color=(9, 18, 27)) -> bytes:
    from PIL import Image
    buf = io.BytesIO(); Image.new("RGB", (w, h), color).save(buf, format="PNG"); return buf.getvalue()


def webp(w=400, h=420, color=(3, 5, 7)) -> bytes:
    from PIL import Image
    buf = io.BytesIO(); Image.new("RGB", (w, h), color).save(buf, format="WEBP"); return buf.getvalue()


def strength(model, asset, sku="", mc=""):
    return identity_match_strength(model, asset, sku, mc)[0]


def img(model, url, data=None, mc="", **kw):
    return classify_image(ImageCandidate(url, "asset", data), model, resolved_model_code=mc, **kw)


class TestExactVariant(unittest.TestCase):
    def test_01_iphone17_rejected_for_17pro(self):
        s = strength("iPhone 17 Pro", "https://apple.com/v/iphone-17/g/images/hero.png")
        self.assertIn(s, WEAK_STRENGTHS)                          # numeric-only, not accepted
        self.assertNotIn(s, ACCEPTING_STRENGTHS)

    def test_02_17pro_rejected_for_promax(self):
        s = strength("iPhone 17 Pro Max", "https://apple.com/v/iphone-17-pro/g/x.png")
        self.assertEqual(s, IdentityMatchStrength.NO_MATCH)

    def test_03_shared_compare_asset_is_review(self):
        e = img("iPhone 17 Pro Max", "https://apple.com/v/iphone/compare/al/images/overview/co.png", png())
        self.assertEqual(e.image_status, ImageStatus.WEAK_MATCH_REVIEW_REQUIRED)

    def test_04_s24_rejected_for_s24fe(self):
        s = strength("Galaxy S24 FE", "https://images.samsung.com/p6pim/galaxy-s24-sm-s921-front.png")
        self.assertNotIn(s, ACCEPTING_STRENGTHS)

    def test_05_a15_4g_isolated_from_5g(self):
        self.assertEqual(strength("Galaxy A15 5G", "https://images.samsung.com/p6pim/galaxy-a15-4g-sm-a155f.png"), IdentityMatchStrength.NO_MATCH)

    def test_06_redmi_note13_isolated_from_pro(self):
        self.assertEqual(strength("Redmi Note 13", "https://i01.appmifile.com/redmi-note-13-pro-front.png"), IdentityMatchStrength.NO_MATCH)

    def test_07_exact_sku_passes(self):
        self.assertEqual(strength("Galaxy A56 5G", "https://images.samsung.com/p6pim/sm-a566bzkgmea-front.png", sku="SM-A566BZKGMEA", mc="SM-A566B"), IdentityMatchStrength.EXACT_SKU)

    def test_08_family_only_not_ready(self):
        e = img("iPhone 17 Pro Max", "https://apple.com/v/iphone/compare/overview.png", png())
        self.assertEqual(e.match_strength, IdentityMatchStrength.FAMILY_ONLY.value)
        self.assertNotIn(e.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))

    def test_09_numeric_only_not_ready(self):
        e = img("iPhone 17 Pro", "https://apple.com/v/iphone-17/g/images/product-render.png", png())
        self.assertEqual(e.match_strength, IdentityMatchStrength.NUMERIC_ONLY.value)
        self.assertNotIn(e.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))


class TestIdentityGate(unittest.TestCase):
    def test_10_category_page_cannot_confirm(self):
        # a generic category/listing URL can never CONFIRM an exact model identity -> image collection stays blocked
        rec = resolve_identity("Galaxy S26 Ultra", product_url="https://www.samsung.com/eg/smartphones/all-smartphones/")
        self.assertFalse(rec.ok_for_images())
        self.assertIn(rec.identity_status, (IdentityStatus.OFFICIAL_FAMILY_ONLY, IdentityStatus.MODEL_NOT_FOUND_OFFICIALLY, IdentityStatus.AMBIGUOUS_OFFICIAL_MATCH))
        # but the exact product URL (galaxy-s26-ultra with the model number) DOES confirm it
        ok = resolve_identity("Galaxy S24 FE", product_url="https://www.samsung.com/eg/smartphones/galaxy-s24-fe/sm-s721bzkgmea/", resolved_model_code="SM-S721B")
        self.assertTrue(ok.ok_for_images())

    def test_11_samsung_resolver_finds_exact_product_url(self):
        html = '<a href="/eg/smartphones/galaxy-a/galaxy-a56-5g-black-256gb-sm-a566bzkgmea/">Galaxy A56 5G</a>'
        dev = DeviceInput("r", "Samsung", "Galaxy A", "Galaxy A56 5G", "galaxy a56 5g", "https://www.samsung.com/eg/smartphones/all-smartphones/", "P1")
        info = SAMSUNG.extract_identity(html, "https://www.samsung.com/eg/smartphones/galaxy-a/", dev)
        self.assertIn("galaxy-a56-5g", info.get("product_url", ""))
        self.assertEqual(info.get("sku"), "SM-A566BZKGMEA")
        self.assertEqual(info.get("model_code"), "SM-A566B")

    def test_12_samsung_modelcode_p6pim_binding(self):
        self.assertEqual(strength("Galaxy A56 5G", "https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a566bzkgmea-front.png", mc="SM-A566B"), IdentityMatchStrength.EXACT_MODEL_CODE)


class TestPersistentDedup(unittest.TestCase):
    def _seed_prior_evidence(self, d, data):
        sha = sha256_hex(data)
        from PIL import Image
        import imagehash
        with Image.open(io.BytesIO(data)) as im:
            ph = str(imagehash.phash(im.convert("RGB")))
        with open(os.path.join(d, "image_evidence.csv"), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(["catalog_row_id", "commercial_model", "image_status", "source_url", "collection_method", "image_sha256", "perceptual_hash", "width", "height", "model_match_evidence", "duplicate_cluster", "local_path", "reject_reason"])
            w.writerow(["PRIOR1", "Galaxy A56 5G", "EXACT_OFFICIAL_PACKSHOT", "u", "x", sha, ph, 400, 420, "", "", "", ""])
        return sha, ph

    def test_13_persistent_sha_duplicate_across_runs(self):
        with tempfile.TemporaryDirectory() as d:
            data = png(410, 430, (1, 2, 3))
            sha, ph = self._seed_prior_evidence(d, data)
            idx = load_persistent_image_index(d)
            self.assertEqual(idx["sha"].get(sha), "PRIOR1")
            e = img("Galaxy A36 5G", "https://images.samsung.com/p6pim/galaxy-a36-sm-a366b-product.png", data, mc="SM-A366B", seen_sha=dict(idx["sha"]), seen_phash=dict(idx["phash"]), this_device_id="NEW2")
            self.assertEqual(e.image_status, ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED)
            self.assertEqual(e.duplicate_cluster, "PRIOR1")

    def test_14_persistent_phash_duplicate_across_runs(self):
        with tempfile.TemporaryDirectory() as d:
            data = png(410, 430, (4, 5, 6))
            sha, ph = self._seed_prior_evidence(d, data)
            idx = load_persistent_image_index(d)
            seen_sha = {}   # force phash path (different sha)
            e = img("Galaxy A36 5G", "https://images.samsung.com/p6pim/galaxy-a36-sm-a366b-product.png", data, mc="SM-A366B", seen_sha=seen_sha, seen_phash=dict(idx["phash"]), this_device_id="NEW3")
            self.assertEqual(e.image_status, ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED)


class TestReconciliation(unittest.TestCase):
    def _rec(self, rid, status, model="M"):
        return {"catalog_row_id": rid, "brand": "Samsung", "commercial_model": model, "collection_status": status, "images": [], "fields": []}

    def test_15_resume_preserves_prior_records(self):
        with tempfile.TemporaryDirectory() as d:
            append_attempt(d, self._rec("R1", "collected"), "t1")
            append_attempt(d, self._rec("R2", "missing"), "t1")
            reconcile_all(d)
            append_attempt(d, self._rec("R3", "collected"), "t2")   # a later "resumed" run adds a new device
            rep = reconcile_all(d)
            ids = {r["catalog_row_id"] for r in current_records(d)}
            self.assertEqual(ids, {"R1", "R2", "R3"})               # prior records preserved
            self.assertEqual(rep["current_devices"], 3)

    def test_16_retry_replaces_without_duplicate_rows(self):
        with tempfile.TemporaryDirectory() as d:
            append_attempt(d, self._rec("R1", "blocked"), "t1")
            append_attempt(d, self._rec("R1", "collected"), "t2")   # retry of the SAME device
            reconcile_all(d)
            recs = current_records(d)
            self.assertEqual(len(recs), 1)                          # no duplicate row
            self.assertEqual(recs[0]["collection_status"], "collected")  # latest wins

    def test_17_excel_count_equals_reconciled(self):
        with tempfile.TemporaryDirectory() as d:
            for i in range(5):
                append_attempt(d, self._rec(f"R{i}", "collected", f"Model {i}"), "t1")
            append_attempt(d, self._rec("R0", "missing", "Model 0"), "t2")   # supersede R0
            reconcile_all(d)
            from collector_core import DeviceRecord
            from excel_exporter import export
            reconciled = [DeviceRecord.from_json(x) for x in current_records(d)]
            out = os.path.join(d, "b.xlsx")
            export(reconciled, out)
            import openpyxl
            wb = openpyxl.load_workbook(out); ws = wb["Device_Master"]
            rows = sum(1 for _ in ws.iter_rows(min_row=2, values_only=True))
            wb.close()
            self.assertEqual(rows, len(reconciled))
            self.assertEqual(len(reconciled), 5)


class TestImageStorage(unittest.TestCase):
    def test_18_real_extension_detection(self):
        self.assertEqual(detect_format(png())[0], "png")
        self.assertEqual(detect_format(webp())[0], "webp")

    def test_19_webp_original_plus_png_derivative(self):
        with tempfile.TemporaryDirectory() as d:
            data = webp(300, 320)
            ev = img("Galaxy A56 5G", "https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-product.webp", data, mc="SM-A566B", seen_sha={}, seen_phash={}, this_device_id="R")
            saved = save_accepted_image(d, "R", ev, data)
            self.assertTrue(saved["original_path"].endswith(".webp"))
            self.assertTrue(saved["excel_path"].endswith(".png"))
            self.assertTrue(os.path.exists(saved["original_path"]) and os.path.exists(saved["excel_path"]))
            self.assertEqual(saved["derived_from_sha256"], ev.image_sha256)

    def test_20_saved_file_hash_equals_evidence(self):
        with tempfile.TemporaryDirectory() as d:
            data = png(300, 340)
            ev = img("Galaxy A56 5G", "https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-product.png", data, mc="SM-A566B", seen_sha={}, seen_phash={}, this_device_id="R")
            saved = save_accepted_image(d, "R", ev, data)
            with open(saved["original_path"], "rb") as f:
                self.assertEqual(sha256_hex(f.read()), ev.image_sha256)


class TestDownload(unittest.TestCase):
    def test_21_browser_context_download(self):
        data = png()
        dl = make_downloader(browser_request=lambda u: (data, "image/png"))
        self.assertEqual(dl("https://cdn/x.png"), data)

    def test_22_html_body_rejected_as_image(self):
        self.assertFalse(is_valid_image_bytes(b"<!doctype html><html><body>403 Forbidden</body></html>" * 40, "text/html"))
        self.assertFalse(is_valid_image_bytes(b"<html>not an image</html>" * 100, "image/png"))  # content-type lies
        self.assertTrue(is_valid_image_bytes(png(), "image/png"))


class TestModesAndGovernance(unittest.TestCase):
    def test_23_supervised_mode_no_bypass(self):
        self.assertIn(CollectionMode.USER_SUPERVISED_BROWSER, XIAOMI.supported_modes)
        # no bypass MECHANISMS in the CODE (comments that say "no captcha/stealth" are fine)
        forbidden = ("2captcha", "anticaptcha", "solve_captcha", "captcha_solver", "proxy_rotation", "rotate_proxy",
                     "stealth", "undetected", "puppeteer_stealth", "playwright_stealth")
        for path in code_files():
            with open(path, encoding="utf-8") as f:
                code = strip_py(f.read()).lower()
            for w in forbidden:
                self.assertNotIn(w, code, f"{os.path.basename(path)} must not use bypass mechanism {w}")

    def _ctx(self, image_urls, data, html="<html>ok</html>"):
        return CollectContext(
            http_get=lambda u: FetchResult(u, 200, html, ok=True),
            browse=lambda u: BrowseResult(u, ok=True, html=html, image_urls=image_urls),
            download=lambda u: data,
        )

    def test_24_no_auto_human_approvals(self):
        dev = DeviceInput("row1", "Samsung", "Galaxy A", "Galaxy A56 5G", "galaxy a56 5g", "https://www.samsung.com/eg/smartphones/all-smartphones/", "P1")
        html = '<a href="/eg/smartphones/galaxy-a/galaxy-a56-5g-black-256gb-sm-a566bzkgmea/">A56</a>'
        ctx = self._ctx(["https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a566bzkgmea/gallery/eg-galaxy-a56-5g-sm-a566b-front.png"], png(), html=html)
        rec = collect_device(SAMSUNG, dev, ctx, {}, {})
        self.assertEqual(rec.collection_status, CollectionStatus.COLLECTED)
        self.assertTrue(rec.is_ready_candidate())
        for flag in (rec.human_identity_approved, rec.human_fields_approved, rec.human_import_approved, rec.production_db_approved):
            self.assertFalse(flag)

    def test_25_no_db_or_business_writes(self):
        forbidden = ("sqlite3", "DatabaseSync", "INSERT INTO", "UPDATE ", "DELETE FROM", "createProduct", "adjustStock", "updatePrice", "createSale", "cashbox", "daman-pos.db")
        for path in code_files():
            with open(path, encoding="utf-8") as f:
                code = strip_py(f.read())
            for w in forbidden:
                self.assertNotIn(w, code, f"{os.path.basename(path)} must not contain {w}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
