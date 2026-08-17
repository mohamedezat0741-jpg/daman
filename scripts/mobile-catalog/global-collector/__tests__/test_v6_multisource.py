"""GMC Global Collector V6.2 — multi-source official media resolver (offline fixtures).

Proves: deterministic official source order; candidate extraction from Newsroom / Support / Compare / Spec / JS-SSR
HTML; strict model-exactness (wrong generation and wrong variant rejected); cross-model duplicate -> review; one
deterministic primary; source provenance on the chosen primary; only official Apple domains; preservation of already-
validated images; Excel==JSON; no browser prompts / DB writes in the pure logic."""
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

from multi_source_media_resolver import (build_sources, classify_source, extract_source_candidates,
                                         score_model_exactness, resolve_model_media)
from v6_media_backfill import reconcile_and_write, save_backfill_image, CROSS_MODEL_DUPLICATE

CDN = "https://store.storeimages.cdn-apple.com/"


def _png(w=800, h=800):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (0, 0, 0)).save(b, "PNG"); return b.getvalue()


def _src(stype, html, images=None):
    return {"source_type": stype, "source_url": stype.lower(), "html": html, "image_urls": images or []}


class TestSources(unittest.TestCase):
    def test_source_order_official_only(self):
        types = [t for t, u in build_sources("iPhone 14")]
        self.assertIn("SUPPORT_IDENTIFY", types)
        self.assertIn("COMPARE", types)
        self.assertIn("NEWSROOM_INDEX", types)
        for _t, u in build_sources("iPhone 14"):
            self.assertTrue("apple.com" in u)     # only official Apple domains

    def test_classify_sources(self):
        self.assertEqual(classify_source("https://support.apple.com/en-us/108044"), "APPLE_SUPPORT")
        self.assertEqual(classify_source("https://www.apple.com/newsroom/2024/09/x"), "APPLE_NEWSROOM")
        self.assertEqual(classify_source("https://www.apple.com/iphone/compare/"), "APPLE_COMPARE")
        self.assertEqual(classify_source("https://www.apple.com/iphone-14/specs/"), "APPLE_SPEC")


class TestExtraction(unittest.TestCase):
    def test_newsroom_extraction(self):
        html = f'<article><img src="{CDN}iphone-14-front_AV1?wid=5120"></article>'
        self.assertTrue(extract_source_candidates(html, [], "iPhone 14"))

    def test_support_extraction(self):
        html = f'data-image="{CDN}iphone-15-pro-gallery_AV1?wid=5120"'
        self.assertTrue(extract_source_candidates(html, [], "iPhone 15 Pro"))

    def test_compare_extraction(self):
        self.assertTrue(extract_source_candidates("", [CDN + "iphone-16e-front_AV1?wid=5120"], "iPhone 16e"))

    def test_spec_and_js_ssr_extraction(self):
        js = f'window.__DATA__={{"hero":"{CDN}iphone-14-hero_AV1?wid=5120"}};'
        self.assertTrue(extract_source_candidates(js, [], "iPhone 14"))

    def test_wrong_generation_rejected(self):
        html = f'<img src="{CDN}iphone-15-front_AV1?wid=5120">'
        self.assertEqual(extract_source_candidates(html, [], "iPhone 14"), [])

    def test_wrong_model_variant_rejected(self):
        html = f'<img src="{CDN}iphone-16-pro-max-front_AV1?wid=5120">'
        self.assertEqual(extract_source_candidates(html, [], "iPhone 16 Pro"), [])   # Pro Max asset not for Pro


class TestExactness(unittest.TestCase):
    def test_exact_positive(self):
        self.assertGreater(score_model_exactness(CDN + "iphone-16-pro_AV1", "iPhone 16 Pro"), 0)

    def test_pro_max_negative_for_pro(self):
        self.assertLess(score_model_exactness(CDN + "iphone-16-pro-max_AV1", "iPhone 16 Pro"), 0)

    def test_base_rejects_variant_token(self):
        self.assertLess(score_model_exactness(CDN + "iphone-14-pro_AV1", "iPhone 14"), 0)

    def test_e_requires_e_token(self):
        self.assertLess(score_model_exactness(CDN + "iphone-16_AV1", "iPhone 16e"), 0)
        self.assertGreater(score_model_exactness(CDN + "iphone-16e_AV1", "iPhone 16e"), 0)


class TestResolve(unittest.TestCase):
    def test_one_primary_and_provenance(self):
        sources = [_src("APPLE_SUPPORT", f'<img src="{CDN}iphone-14-front_AV1?wid=5120"><img src="{CDN}iphone-14-back_AV2?wid=5120">')]
        res = resolve_model_media("iPhone 14", sources, lambda u: (_png(600, 600), "image/png"), {})
        self.assertIsNotNone(res["primary"])
        self.assertEqual(res["primary"]["candidate_class"], "FRONT")       # deterministic ranking
        self.assertEqual(res["primary"]["source_type"], "APPLE_SUPPORT")   # provenance attached

    def test_duplicate_across_models_review(self):
        import hashlib
        data = _png(); sha = hashlib.sha256(data).hexdigest()
        res = resolve_model_media("iPhone 14", [_src("APPLE_SUPPORT", f'<img src="{CDN}iphone-14-front_AV1?wid=5120">')],
                                  lambda u: (data, "image/png"), {sha: "iPhone 13"})
        self.assertIsNone(res["primary"])
        self.assertTrue(any(f.get("code") == CROSS_MODEL_DUPLICATE for f in res["failures"]))

    def test_no_candidate_unresolved(self):
        res = resolve_model_media("iPhone Air", [_src("APPLE_SUPPORT", "<html>no images</html>")], lambda u: (_png(), "image/png"), {})
        self.assertIsNone(res["primary"])


class TestReconcileAndGovernance(unittest.TestCase):
    def test_preservation_of_validated(self):
        with tempfile.TemporaryDirectory() as t:
            data = _png(); saved = save_backfill_image(t, data, "PNG")
            existing = [{"commercial_model": "iPhone 17", "validation": "MODEL_IMAGE_VALIDATED", "candidate_class": "GALLERY_RENDER",
                         "asset_url": CDN + "x", "color": "", **saved},
                        {"commercial_model": "iPhone 17e", "validation": "MODEL_IMAGE_VALIDATED", "candidate_class": "GALLERY",
                         "asset_url": CDN + "y", "color": "", **save_backfill_image(t, _png(600, 600), "PNG")}]
            records = [{"commercial_model": m, "official_source_url": "u", "color_option_count": 0, "storage_option_count": 0, "optional_part_number_count": 0}
                       for m in ("iPhone 17", "iPhone 17e", "iPhone Air")]
            rep = reconcile_and_write(t, records, existing, {}, [], [], [])
            prim = {json.loads(l)["commercial_model"]: json.loads(l) for l in open(os.path.join(t, "primary_images.jsonl"), encoding="utf-8")}
            self.assertEqual(prim["iPhone 17"]["validation"], "MODEL_IMAGE_VALIDATED")
            self.assertEqual(prim["iPhone 17e"]["validation"], "MODEL_IMAGE_VALIDATED")
            self.assertTrue(rep["invariants_all_passed"])

    def test_excel_equals_json(self):
        from v6_excel import build
        import openpyxl
        with tempfile.TemporaryDirectory() as t:
            saved = save_backfill_image(t, _png(), "PNG")
            existing = [{"commercial_model": "iPhone 17", "validation": "MODEL_IMAGE_VALIDATED", "candidate_class": "GALLERY_RENDER", "asset_url": CDN + "x", "color": "", **saved}]
            records = [{"commercial_model": "iPhone 17", "brand": "Apple", "generation": "17", "variant": "base",
                        "official_source_url": "u", "color_option_count": 0, "storage_option_count": 0, "optional_part_number_count": 0}]
            reconcile_and_write(t, records, existing, {}, [], [], [])
            # v6_excel also needs a few V6 files; write minimal empties
            for fn in ("model_options.jsonl", "colors.jsonl", "storage_options.jsonl", "optional_part_numbers.jsonl", "auto_discovered_candidates.jsonl", "source_provenance.jsonl"):
                open(os.path.join(t, fn), "a").close()
            path = build(t)
            wb = openpyxl.load_workbook(path)
            report = json.load(open(os.path.join(t, "collection_report.json"), encoding="utf-8"))
            self.assertEqual(wb["Canonical_Devices"].max_row - 1, report["canonical_devices"])

    def test_no_browser_prompt_or_db_writes(self):
        for mod in ("multi_source_media_resolver.py", "run_v6_multisource_media.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            low = s.lower()
            for banned in ("input(", "add_to_cart", "insert into", "sqlite3.connect", "update device_models"):
                self.assertNotIn(banned, low, f"{mod}:{banned}")

    def test_only_official_domains_in_sources(self):
        for _t, u in build_sources("iPhone 15 Pro", "us"):
            self.assertRegex(u, r"https://(www|support)\.apple\.com/")


if __name__ == "__main__":
    unittest.main(verbosity=2)
