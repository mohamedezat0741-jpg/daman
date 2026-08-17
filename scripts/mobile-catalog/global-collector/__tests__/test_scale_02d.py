"""Focused SCALE-02D pagination, identity, Tier-3 safety, and anomaly tests (no network/Dev DB)."""
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
GC = os.path.dirname(HERE)
MC = os.path.dirname(GC)
sys.path.insert(0, MC)
sys.path.insert(0, GC)

from inbox import public_feed_pagination as PAG, public_feed_intake as PFI, sc02d_audit as AUD
from v70 import model_alias_resolver as AR


def response(payload, headers=None, status=200):
    return PAG.Response(status, {"content-type": "application/json", **(headers or {})},
                        json.dumps(payload).encode())


class TestPagination(unittest.TestCase):
    def test_shopify_follows_until_terminal_short_page(self):
        pages = {
            "1": {"products": [{"id": 1}, {"id": 2}]},
            "2": {"products": [{"id": 3}]},
        }
        def fetch(url):
            from urllib.parse import parse_qs, urlsplit
            return response(pages[parse_qs(urlsplit(url).query)["page"][0]])
        out = PAG.collect("https://x.test/products.json", "shopify", tempfile.mkdtemp(), fetch=fetch,
                          sleep=lambda _: None, page_size=2)
        self.assertTrue(out["pagination_complete"])
        self.assertEqual(out["received_products"], 3)
        self.assertEqual(out["products_per_page"], [2, 1])

    def test_woo_obeys_total_pages_and_products(self):
        pages = {"1": [{"id": 1}, {"id": 2}], "2": [{"id": 3}]}
        def fetch(url):
            from urllib.parse import parse_qs, urlsplit
            page = parse_qs(urlsplit(url).query)["page"][0]
            return response(pages[page], {"x-wp-total": "3", "x-wp-totalpages": "2"})
        out = PAG.collect("https://x.test/wp-json/wc/store/v1/products", "woo", tempfile.mkdtemp(),
                          fetch=fetch, sleep=lambda _: None, page_size=2)
        self.assertTrue(out["pagination_complete"])
        self.assertEqual((out["pages_expected"], out["pages_received"]), (2, 2))

    def test_duplicate_page_loop_fails_closed(self):
        same = {"products": [{"id": 1}, {"id": 2}]}
        out = PAG.collect("https://x.test/products.json", "shopify", tempfile.mkdtemp(),
                          fetch=lambda _: response(same), sleep=lambda _: None, page_size=2)
        self.assertFalse(out["pagination_complete"])
        self.assertEqual(out["repeated_pages"], [2])
        self.assertTrue(any("REPEATED_PAGE" in e for e in out["collection_errors"]))

    def test_restricted_run_does_not_replace_complete_cache(self):
        d = tempfile.mkdtemp(); old = os.path.join(d, "feed.json")
        json.dump({"products": [{"id": "old"}]}, open(old, "w"))
        out = PAG.collect("https://x.test/products.json", "shopify", d,
                          fetch=lambda _: response({}, status=403), sleep=lambda _: None)
        self.assertFalse(out["pagination_complete"])
        self.assertEqual(json.load(open(old))["products"][0]["id"], "old")


class TestIdentityAndSafety(unittest.TestCase):
    def test_material_variants_remain_separate(self):
        feed = {"products": [{"id": 10, "handle": "screen-iphone-13", "title": "OLED for iPhone 13",
                              "product_type": "screen", "variants": [
                                  {"id": 101, "sku": "OLED-FRAME", "option1": "With Frame"},
                                  {"id": 102, "sku": "LCD-NOFRAME", "option1": "Without Frame"}]}]}
        rows = PFI.feed_to_rows(feed, "shopify", "Acme", "https://acme.test/products.json", "DISPLAY_ASSEMBLY")
        self.assertEqual(len(rows), 2)
        self.assertEqual(len({r["source_variant_id"] for r in rows}), 2)
        self.assertEqual(len({PFI._part_id(r) for r in rows}), 2)

    def test_tier3_verified_promotion_blocks(self):
        edge = {"strongest_evidence_tier": AUD.TIER3, "compatibility_level": "VERIFIED_EXACT"}
        audit = AUD.edge_status_audit([edge])
        self.assertFalse(audit["gate_pass"])
        self.assertEqual(audit["supplier_feed_only_verified_exact"], 1)

    def test_supplier_feed_edge_is_unknown(self):
        canon = [{"catalog_row_id": "d1", "brand": "Apple", "commercial_model": "iPhone 13"}]
        idx = AR.build_index(canon)
        feed = {"products": [{"id": 1, "handle": "p1", "title": "Case for iPhone 13", "variants": [{"id": 2}]}]}
        d = tempfile.mkdtemp(); fp = os.path.join(d, "feed.json"); json.dump(feed, open(fp, "w"))
        result = PFI.import_feed(fp, "shopify", "Acme", "https://acme.test/products.json",
                                 "case_accessory_supplier", "CASE", idx, "sp_acme", d)
        self.assertEqual(result["_edges"][0]["compatibility_level"], "UNKNOWN_MISSING_DATA")
        self.assertEqual(result["_edges"][0]["verification_status"], "UNVERIFIED")

    def test_high_claim_anomaly_over_50(self):
        title = " / ".join(f"iPhone {n}" for n in range(1, 53))
        feed = {"products": [{"id": 1, "handle": "many", "title": title}]}
        idx = AR.build_index([])
        result = AUD.feed_integrity(feed, "shopify", "Acme", "https://acme.test/products.json",
                                    "case_accessory_supplier", "CASE", idx)
        self.assertEqual(result["metrics"]["high_claim_products"], 1)


class TestExtractionHardening(unittest.TestCase):
    def test_storage_year_spec_not_a_model(self):
        self.assertEqual(PFI.extract_models("iPhone 13 128GB case"), ["iPhone 13"])
        self.assertEqual(PFI.extract_models("Galaxy S24 5000mAh 108MP"), ["Galaxy S24"])
        self.assertEqual(PFI.extract_models("2023 collection for iPhone 15"), ["iPhone 15"])
        self.assertEqual(PFI.extract_models("Universal 6.7 inch pouch"), [])

    def test_proplus_not_split_and_variants_distinct(self):
        self.assertEqual(PFI.extract_models("realme 12 Pro+ 256GB"), ["realme 12 Pro+"])
        self.assertEqual(PFI.extract_models("Galaxy S24+ case"), ["Galaxy S24+"])
        # base / Plus / Pro / Pro Max / Ultra stay distinct
        got = set(PFI.extract_models("iPhone 15 iPhone 15 Plus iPhone 15 Pro iPhone 15 Pro Max"))
        self.assertEqual(got, {"iPhone 15", "iPhone 15 Plus", "iPhone 15 Pro", "iPhone 15 Pro Max"})

    def test_4g_5g_remain_distinct(self):
        self.assertIn("Redmi Note 11 4G 5G", PFI.extract_models("Redmi Note 11 4G 5G film"))

    def test_accessories_and_brand_only_produce_no_model(self):
        for t in ("Samsung Phone Cases", "Galaxy Earbuds Plus", "Wireless charger cable", "microfiber cloth"):
            self.assertEqual(PFI.extract_models(t), [], t)

    def test_tier3_edge_level_in_allowed_set(self):
        allowed = {"UNKNOWN_MISSING_DATA", "LIKELY_COMPATIBLE", "PARTIAL_FIT", "NOT_COMPATIBLE"}
        canon = [{"catalog_row_id": "d1", "brand": "Apple", "commercial_model": "iPhone 13"}]
        idx = AR.build_index(canon)
        feed = {"products": [{"id": 1, "handle": "p1", "title": "Case for iPhone 13", "variants": [{"id": 2}]}]}
        d = tempfile.mkdtemp(); fp = os.path.join(d, "feed.json"); json.dump(feed, open(fp, "w"))
        res = PFI.import_feed(fp, "shopify", "Acme", "https://acme.test/products.json",
                             "case_accessory_supplier", "CASE", idx, "sp_acme", d)
        self.assertIn(res["_edges"][0]["compatibility_level"], allowed)
        self.assertEqual(res["_edges"][0]["compatibility_type"], "CASE_FIT")   # semantic type per category


if __name__ == "__main__":
    unittest.main()
