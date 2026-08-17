"""GMC Global Collector V6.5 — Xiaomi-family SSR/JSON discovery + media resolver (offline fixtures).

Covers: __NEXT_DATA__ / __NUXT__ / __INITIAL_STATE__ / ld+json / escaped-JS extraction; script manifest parsing;
Xiaomi name normalization + brand separation; Pro vs Pro+; 4G vs 5G; SSR model discovery + media extraction; official
CDN acceptance; wrong-model/variant rejection; one-primary rule; cross-model duplicate review; Apple/Samsung/POCO
preservation; offline zero-network invariant; import preview zero-write; no browser/DB writes."""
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
sys.path.insert(0, os.path.dirname(ROOT))          # mobile-catalog (for v63/v64/v65)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v65.page_state_detector import detect_states
from v65.json_blob_extractor import extract_balanced, extract_after_assignment, try_load
from v65.script_manifest_parser import find_manifest_urls, parse_manifest
from v65.xiaomi_name_normalizer import normalize, detect_brand
from v65.xiaomi_variant_parser import parse_variant, variant_tokens
from v65.ssr_model_discovery import discover_models
from v65.xiaomi_media_extractor import extract_media
from v65.official_asset_resolver import resolve_primary
from v65.reconciliation_engine import reconcile
from v65.invariant_engine import evaluate
from v64.deduplicator import CROSS_MODEL_DUPLICATE

CDN = "https://i01.appmifile.com/webfile/"


def _png(w=800, h=800):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (0, 0, 0)).save(b, "JPEG"); return b.getvalue()


def _next_data(products):
    return '<script id="__NEXT_DATA__" type="application/json">' + json.dumps({"props": {"pageProps": {"products": products}}}) + "</script>"


class TestPageState(unittest.TestCase):
    def test_next_data_extraction(self):
        st = detect_states(_next_data([{"name": "Xiaomi 15 Ultra"}]))
        self.assertTrue(any(s["state_type"] == "__NEXT_DATA__" for s in st))

    def test_nuxt_and_initial_state(self):
        html = 'window.__NUXT__={"data":[{"name":"Redmi 15"}]};'
        self.assertTrue(any(s["state_type"] == "__NUXT__" for s in detect_states(html)))
        html2 = 'window.__INITIAL_STATE__ = {"product":{"name":"POCO F8"}} ;'
        self.assertTrue(any("INITIAL_STATE" in s["state_type"] for s in detect_states(html2)))

    def test_ld_json_extraction(self):
        html = '<script type="application/ld+json">{"@type":"Product","name":"POCO F8 Ultra"}</script>'
        self.assertTrue(any(s["state_type"] == "ld+json" for s in detect_states(html)))

    def test_escaped_js_json_balanced(self):
        text = 'var x = {"a":{"b":"c}"},"d":1}; more'
        self.assertEqual(extract_after_assignment(text, "var x "), {"a": {"b": "c}"}, "d": 1})

    def test_balanced_braces_string_aware(self):
        self.assertEqual(extract_balanced('[{"k":"}"}]', 1), '{"k":"}"}')


class TestManifest(unittest.TestCase):
    def test_find_official_manifest_urls(self):
        html = f'<script src="{CDN}app.js"></script><link href="https://gsmarena.com/x.json">'
        urls = find_manifest_urls(html, ("appmifile.com",))
        self.assertTrue(any("appmifile" in u for u in urls))
        self.assertFalse(any("gsmarena" in u for u in urls))

    def test_parse_manifest(self):
        self.assertEqual(parse_manifest('{"a":1}'), {"a": 1})


class TestNameAndVariant(unittest.TestCase):
    def test_normalization_and_brand_separation(self):
        self.assertEqual(normalize("Xiaomi 15 Ultra")["brand"], "Xiaomi")
        self.assertEqual(normalize("Redmi Note 14 Pro+ 5G")["brand"], "Redmi")
        self.assertEqual(normalize("POCO F8 Ultra")["brand"], "POCO")
        self.assertIsNone(normalize("Xiaomi Watch S4"))     # non-phone rejected

    def test_pro_vs_pro_plus(self):
        self.assertEqual(parse_variant("Redmi Note 14 Pro+"), "Note Pro+")
        self.assertEqual(parse_variant("Redmi Note 14 Pro"), "Note Pro")
        self.assertNotEqual(variant_tokens("Redmi Note 14 Pro+"), variant_tokens("Redmi Note 14 Pro"))

    def test_4g_vs_5g(self):
        self.assertIn("5g", variant_tokens("Redmi Note 14 5G"))
        self.assertIn("4g", variant_tokens("Redmi Note 14 4G"))
        self.assertNotEqual(variant_tokens("Redmi Note 14 5G"), variant_tokens("Redmi Note 14 4G"))


class TestDiscoveryAndMedia(unittest.TestCase):
    def test_ssr_model_discovery(self):
        st = detect_states(_next_data([{"name": "Xiaomi 15 Ultra", "url": "/global/product/xiaomi-15-ultra/", "color": ["Black"]},
                                       {"name": "Redmi Note 14 Pro", "url": "/x"}, {"title": "Xiaomi Watch"}]))
        models = discover_models(st)
        names = {(m["brand"], m["commercial_model"]) for m in models}
        self.assertIn(("Xiaomi", "Xiaomi 15 Ultra"), names)
        self.assertIn(("Redmi", "Redmi Note 14 Pro"), names)
        self.assertNotIn(("Xiaomi", "Xiaomi Watch"), names)

    def test_ssr_media_extraction_official_cdn(self):
        st = detect_states(_next_data([{"name": "POCO F8 Ultra", "images": [f"{CDN}poco-f8-ultra-front.png"]}]))
        c = extract_media("POCO", "POCO F8 Ultra", st, "", [])
        self.assertTrue(any("poco-f8-ultra" in x["asset_url"] for x in c))

    def test_wrong_model_variant_rejected(self):
        # a POCO F8 (base) asset must not bind to POCO F8 Ultra, and non-official host rejected
        self.assertEqual(extract_media("POCO", "POCO F8", "", f'<img src="{CDN}poco-f8-ultra-front.png">'.__str__() and "", [f"{CDN}poco-f8-ultra-front.png"]), [])
        self.assertEqual(extract_media("POCO", "POCO F8 Ultra", "", "", ["https://gsmarena.com/poco-f8-ultra.png"]), [])

    def test_one_primary_and_ranking(self):
        cands = [{"asset_url": f"{CDN}poco-f8-ultra-back.png", "candidate_class": "BACK", "exactness": 4},
                 {"asset_url": f"{CDN}poco-f8-ultra-front.png", "candidate_class": "FRONT", "exactness": 4}]
        res = resolve_primary("POCO", "POCO F8 Ultra", cands, lambda u: (_png(600, 600), "image/png"), {})
        self.assertEqual(res["primary"]["candidate_class"], "FRONT")

    def test_cross_model_duplicate_review(self):
        data = _png(); sha = hashlib.sha256(data).hexdigest()
        cands = [{"asset_url": f"{CDN}poco-f8-ultra-front.png", "candidate_class": "FRONT", "exactness": 4}]
        res = resolve_primary("POCO", "POCO F8 Ultra", cands, lambda u: (data, "image/png"), {sha: ("POCO", "POCO F8")})
        self.assertIsNone(res["primary"])
        self.assertTrue(any(f.get("code") == CROSS_MODEL_DUPLICATE for f in res["failures"]))


class TestReconcileAndInvariants(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.mkdtemp()
        data = _png()
        cls._sha = hashlib.sha256(data).hexdigest()
        cls._path = os.path.join(cls._tmp, "validated.jpg")
        with open(cls._path, "wb") as f:
            f.write(data)

    def _rec(self, brand, model, validated=False):
        p = None
        if validated:   # validated == local bytes on disk with matching sha (production reality)
            p = {"brand": brand, "commercial_model": model, "validation": "MODEL_IMAGE_VALIDATED",
                 "image_sha256": self._sha, "original_path": self._path, "candidate_class": "GALLERY_RENDER"}
        return {"brand": brand, "commercial_model": model, "canonical_key": [brand, model], "generation": "", "variant": "base",
                "region": "us", "official_source_url": "u", "colors": [], "storage": [], "optional_part_numbers": [],
                "primary_image": p, "image_status": "MODEL_IMAGE_VALIDATED" if validated else "MODEL_IMAGE_MISSING", "catalog_status": "REVIEW_REQUIRED"}

    def test_preservation_and_new_discovery(self):
        v63 = [self._rec("Apple", "iPhone 17", True), self._rec("Samsung", "Galaxy S25", True), self._rec("POCO", "POCO F8", False)]
        new = [{"brand": "Xiaomi", "commercial_model": "Xiaomi 15 Ultra", "region": "global", "official_source_url": "https://www.mi.com/x", "colors": [], "storage": [], "provenance": [{"source_type": "SSR"}]}]
        r = reconcile(v63, new, {})
        names = {(x["brand"], x["commercial_model"]) for x in r["records"]}
        self.assertIn(("Xiaomi", "Xiaomi 15 Ultra"), names)        # new discovered joins canonical
        self.assertIn(("POCO", "POCO F8"), names)                  # POCO identity preserved
        prim = {x["commercial_model"]: x for x in r["primary_rows"]}
        self.assertEqual(prim["iPhone 17"]["validation"], "MODEL_IMAGE_VALIDATED")   # Apple never downgraded

    def test_invariants_pass_and_preservation(self):
        recs = [self._rec("Apple", "iPhone 17", True), self._rec("Samsung", "Galaxy S25", True)]
        for r in recs:
            r["image_status"] = "MODEL_IMAGE_VALIDATED"
        breports = [{"brand": "Apple", "catalog_ready": 0}, {"brand": "Samsung", "catalog_ready": 0}]
        inv = evaluate(recs, breports, [], {"preview_only": True, "would_import": [], "production_db_approved": False},
                       {("Apple", "iPhone 17"), ("Samsung", "Galaxy S25")}, 1, 1, set(), False, True, True)
        self.assertTrue(inv["all_passed"], [i for i in inv["invariants"] if not i["passed"]])

    def test_apple_downgrade_caught(self):
        recs = [self._rec("Apple", "iPhone 17", False)]   # was validated before, now missing -> downgrade
        inv = evaluate(recs, [{"brand": "Apple", "catalog_ready": 0}], [], {"preview_only": True, "would_import": [], "production_db_approved": False},
                       {("Apple", "iPhone 17")}, 1, 0, set(), False, True, True)
        self.assertFalse(next(i for i in inv["invariants"] if i["invariant"].startswith("I7"))["passed"])

    def test_offline_and_import_preview_invariants(self):
        inv = evaluate([], [], [], {"preview_only": True, "would_import": [], "production_db_approved": False}, set(), 0, 0, set(), offline=True, did_network=False, pending_untouched=True)
        self.assertTrue(next(i for i in inv["invariants"] if i["invariant"].startswith("I21"))["passed"])
        self.assertTrue(next(i for i in inv["invariants"] if i["invariant"].startswith("I23"))["passed"])


class TestGovernance(unittest.TestCase):
    def test_no_browser_or_db_writes(self):
        for mod in ("v65/discovery_engine.py", "v65/reconciliation_engine.py", "v65/ssr_model_discovery.py", "v65/invariant_engine.py", "v65/page_state_detector.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("input(", "add_to_cart", "insert into", "sqlite3.connect", "update device_models", "browsersession"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")

    def test_no_secrets_persisted_in_page_state_summary(self):
        from v65.page_state_detector import safe_state_summary
        s = safe_state_summary([{"state_type": "__NEXT_DATA__", "data": {"cookie": "x", "token": "y"}}])
        blob = json.dumps(s).lower()
        for secret in ("cookie", "token", "session"):     # payloads (incl. any secrets) never serialized
            self.assertNotIn(secret, blob)


if __name__ == "__main__":
    unittest.main(verbosity=2)
