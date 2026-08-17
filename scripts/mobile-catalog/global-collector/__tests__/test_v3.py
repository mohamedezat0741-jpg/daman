"""GMC Global Collector V3 — asset-resolution tests (offline; no network, no Dev DB). Non-vacuous fixtures for a
category listing, an exact Samsung PDP href, confirmed-PDP media assets with generic filenames, Apple compare vs
model-specific assets, cross-model duplicates, download-once, save verification, and governance."""
import io
import os
import sys
import glob
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from collector_core import (
    DeviceInput, CollectionStatus, ImageStatus, IdentityMatchStrength, CollectContext, BrowseResult, FetchResult, sha256_hex,
)
from image_validator import ImageCandidate, classify_image
from image_store import save_accepted_image
from collection_engine import collect_device
from brands.samsung import ADAPTER as SAMSUNG


def png(w=500, h=560, color=(11, 22, 33)) -> bytes:
    from PIL import Image
    buf = io.BytesIO(); Image.new("RGB", (w, h), color).save(buf, format="PNG"); return buf.getvalue()


def strip_py(src):
    import re
    src = re.sub(r'"""[\s\S]*?"""', " ", src); src = re.sub(r"'''[\s\S]*?'''", " ", src)
    return "\n".join(l.split("#", 1)[0] for l in src.splitlines())


def code_files():
    return glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "brands", "*.py"))


# a generic-filename asset (no model in the URL) -> only a confirmed-PDP provenance chain can accept it
GENERIC = "https://store.storeimages.cdn-apple.com/as-images/iphone/pdp-product-render-bh930eyjnj0i.png"
PDP = "https://www.apple.com/iphone-16-pro/"


class TestPdpAssetBinding(unittest.TestCase):
    def _c(self, model, url, data=png(), **kw):
        return classify_image(ImageCandidate(url, "asset", data), model, seen_sha={}, seen_phash={}, this_device_id="d", **kw)

    def test_01_confirmed_pdp_asset_accepted_generic_filename(self):
        ev = self._c("iPhone 16 Pro", GENERIC, pdp_asset=True, identity_confirmed=True, discovery_method="pdp_network_response", manifest_ref=PDP, pdp_url=PDP)
        self.assertEqual(ev.match_strength, IdentityMatchStrength.EXACT_CONFIRMED_PDP_ASSET.value)
        self.assertIn(ev.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))

    def test_02_same_asset_rejected_from_category_only(self):
        ev = self._c("iPhone 16 Pro", GENERIC, pdp_asset=False, identity_confirmed=True)
        self.assertEqual(ev.image_status, ImageStatus.WEAK_MATCH_REVIEW_REQUIRED)

    def test_03_pdp_modelcode_mismatch_rejected(self):
        ev = self._c("Galaxy A26 5G", "https://images.samsung.com/p6pim/eg/sm-a366blgvmea/gallery/x.png", resolved_model_code="SM-A266B", pdp_asset=True, identity_confirmed=True, discovery_method="m", manifest_ref="u")
        self.assertEqual(ev.image_status, ImageStatus.REJECTED_MODEL_MISMATCH)   # different SKU number -> never rescued

    def test_04_a56_asset_cannot_satisfy_a55(self):
        ev = self._c("Galaxy A55 5G", "https://images.samsung.com/p6pim/eg/sm-a566bzkgmea/gallery/x.png", resolved_model_code="SM-A556E")
        self.assertEqual(ev.image_status, ImageStatus.REJECTED_MODEL_MISMATCH)

    def test_05_a15_4g_5g_isolation(self):
        ev = self._c("Galaxy A15 5G", "https://images.samsung.com/p6pim/eg/sm-a155fzkgmea/gallery/galaxy-a15-4g.png")
        self.assertEqual(ev.image_status, ImageStatus.REJECTED_MODEL_MISMATCH)

    def test_06_apple_exact_pdp_asset_accepted(self):
        ev = self._c("iPhone 16 Pro", GENERIC, pdp_asset=True, identity_confirmed=True, discovery_method="pdp_network_response", manifest_ref=PDP, pdp_url=PDP)
        self.assertIn(ev.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))

    def test_07_apple_compare_asset_rejected(self):
        ev = self._c("iPhone 16 Pro", "https://apple.com/v/iphone/compare/overview/co.png", pdp_asset=False, identity_confirmed=True)
        self.assertNotIn(ev.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))

    def test_08_apple_pro_asset_rejected_for_promax(self):
        ev = self._c("iPhone 16 Pro Max", "https://store.storeimages.cdn-apple.com/iphone-16-pro-render.png", pdp_asset=True, identity_confirmed=True, discovery_method="m", manifest_ref="u")
        self.assertEqual(ev.image_status, ImageStatus.REJECTED_MODEL_MISMATCH)   # variant conflict, never rescued

    def test_09_generic_filename_needs_pdp_provenance(self):
        with_prov = self._c("iPhone 16 Pro", GENERIC, pdp_asset=True, identity_confirmed=True, discovery_method="m", manifest_ref="u", pdp_url=PDP)
        without = self._c("iPhone 16 Pro", GENERIC, pdp_asset=True, identity_confirmed=True)   # missing discovery/manifest
        self.assertIn(with_prov.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))
        self.assertEqual(without.image_status, ImageStatus.WEAK_MATCH_REVIEW_REQUIRED)

    def test_10_missing_manifest_blocks_pdp_asset(self):
        ev = self._c("iPhone 16 Pro", GENERIC, pdp_asset=True, identity_confirmed=True, discovery_method="pdp_network_response", manifest_ref="")
        self.assertEqual(ev.image_status, ImageStatus.WEAK_MATCH_REVIEW_REQUIRED)

    def test_11_lifestyle_rejected_despite_pdp(self):
        ev = self._c("iPhone 16 Pro", "https://store.storeimages.cdn-apple.com/iphone-16-pro-lifestyle-hand.png", pdp_asset=True, identity_confirmed=True, discovery_method="m", manifest_ref="u")
        self.assertEqual(ev.image_status, ImageStatus.REJECTED_LIFESTYLE_IMAGE)

    def test_12_duplicate_across_models_review(self):
        seen_sha, seen_ph = {}, {}
        data = png(400, 500, (5, 6, 7))
        a = classify_image(ImageCandidate("https://images.samsung.com/p6pim/eg/sm-a266bzijmea/gallery/f.png", "x", data), "Galaxy A26 5G", resolved_sku="SM-A266BZIJMEA", seen_sha=seen_sha, seen_phash=seen_ph, this_device_id="A26")
        self.assertIn(a.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))
        b = classify_image(ImageCandidate("https://images.samsung.com/p6pim/eg/sm-a366blgvmea/gallery/f.png", "x", data), "Galaxy A36 5G", resolved_sku="SM-A366BLGVMEA", seen_sha=seen_sha, seen_phash=seen_ph, this_device_id="A36")
        self.assertEqual(b.image_status, ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED)

    def test_13_same_asset_same_model_not_duplicate(self):
        seen_sha, seen_ph = {}, {}
        data = png(400, 500, (8, 9, 10))
        a = classify_image(ImageCandidate("https://images.samsung.com/p6pim/eg/sm-a266bzijmea/gallery/f.png", "x", data), "Galaxy A26 5G", resolved_sku="SM-A266BZIJMEA", seen_sha=seen_sha, seen_phash=seen_ph, this_device_id="A26")
        b = classify_image(ImageCandidate("https://images.samsung.com/p6pim/eg/sm-a266bzijmea/gallery/f.png", "x", data), "Galaxy A26 5G", resolved_sku="SM-A266BZIJMEA", seen_sha=seen_sha, seen_phash=seen_ph, this_device_id="A26")
        self.assertNotEqual(b.image_status, ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED)


class TestEngineDownloadAndSave(unittest.TestCase):
    _HTML = '<a href="/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzijmea/">A26</a>'

    def _dev(self):
        return DeviceInput("A26", "Samsung", "Galaxy A", "Galaxy A26 5G", "galaxy a26 5g", "https://www.samsung.com/eg/smartphones/all-smartphones/", "P1")

    def test_14_one_download_per_accepted_asset(self):
        counts = {}
        asset = "https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a266bzijmea/gallery/eg-galaxy-a26-5g-sm-a266b-front.png"
        def dl(u):
            counts[u] = counts.get(u, 0) + 1
            return png()
        saves = []
        ctx = CollectContext(http_get=lambda u: FetchResult(u, 200, self._HTML, ok=True),
                             browse=lambda u: BrowseResult(u, ok=True, html=self._HTML, image_urls=[asset]), download=dl)
        rec = collect_device(SAMSUNG, self._dev(), ctx, {}, {}, image_saver=lambda rid, ev, data: (saves.append(data), {"original_path": "o", "excel_path": "e", "content_type": "image/png", "derived_from_sha256": ev.image_sha256})[1])
        self.assertEqual(rec.collection_status, CollectionStatus.COLLECTED)
        self.assertEqual(counts[asset], 1)          # downloaded exactly once (save reused bytes)
        self.assertEqual(len(saves), 1)

    def test_15_16_saved_hash_and_excel_derivative(self):
        with tempfile.TemporaryDirectory() as d:
            data = png(360, 400)
            ev = classify_image(ImageCandidate("https://images.samsung.com/p6pim/eg/sm-a266bzijmea/gallery/f.png", "x", data), "Galaxy A26 5G", resolved_sku="SM-A266BZIJMEA", seen_sha={}, seen_phash={}, this_device_id="A26")
            saved = save_accepted_image(d, "A26", ev, data)
            with open(saved["original_path"], "rb") as f:
                self.assertEqual(sha256_hex(f.read()), ev.image_sha256)   # 15
            self.assertTrue(saved["excel_path"].endswith(".png") and os.path.exists(saved["excel_path"]))  # 16

    def test_17_failed_save_removes_collected(self):
        asset = "https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a266bzijmea/gallery/eg-galaxy-a26-5g-sm-a266b-front.png"
        ctx = CollectContext(http_get=lambda u: FetchResult(u, 200, self._HTML, ok=True),
                             browse=lambda u: BrowseResult(u, ok=True, html=self._HTML, image_urls=[asset]), download=lambda u: png())
        def bad_saver(rid, ev, data):
            raise IOError("disk full")
        rec = collect_device(SAMSUNG, self._dev(), ctx, {}, {}, image_saver=bad_saver)
        self.assertFalse(rec.is_ready_candidate())   # save failure drops ready state
        self.assertNotEqual(rec.collection_status, CollectionStatus.COLLECTED)


class TestReconcileAndGovernance(unittest.TestCase):
    def test_18_19_reconcile_preserves_and_includes(self):
        from reconciliation import append_attempt, reconcile_all, current_records
        with tempfile.TemporaryDirectory() as d:
            append_attempt(d, {"catalog_row_id": "R1", "brand": "Samsung", "commercial_model": "A", "collection_status": "collected", "images": [], "fields": []}, "t1")
            reconcile_all(d)
            append_attempt(d, {"catalog_row_id": "R2", "brand": "Apple", "commercial_model": "B", "collection_status": "missing", "images": [], "fields": []}, "t2")
            reconcile_all(d)
            ids = {r["catalog_row_id"] for r in current_records(d)}
            self.assertEqual(ids, {"R1", "R2"})   # 18 preserved + 19 included

    def test_20_no_auto_approval(self):
        html = '<a href="/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzijmea/">A26</a>'
        asset = "https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a266bzijmea/gallery/eg-galaxy-a26-5g-sm-a266b-front.png"
        ctx = CollectContext(http_get=lambda u: FetchResult(u, 200, html, ok=True), browse=lambda u: BrowseResult(u, ok=True, html=html, image_urls=[asset]), download=lambda u: png())
        rec = collect_device(SAMSUNG, DeviceInput("A26", "Samsung", "Galaxy A", "Galaxy A26 5G", "galaxy a26 5g", "https://www.samsung.com/eg/smartphones/all-smartphones/", "P1"), ctx, {}, {})
        for flag in (rec.human_identity_approved, rec.human_fields_approved, rec.human_import_approved, rec.production_db_approved):
            self.assertFalse(flag)

    def test_21_no_db_or_business_writes(self):
        for path in code_files():
            with open(path, encoding="utf-8") as f:
                code = strip_py(f.read())
            for w in ("sqlite3", "DatabaseSync", "INSERT INTO", "createProduct", "adjustStock", "updatePrice", "createSale", "cashbox"):
                self.assertNotIn(w, code, f"{os.path.basename(path)}: {w}")

    def test_22_xiaomi_supervised_no_bypass(self):
        for path in code_files():
            with open(path, encoding="utf-8") as f:
                code = strip_py(f.read()).lower()
            for w in ("2captcha", "anticaptcha", "solve_captcha", "proxy_rotation", "rotate_proxy", "stealth", "undetected"):
                self.assertNotIn(w, code, f"{os.path.basename(path)}: bypass {w}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
