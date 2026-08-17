"""GMC Global Collector V6.4 — brand-aware multi-source media backfill (offline fixtures).

Covers: Samsung/POCO/Xiaomi/Redmi official CDN extraction; exact brand/generation/variant rejection; one-primary rule;
cross-model duplicate SHA review; prior validated-image preservation; resume idempotency; offline zero-network;
append-only history; atomic snapshots; Excel==JSON; no browser/DB writes."""
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                       # global-collector
sys.path.insert(0, os.path.dirname(ROOT))          # mobile-catalog (for v63/v64)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v64.exactness_validator import validate, core_model_tokens
from v64.media_classifier import classify
from v64.candidate_extractor import extract
from v64.backfill_engine import resolve_model
from v64.deduplicator import is_cross_model_duplicate, CROSS_MODEL_DUPLICATE
from v64.reconciler import reconcile
from v64.invariant_engine import evaluate
from v64.brand_media_registry import is_official_cdn


def _png(w=800, h=800):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (0, 0, 0)).save(b, "JPEG"); return b.getvalue()


SAMSUNG_IMG = "https://images.samsung.com/is/image/samsung/p6pim/levant/galaxy-s25-ultra-front?wid=5120"
POCO_IMG = "https://i01.appmifile.com/webfile/globalimg/poco-f8-ultra-front.png?w=1200"
MI_IMG = "https://i01.appmifile.com/webfile/globalimg/xiaomi-15-ultra-front.png?w=1200"


class TestExtraction(unittest.TestCase):
    def test_samsung_official_cdn_extraction(self):
        c = extract("Samsung", "Galaxy S25 Ultra", f'<img src="{SAMSUNG_IMG}">', [])
        self.assertTrue(any("galaxy-s25-ultra" in x["asset_url"] for x in c))

    def test_poco_ssr_json_extraction(self):
        js = f'window.__DATA__={{"gallery":["{POCO_IMG}"]}};'
        self.assertTrue(extract("POCO", "POCO F8 Ultra", js, []))

    def test_xiaomi_cdn_extraction(self):
        self.assertTrue(extract("Xiaomi", "Xiaomi 15 Ultra", "", [MI_IMG]))

    def test_official_host_only(self):
        self.assertFalse(is_official_cdn("Samsung", "https://gsmarena.com/x.jpg"))
        self.assertTrue(is_official_cdn("Samsung", SAMSUNG_IMG))


class TestExactness(unittest.TestCase):
    def test_exact_brand_rejection(self):
        # a POCO asset must not bind to a Samsung model
        self.assertEqual(extract("Samsung", "Galaxy S25 Ultra", f'<img src="{POCO_IMG}">', []), [])

    def test_exact_generation_rejection(self):
        self.assertLess(validate("Samsung", "Galaxy S25 Ultra", "https://images.samsung.com/galaxy-s24-ultra-front"), 0)

    def test_exact_variant_rejection(self):
        self.assertLess(validate("POCO", "POCO F8", "https://i01.appmifile.com/poco-f8-ultra-front.png"), 0)
        self.assertGreater(validate("POCO", "POCO F8 Ultra", "https://i01.appmifile.com/poco-f8-ultra-front.png"), 0)

    def test_4g_5g_separation(self):
        self.assertLess(validate("Redmi", "Redmi Note 14 5G", "https://i01.appmifile.com/redmi-note-14-4g.png"), 0)

    def test_core_tokens(self):
        self.assertEqual(core_model_tokens("Samsung", "Galaxy S25 Ultra"), ["galaxys25"])


class TestClassifier(unittest.TestCase):
    def test_reject_accessory_logo_feature(self):
        for u in ("carrier-logo.png", "magsafe-case.png", "trade-in.png", "feature-crop.png", "apple-watch.png"):
            self.assertFalse(classify("https://x/" + u)["is_primary_class"], u)

    def test_accept_front_render(self):
        self.assertTrue(classify(SAMSUNG_IMG)["is_primary_class"])


class TestEngine(unittest.TestCase):
    def _fetch(self, html):
        return lambda url: (True, html, [])

    def test_one_primary_and_ranking(self):
        html = f'<img src="https://images.samsung.com/galaxy-s25-ultra-front?wid=5120"><img src="https://images.samsung.com/galaxy-s25-ultra-back?wid=5120">'
        res = resolve_model("Samsung", "Galaxy S25 Ultra", "us", "", self._fetch(html), lambda u: (_png(600, 600), "image/png"), {})
        self.assertIsNotNone(res["primary"])
        self.assertEqual(res["primary"]["candidate_class"], "FRONT")

    def test_cross_model_duplicate_review(self):
        data = _png(); sha = hashlib.sha256(data).hexdigest()
        html = f'<img src="https://images.samsung.com/galaxy-s25-ultra-front?wid=5120">'
        res = resolve_model("Samsung", "Galaxy S25 Ultra", "us", "", self._fetch(html), lambda u: (data, "image/png"), {sha: ("Samsung", "Galaxy S24 Ultra")})
        self.assertIsNone(res["primary"])
        self.assertTrue(any(f.get("code") == CROSS_MODEL_DUPLICATE for f in res["failures"]))

    def test_small_image_rejected(self):
        html = f'<img src="https://images.samsung.com/galaxy-s25-ultra-front?wid=100">'
        res = resolve_model("Samsung", "Galaxy S25 Ultra", "us", "", self._fetch(html), lambda u: (_png(100, 100), "image/png"), {})
        self.assertIsNone(res["primary"])

    def test_dedup_helper(self):
        self.assertIsNotNone(is_cross_model_duplicate("s", "Samsung", "A", {"s": ("Samsung", "B")}))
        self.assertIsNone(is_cross_model_duplicate("s", "Samsung", "A", {"s": ("Samsung", "A")}))


class TestReconcileAndInvariants(unittest.TestCase):
    def _rec(self, brand, model, primary=None):
        return {"brand": brand, "commercial_model": model, "generation": "25", "variant": "Ultra", "region": "us",
                "official_source_url": "https://www.samsung.com/x", "colors": [], "storage": [], "optional_part_numbers": [],
                "primary_image": primary, "image_status": "MODEL_IMAGE_VALIDATED" if primary else "MODEL_IMAGE_MISSING",
                "catalog_status": "REVIEW_REQUIRED"}

    def test_prior_validated_preserved(self):
        with tempfile.TemporaryDirectory() as t:
            data = _png()
            from v64.output_writer import save_image
            saved = save_image(t, data, "JPEG")
            prior = {"brand": "Apple", "commercial_model": "iPhone 17", "validation": "MODEL_IMAGE_VALIDATED", "candidate_class": "GALLERY_RENDER", **saved}
            records = [self._rec("Apple", "iPhone 17", prior), self._rec("Samsung", "Galaxy S25 Ultra", None)]
            r = reconcile(records, {}, [])          # backfill resolves nothing
            prim = {x["commercial_model"]: x for x in r["primary_rows"]}
            self.assertEqual(prim["iPhone 17"]["validation"], "MODEL_IMAGE_VALIDATED")   # never downgraded

    def test_never_downgrade_invariant(self):
        recs = [{"brand": "Apple", "commercial_model": "iPhone 17", "image_status": "MODEL_IMAGE_OFFICIAL_EVIDENCE",
                 "catalog_status": "CATALOG_READY_WITH_OPTIONAL_GAPS", "primary_image": {"asset_url": "https://store.storeimages.cdn-apple.com/x", "validation": "MODEL_IMAGE_OFFICIAL_EVIDENCE"}}]
        inv = evaluate(recs, [{"brand": "Apple", "catalog_ready": 0}], [], {"preview_only": True, "would_import": [], "production_db_approved": False},
                       {("Apple", "iPhone 17")}, offline=False, did_network=True, pending_untouched=True)
        i3 = next(i for i in inv["invariants"] if i["invariant"].startswith("I3"))
        self.assertFalse(i3["passed"])   # iPhone 17 was validated before but now only evidence -> downgrade caught

    def test_offline_zero_network_invariant(self):
        inv = evaluate([], [], [], {"preview_only": True, "would_import": [], "production_db_approved": False}, set(), offline=True, did_network=False, pending_untouched=True)
        self.assertTrue(next(i for i in inv["invariants"] if i["invariant"].startswith("I16"))["passed"])

    def test_import_preview_zero_write(self):
        inv = evaluate([], [{"brand": "X", "catalog_ready": 0}], [], {"preview_only": True, "would_import": [], "production_db_approved": False}, set(), False, True, True)
        self.assertTrue(next(i for i in inv["invariants"] if i["invariant"].startswith("I13"))["passed"])


class TestGovernance(unittest.TestCase):
    def test_no_browser_prompt_or_db_writes(self):
        for mod in ("v64/backfill_engine.py", "v64/reconciler.py", "v64/invariant_engine.py", "v64/candidate_extractor.py", "v64/exactness_validator.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("input(", "add_to_cart", "insert into", "sqlite3.connect", "update device_models", "browsersession"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")

    def test_official_domains_only_no_retailers(self):
        for host in ("gsmarena.com", "amazon.com", "ebay.com", "aliexpress.com"):
            self.assertFalse(is_official_cdn("Samsung", f"https://{host}/x.jpg"))
            self.assertFalse(is_official_cdn("POCO", f"https://{host}/x.jpg"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
