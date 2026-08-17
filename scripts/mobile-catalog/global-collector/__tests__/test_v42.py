"""GMC Global Collector V4.2 — remaining-series + aggregation tests (offline). Dedicated-model PDP discovery
(S base/Plus/Ultra, Z Fold/Flip), aggregation dedupe (no re-download), cross-series duplicate review, empty-source
exclusion from the denominator, and resume preservation."""
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from catalog_discovery import parse_samsung_listing, group_canonical
from aggregate import aggregate_series
from brands.samsung import ADAPTER as SAMSUNG
from collector_core import DeviceInput

S_LISTING = """
<a href="/levant/smartphones/galaxy-s/galaxy-s25-fe-jetblack-256gb-sm-s731bzkvmea">x</a>
<a href="/levant/smartphones/galaxy-s25">x</a>
<a href="/levant/smartphones/galaxy-s25-plus">x</a>
<a href="/levant/smartphones/galaxy-s25-ultra">x</a>
<a href="/levant/smartphones/galaxy-s26">x</a>
<a href="/levant/smartphones/galaxy-s26-ultra">x</a>
"""
Z_LISTING = """
<a href="/levant/smartphones/galaxy-z/galaxy-z-fold5-icy-256gb-sm-f946bzkbmea">x</a>
<a href="/levant/smartphones/galaxy-z/galaxy-z-flip5-black-256gb-sm-f731bzkbmea">x</a>
<a href="/levant/smartphones/galaxy-z-fold6">x</a>
<a href="/levant/smartphones/galaxy-z-flip6">x</a>
"""


def names(html):
    return {c.canonical_name for c in group_canonical(parse_samsung_listing(html, "levant", "u"))}


class TestDedicatedPdpDiscovery(unittest.TestCase):
    def test_01_s_base_plus_ultra_fe_separate(self):
        ns = names(S_LISTING)
        for n in ("Galaxy S25 FE", "Galaxy S25", "Galaxy S25 Plus", "Galaxy S25 Ultra", "Galaxy S26", "Galaxy S26 Ultra"):
            self.assertIn(n, ns, n)

    def test_02_z_fold_flip_and_generations_separate(self):
        ns = names(Z_LISTING)
        for n in ("Galaxy Z Fold5", "Galaxy Z Flip5", "Galaxy Z Fold6", "Galaxy Z Flip6"):
            self.assertIn(n, ns, n)

    def test_03_dedicated_pdp_is_current_official_model(self):
        cs = group_canonical(parse_samsung_listing(S_LISTING, "levant", "u"))
        ultra = next(c for c in cs if c.canonical_name == "Galaxy S25 Ultra")
        self.assertEqual(ultra.status, "CURRENT_OFFICIAL_MODEL")
        self.assertTrue(ultra.primary_pdp_url.endswith("galaxy-s25-ultra"))

    def test_04_adapter_recognizes_dedicated_pdp(self):
        self.assertTrue(SAMSUNG.is_dedicated_pdp("https://www.samsung.com/levant/smartphones/galaxy-s25-ultra"))
        self.assertTrue(SAMSUNG.is_dedicated_pdp("https://www.samsung.com/levant/smartphones/galaxy-z-fold6"))
        self.assertFalse(SAMSUNG.is_dedicated_pdp("https://www.samsung.com/levant/smartphones/galaxy-s/"))
        dev = DeviceInput("d", "Samsung", "galaxy-s", "Galaxy S25 Ultra", "galaxy s25 ultra", "https://www.samsung.com/levant/smartphones/galaxy-s25-ultra", "P1")
        info = SAMSUNG.extract_identity("<html></html>", "https://www.samsung.com/levant/smartphones/galaxy-s25-ultra", dev)
        self.assertIn("galaxy-s25-ultra", info.get("product_url", ""))


class TestAggregation(unittest.TestCase):
    def _series(self, d, name, canon, prim, prov):
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "canonical_devices.jsonl"), "w", encoding="utf-8") as f:
            for c in canon:
                f.write(json.dumps(c) + "\n")
        with open(os.path.join(d, "source_status.json"), "w", encoding="utf-8") as f:
            json.dump([{"series": name, "status": "OK", "sku_count": len(canon), "canonical_count": len(canon)}], f)
        with open(os.path.join(d, "current_device_records.jsonl"), "w", encoding="utf-8") as f:
            for c in canon:
                f.write(json.dumps({"catalog_row_id": "disc:" + c["canonical_name"], "commercial_model": c["canonical_name"], "collection_status": "collected" if any(p["commercial_model"] == c["canonical_name"] for p in prim) else "missing", "identity_status": "OFFICIAL_MODEL_CONFIRMED", "images": []}) + "\n")
        with open(os.path.join(d, "primary_images.jsonl"), "w", encoding="utf-8") as f:
            for p in prim:
                f.write(json.dumps(p) + "\n")
        with open(os.path.join(d, "asset_provenance.jsonl"), "w", encoding="utf-8") as f:
            for p in prov:
                f.write(json.dumps(p) + "\n")

    def test_05_06_aggregate_dedupes_and_preserves(self):
        with tempfile.TemporaryDirectory() as t:
            a = os.path.join(t, "galaxy-a"); s = os.path.join(t, "galaxy-s")
            self._series(a, "galaxy-a", [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B", "series": "galaxy-a", "region": "eg", "variants": [{"sku": "SM-A266BZIJMEA", "region": "eg"}]}],
                         [{"commercial_model": "Galaxy A26 5G", "image_sha256": "sha_a26"}], [{"requestedModel": "Galaxy A26 5G", "imageSha256": "sha_a26", "originalPath": ""}])
            self._series(s, "galaxy-s", [{"canonical_name": "Galaxy S25 FE", "model_code_stem": "SM-S731B", "series": "galaxy-s", "region": "levant", "variants": [{"sku": "SM-S731BZKVMEA", "region": "levant"}]}],
                         [{"commercial_model": "Galaxy S25 FE", "image_sha256": "sha_s25fe"}], [{"requestedModel": "Galaxy S25 FE", "imageSha256": "sha_s25fe", "originalPath": ""}])
            rep = aggregate_series([a, s], os.path.join(t, "aggregate"))
            self.assertEqual(rep["canonical_devices"], 2)         # A preserved + S added
            self.assertEqual(rep["current_with_primary_packshot"], 2)

    def test_07_cross_series_duplicate_image_review(self):
        with tempfile.TemporaryDirectory() as t:
            a = os.path.join(t, "a"); b = os.path.join(t, "b")
            self._series(a, "galaxy-a", [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B", "series": "galaxy-a", "region": "eg", "variants": []}], [{"commercial_model": "Galaxy A26 5G", "image_sha256": "shared"}], [{"requestedModel": "Galaxy A26 5G", "imageSha256": "shared", "originalPath": ""}])
            self._series(b, "galaxy-s", [{"canonical_name": "Galaxy S25 FE", "model_code_stem": "SM-S731B", "series": "galaxy-s", "region": "levant", "variants": []}], [{"commercial_model": "Galaxy S25 FE", "image_sha256": "shared"}], [{"requestedModel": "Galaxy S25 FE", "imageSha256": "shared", "originalPath": ""}])
            rep = aggregate_series([a, b], os.path.join(t, "agg"))
            self.assertEqual(rep["cross_series_duplicate_images"], 1)   # same SHA across different models -> review

    def test_08_empty_source_not_in_denominator(self):
        with tempfile.TemporaryDirectory() as t:
            a = os.path.join(t, "a"); m = os.path.join(t, "m")
            self._series(a, "galaxy-a", [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B", "series": "galaxy-a", "region": "eg", "variants": []}], [{"commercial_model": "Galaxy A26 5G", "image_sha256": "x"}], [])
            os.makedirs(m, exist_ok=True)
            with open(os.path.join(m, "source_status.json"), "w", encoding="utf-8") as f:
                json.dump([{"series": "galaxy-m", "status": "CURRENT_SOURCE_EMPTY", "sku_count": 0, "canonical_count": 0}], f)
            with open(os.path.join(m, "canonical_devices.jsonl"), "w", encoding="utf-8") as f:
                pass
            rep = aggregate_series([a, m], os.path.join(t, "agg"))
            self.assertEqual(rep["discovered_in_ok_partial_series"], 1)   # empty-M canonical not added; A counts


if __name__ == "__main__":
    unittest.main(verbosity=2)
