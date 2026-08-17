"""GMC Global Collector — fixture tests (offline; no network, no Dev DB). Real image BYTES are generated with PIL as
test fixtures (legitimate — not fabricated official data). Proves fail-closed image validation, exact SKU/model
binding, lifestyle/camera/mismatch/duplicate rejection, adapter host rules, checkpoint resume/integrity, the
governance invariant (never auto-approved), and that the collector source performs no DB/product/stock/price/POS action.
"""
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
    DeviceInput, DeviceRecord, CollectionStatus, ImageStatus, model_tokens, url_model_match,
    force_research_candidate, CollectContext, BrowseResult, FetchResult,
)
from image_validator import ImageCandidate, classify_image, choose_best
from specification_normalizer import normalize
from checkpoint_manager import CheckpointManager
from collection_engine import collect_device
from brands.samsung import ADAPTER as SAMSUNG
from brands.apple import ADAPTER as APPLE
from brands.xiaomi import ADAPTER as XIAOMI


def png(w=400, h=400, color=(10, 20, 30)) -> bytes:
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, format="PNG")
    return buf.getvalue()


class TestModelBinding(unittest.TestCase):
    def test_exact_sku_and_model_tokens(self):
        toks = model_tokens("Galaxy A56 5G", "galaxy a56 5g", "SM-A566B")
        self.assertIn("a56", toks)
        self.assertIn("a566b", toks)
        self.assertNotIn("5g", toks)  # network suffix is a stopword, never a binding token

    def test_url_model_match_requires_numeric_token(self):
        toks = model_tokens("Galaxy A56 5G", "galaxy a56 5g", "SM-A566B")
        ok, _ = url_model_match("https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-front.jpg", toks)
        self.assertTrue(ok)
        bad, _ = url_model_match("https://images.samsung.com/p6pim/galaxy-hero-banner.jpg", toks)
        self.assertFalse(bad)  # no model number in asset -> no bind

    def test_family_only_never_binds(self):
        ok, _ = url_model_match("https://images.samsung.com/galaxy/overview.jpg", ["galaxy"])
        self.assertFalse(ok)


class TestImageValidator(unittest.TestCase):
    def setUp(self):
        self.model = "Galaxy A56 5G"
        self.mc = "SM-A566B"

    def _c(self, url, data, **kw):
        return classify_image(ImageCandidate(url, "browser_asset", data), self.model, resolved_model_code=self.mc, **kw)

    def test_exact_official_packshot_accepted(self):
        ev = self._c("https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-front-packshot.png", png(), seen_sha={}, seen_phash={}, this_device_id="row1")
        self.assertEqual(ev.image_status, ImageStatus.EXACT_OFFICIAL_PACKSHOT)
        self.assertIsNotNone(ev.image_sha256)
        self.assertEqual((ev.width, ev.height), (400, 400))

    def test_lifestyle_rejected(self):
        self.assertEqual(self._c("https://images.samsung.com/p6pim/galaxy-a56-lifestyle-hand.jpg", png()).image_status, ImageStatus.REJECTED_LIFESTYLE_IMAGE)

    def test_camera_sample_rejected(self):
        self.assertEqual(self._c("https://images.samsung.com/p6pim/galaxy-a56-camera-sample.jpg", png()).image_status, ImageStatus.REJECTED_LIFESTYLE_IMAGE)

    def test_wrong_model_rejected(self):
        self.assertEqual(self._c("https://images.samsung.com/p6pim/galaxy-s24-ultra-front.jpg", png()).image_status, ImageStatus.REJECTED_MODEL_MISMATCH)

    def test_banner_aspect_rejected(self):
        self.assertEqual(self._c("https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-product.jpg", png(1200, 300)).image_status, ImageStatus.REJECTED_LIFESTYLE_IMAGE)

    def test_duplicate_image_across_devices_flagged(self):
        seen_sha, seen_ph = {}, {}
        data = png(500, 500, (7, 7, 7))
        a = self._c("https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-product.png", data, seen_sha=seen_sha, seen_phash=seen_ph, this_device_id="rowA")
        self.assertIn(a.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))
        b = classify_image(ImageCandidate("https://images.samsung.com/p6pim/galaxy-a36-sm-a366b-product.png", "x", data), "Galaxy A36 5G", resolved_model_code="SM-A366B", seen_sha=seen_sha, seen_phash=seen_ph, this_device_id="rowB")
        self.assertEqual(b.image_status, ImageStatus.DUPLICATE_IMAGE_REVIEW_REQUIRED)
        self.assertEqual(b.duplicate_cluster, "rowA")

    def test_missing_bytes_not_accepted(self):
        ev = self._c("https://images.samsung.com/p6pim/galaxy-a56-sm-a566b-product.png", None)
        self.assertNotIn(ev.image_status, (ImageStatus.EXACT_OFFICIAL_PACKSHOT, ImageStatus.OFFICIAL_PRODUCT_GALLERY))


class TestAdapters(unittest.TestCase):
    def test_samsung_p6pim_candidate(self):
        self.assertTrue(SAMSUNG.is_official_host("https://images.samsung.com/p6pim/x.jpg"))
        self.assertTrue(SAMSUNG.image_candidate_ok("https://images.samsung.com/p6pim/galaxy-a56-front.jpg"))
        self.assertFalse(SAMSUNG.image_candidate_ok("https://cdn.gsmarena.com/galaxy-a56.jpg"))  # non-official

    def test_apple_official_host_and_slug(self):
        self.assertTrue(APPLE.is_official_host("https://store.storeimages.cdn-apple.com/iphone-14.png"))
        urls = APPLE.target_urls(DeviceInput("r", "Apple", "iPhone", "iPhone 14 Pro", "iphone 14 pro", "", "P1"))
        self.assertTrue(any("iphone-14-pro" in u for u in urls))

    def test_xiaomi_family_covers_redmi_poco(self):
        self.assertTrue(XIAOMI.matches("Xiaomi"))
        self.assertTrue(XIAOMI.matches("Redmi"))
        self.assertTrue(XIAOMI.matches("POCO"))
        self.assertTrue(XIAOMI.is_official_host("https://i01.appmifile.com/product.png"))


class TestNormalizer(unittest.TestCase):
    def test_battery_and_missing(self):
        fe = normalize("battery_mah", "5000 mAh", "https://samsung.com/x")
        self.assertEqual((fe.normalized_value, fe.unit), ("5000", "mAh"))
        self.assertEqual(fe.review_status, "review_required")
        self.assertIsNone(normalize("battery_mah", "", "u"))  # never invents a missing value
        self.assertIsNone(normalize("battery_mah", "N/A", "u"))


class TestCheckpoint(unittest.TestCase):
    def test_resume_and_retry_and_integrity(self):
        with tempfile.TemporaryDirectory() as d:
            cm = CheckpointManager(d)
            cm.record("r1", CollectionStatus.COLLECTED.value)
            cm.record("r2", CollectionStatus.BLOCKED.value)
            self.assertTrue(cm.should_skip("r1", resume=True, retry_failed=False))
            self.assertFalse(cm.should_skip("r3", resume=True, retry_failed=False))   # unseen -> run
            self.assertTrue(cm.should_skip("r1", resume=False, retry_failed=True))    # collected -> skip on retry
            self.assertFalse(cm.should_skip("r2", resume=False, retry_failed=True))   # blocked -> re-run on retry
            cm2 = CheckpointManager(d)  # reload from disk = integrity
            self.assertEqual(cm2.status_of("r2"), CollectionStatus.BLOCKED.value)


class TestGovernanceAndEngine(unittest.TestCase):
    _HTML = '<a href="/eg/smartphones/galaxy-a/galaxy-a56-5g-black-256gb-sm-a566bzkgmea/">A56</a> 5000 mAh 120 Hz'

    def _ctx(self, image_urls, data):
        return CollectContext(
            http_get=lambda u: FetchResult(u, 200, self._HTML, ok=True),
            browse=lambda u: BrowseResult(u, ok=True, html=self._HTML, image_urls=image_urls),
            download=lambda u: data,
        )

    def test_collect_is_research_candidate_only(self):
        dev = DeviceInput("row1", "Samsung", "Galaxy A", "Galaxy A56 5G", "galaxy a56 5g", "https://www.samsung.com/eg/smartphones/all-smartphones/", "P1")
        ctx = self._ctx(["https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a566bzkgmea/gallery/eg-galaxy-a56-5g-sm-a566b-front.png"], png())
        rec = collect_device(SAMSUNG, dev, ctx, {}, {})
        self.assertEqual(rec.collection_status, CollectionStatus.COLLECTED)
        self.assertTrue(rec.is_ready_candidate())
        for flag in (rec.human_identity_approved, rec.human_fields_approved, rec.human_import_approved, rec.production_db_approved):
            self.assertFalse(flag)  # NEVER auto-approved

    def test_force_research_candidate_flags_false(self):
        rec = DeviceRecord("r", "Samsung", "m", "m", CollectionStatus.COLLECTED)
        rec.human_import_approved = True  # simulate accidental set
        force_research_candidate(rec)
        self.assertFalse(rec.human_import_approved)

    def test_no_official_image_is_not_ready(self):
        dev = DeviceInput("row2", "Samsung", "Galaxy A", "Galaxy A56 5G", "galaxy a56 5g", "https://www.samsung.com/eg/smartphones/all-smartphones/", "P1")
        ctx = self._ctx(["https://images.samsung.com/is/image/samsung/p6pim/eg/sm-a566bzkgmea/gallery/lifestyle-hero.jpg"], png())  # lifestyle -> rejected
        rec = collect_device(SAMSUNG, dev, ctx, {}, {})
        self.assertFalse(rec.is_ready_candidate())
        self.assertNotEqual(rec.collection_status, CollectionStatus.COLLECTED)


class TestSourceSafety(unittest.TestCase):
    def test_no_db_or_business_actions_in_source(self):
        forbidden = ("sqlite3", "DatabaseSync", "INSERT INTO", "UPDATE ", "DELETE FROM", "createProduct",
                     "adjustStock", "updateStock", "updatePrice", "createSale", "cashbox", "daman-pos.db")
        for path in glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "brands", "*.py")):
            with open(path, encoding="utf-8") as fh:
                src = fh.read()
            for w in forbidden:
                self.assertNotIn(w, src, f"{os.path.basename(path)} must not contain {w}")

    def test_no_auto_true_human_approval_in_source(self):
        for path in glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "brands", "*.py")):
            with open(path, encoding="utf-8") as fh:
                src = fh.read()
            for w in ("human_identity_approved = True", "human_fields_approved = True", "human_import_approved = True", "production_db_approved = True"):
                self.assertNotIn(w, src, f"{os.path.basename(path)} must never auto-approve")


if __name__ == "__main__":
    unittest.main(verbosity=2)
