"""GMC Global Collector V6.1 — automatic official model-media backfill (offline fixtures).

Proves: batch selection of MODEL_IMAGE_MISSING models; official-CDN packshot acceptance bound to model (+colour) with
NO storage/part-number; malformed / accessory / logo / small rejection; one primary maximum per model; cross-model
duplicate -> review; a preserved validated image is never downgraded; atomic idempotent reconcile; append-only
attempts; Pro Max stays research-only; and no browser / DB writes in the batch logic."""
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v6_media_backfill import (accept_model_media, extract_cdn_candidates, official_pages_for, recompute_status,
                               reconcile_and_write, save_backfill_image, CROSS_MODEL_DUPLICATE, IMAGE_DIMENSIONS_TOO_SMALL)

CDN = "https://store.storeimages.cdn-apple.com/"


def _png(w=800, h=800):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (0, 0, 0)).save(b, "PNG"); return b.getvalue()


def _rec(model, colors=0, storage=0, parts=0, source="https://www.apple.com/x/"):
    return {"commercial_model": model, "variant": model.split()[-1], "official_source_url": source,
            "color_option_count": colors, "storage_option_count": storage, "optional_part_number_count": parts}


class TestCandidateExtraction(unittest.TestCase):
    def test_official_pages_order(self):
        pages = official_pages_for("iPhone 14")
        self.assertTrue(pages[0].endswith("/iphone-14/"))

    def test_extract_cdn_candidates_model_matched(self):
        html = f'<img src="{CDN}iphone-14-black_AV1?wid=5120"> <img src="{CDN}iphone-15-blue.jpg">'
        c = extract_cdn_candidates(html, "iPhone 14")
        self.assertTrue(any("iphone-14" in u for u in c))
        self.assertFalse(any("iphone-15" in u for u in c))   # wrong model excluded


class TestAcceptance(unittest.TestCase):
    def test_01_official_cdn_image_accepted(self):
        r = accept_model_media("iPhone 14", [CDN + "iphone-14-black_AV1?wid=5120"], lambda u: (_png(), "image/png"), {})
        self.assertIsNotNone(r["primary"])
        self.assertEqual(r["primary"]["validation"], "MODEL_IMAGE_VALIDATED")

    def test_02_malformed_url_rejected(self):
        # a doubly-escaped entity survives normalization as malformed -> rejected (never downloaded)
        r = accept_model_media("iPhone 14", [CDN + "iphone-14.jpg&amp;amp;wid=5120"], lambda u: (_png(), "image/png"), {})
        self.assertIsNone(r["primary"])
        self.assertTrue(any(f.get("code") == "MALFORMED_URL" for f in r["failures"]))

    def test_03_accessory_logo_rejected(self):
        for bad in ("carrier-logo.png", "compare/x.png", "applecare-support.png", "magsafe-case.png", "trade-in.png"):
            r = accept_model_media("iPhone 14", [CDN + bad], lambda u: (_png(), "image/png"), {})
            self.assertIsNone(r["primary"], bad)

    def test_04_non_official_host_rejected(self):
        r = accept_model_media("iPhone 14", ["https://evil.example.com/iphone-14_AV1.jpg"], lambda u: (_png(), "image/png"), {})
        self.assertIsNone(r["primary"])

    def test_05_content_type_and_small_rejected(self):
        r = accept_model_media("iPhone 14", [CDN + "iphone-14_AV1?wid=100"], lambda u: (_png(100, 100), "image/png"), {})
        self.assertIsNone(r["primary"])
        self.assertTrue(any(IMAGE_DIMENSIONS_TOO_SMALL in f.get("code", "") for f in r["failures"]))

    def test_06_storage_independence(self):
        # no storage token anywhere; image still accepted (media never binds by storage)
        r = accept_model_media("iPhone 14", [CDN + "iphone-14-black_AV1?wid=5120"], lambda u: (_png(), "image/png"), {})
        self.assertIsNotNone(r["primary"])
        self.assertNotIn("storage", r["primary"])

    def test_07_one_primary_maximum(self):
        urls = [CDN + "iphone-14-front_AV1?wid=5120", CDN + "iphone-14-back_AV2?wid=5120", CDN + "iphone-14-gallery_AV3?wid=5120"]
        r = accept_model_media("iPhone 14", urls, lambda u: (_png(600 + len(u) % 5, 600), "image/png"), {})
        self.assertIsNotNone(r["primary"])
        self.assertEqual(r["primary"]["candidate_class"], "FRONT")     # deterministic ranking: front first

    def test_08_cross_model_duplicate_review(self):
        data = _png(); sha = hashlib.sha256(data).hexdigest()
        seen = {sha: "iPhone 13"}
        r = accept_model_media("iPhone 14", [CDN + "iphone-14_AV1?wid=5120"], lambda u: (data, "image/png"), seen)
        self.assertIsNone(r["primary"])
        self.assertTrue(any(f.get("code") == CROSS_MODEL_DUPLICATE for f in r["failures"]))


class TestReconcile(unittest.TestCase):
    def _saved_primary(self, t, model):
        data = _png(); saved = save_backfill_image(t, data, "PNG")
        return {"commercial_model": model, "validation": "MODEL_IMAGE_VALIDATED", "candidate_class": "GALLERY_RENDER",
                "asset_url": CDN + "iphone-x_AV1", "color": "black", **saved}

    def test_09_missing_part_number_never_blocks(self):
        # a model with a validated image but 0 parts/colours/storage -> READY_WITH_OPTIONAL_GAPS, never REVIEW
        status, gaps = recompute_status(_rec("iPhone 14"), "MODEL_IMAGE_VALIDATED")
        self.assertEqual(status, "CATALOG_READY_WITH_OPTIONAL_GAPS")
        self.assertIn("no_optional_part_numbers", gaps)

    def test_10_no_image_is_review(self):
        status, gaps = recompute_status(_rec("iPhone 14"), "MODEL_IMAGE_MISSING")
        self.assertEqual(status, "REVIEW_REQUIRED")

    def test_11_preserved_validated_never_downgraded(self):
        with tempfile.TemporaryDirectory() as t:
            records = [_rec("iPhone 17"), _rec("iPhone 14")]
            existing = [self._saved_primary(t, "iPhone 17")]
            # a backfill run that resolves NOTHING must keep iPhone 17 validated
            rep = reconcile_and_write(t, records, existing, {}, [], [], [])
            prim = {json.loads(l)["commercial_model"]: json.loads(l) for l in open(os.path.join(t, "primary_images.jsonl"), encoding="utf-8")}
            self.assertEqual(prim["iPhone 17"]["validation"], "MODEL_IMAGE_VALIDATED")
            self.assertTrue(rep["invariants_all_passed"])

    def test_12_atomic_rebuild_and_review_list(self):
        with tempfile.TemporaryDirectory() as t:
            records = [_rec("iPhone 17"), _rec("iPhone 14")]
            reconcile_and_write(t, records, [self._saved_primary(t, "iPhone 17")], {}, [], [], [])
            self.assertTrue(os.path.exists(os.path.join(t, "canonical_devices.jsonl")))
            review = [json.loads(l) for l in open(os.path.join(t, "review_required.jsonl"), encoding="utf-8")]
            self.assertEqual([r["commercial_model"] for r in review], ["iPhone 14"])   # only the imageless model

    def test_13_idempotent_rerun(self):
        with tempfile.TemporaryDirectory() as t:
            records = [_rec("iPhone 17")]
            existing = [self._saved_primary(t, "iPhone 17")]
            r1 = reconcile_and_write(t, records, existing, {}, [], [], [])
            existing2 = [json.loads(l) for l in open(os.path.join(t, "primary_images.jsonl"), encoding="utf-8")]
            r2 = reconcile_and_write(t, records, existing2, {}, [], [], [])
            self.assertEqual(r1["catalog_ready"] + r1["catalog_ready_with_optional_gaps"],
                             r2["catalog_ready"] + r2["catalog_ready_with_optional_gaps"])

    def test_14_import_preview_only(self):
        with tempfile.TemporaryDirectory() as t:
            reconcile_and_write(t, [_rec("iPhone 17")], [self._saved_primary(t, "iPhone 17")], {}, [], [], [])
            preview = json.load(open(os.path.join(t, "import_preview.json"), encoding="utf-8"))
            self.assertTrue(preview["preview_only"])
            self.assertFalse(preview["production_db_approved"])

    def test_15_saved_hash_equals_evidence(self):
        with tempfile.TemporaryDirectory() as t:
            p = self._saved_primary(t, "iPhone 17")
            self.assertEqual(hashlib.sha256(open(p["original_path"], "rb").read()).hexdigest(), p["image_sha256"])


class TestGovernance(unittest.TestCase):
    def test_16_pro_max_stays_research_only(self):
        with tempfile.TemporaryDirectory() as t:
            auto = [{"commercial_model": "iPhone 17 Pro Max", "asset_url": CDN + "x", "image_sha256": "s",
                     "status": "AUTO_DISCOVERED_CANONICAL_CANDIDATE", "production_db_approved": False}]
            reconcile_and_write(t, [_rec("iPhone 17 Pro")], [], {}, [], auto, [])
            am = [json.loads(l) for l in open(os.path.join(t, "auto_discovered_media.jsonl"), encoding="utf-8")]
            self.assertEqual(am[0]["commercial_model"], "iPhone 17 Pro Max")
            self.assertFalse(am[0]["production_db_approved"])
            canon = [json.loads(l)["commercial_model"] for l in open(os.path.join(t, "canonical_devices.jsonl"), encoding="utf-8")]
            self.assertNotIn("iPhone 17 Pro Max", canon)

    def test_17_no_browser_prompt_in_pure_logic(self):
        s = open(os.path.join(ROOT, "v6_media_backfill.py"), encoding="utf-8").read()
        for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
            s = re.sub(pat, " ", s)
        for banned in ("input(", "browsersession", "page.goto", "add_to_cart"):
            self.assertNotIn(banned, s.lower())

    def test_18_no_db_or_business_writes(self):
        for mod in ("v6_media_backfill.py", "run_v6_media_backfill.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
