"""Focused SCALE-02E endpoint-discovery tests: attribution/normalization, probe classification, and dedup counting
(no network, no Dev DB). Guards the endpoint-breadth gate against double-counting and non-endpoints."""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
GC = os.path.dirname(HERE)
MC = os.path.dirname(GC)
sys.path.insert(0, MC)
sys.path.insert(0, GC)

from inbox import sc02e_endpoint_discovery as ED


class TestNormalization(unittest.TestCase):
    def test_registrable_domain(self):
        self.assertEqual(ED.registrable_domain("https://www.zagg.com/cases/"), "zagg.com")
        self.assertEqual(ED.registrable_domain("shop.rewa.tech"), "rewa.tech")
        self.assertEqual(ED.registrable_domain("https://www.crazyparts.com.au/x"), "crazyparts.com.au")
        self.assertEqual(ED.registrable_domain("https://phoneparts.co.uk/"), "phoneparts.co.uk")
        self.assertEqual(ED.registrable_domain("https://zeespares.in/products.json"), "zeespares.in")

    def test_norm_host_strips_www_and_port(self):
        self.assertEqual(ED.norm_host("https://www.Benks.com:443/x"), "benks.com")


class TestClassifyProbe(unittest.TestCase):
    def test_usable_requires_products_json(self):
        self.assertTrue(ED.classify_probe(200, "application/json", 5)["usable"])
        self.assertTrue(ED.classify_probe(200, "application/json", 5)["is_endpoint"])

    def test_200_json_zero_products_is_not_endpoint(self):
        c = ED.classify_probe(200, "application/json", 0)
        self.assertFalse(c["usable"]); self.assertFalse(c["is_endpoint"])

    def test_200_html_is_not_endpoint(self):
        c = ED.classify_probe(200, "text/html", 0)
        self.assertFalse(c["is_endpoint"])

    def test_restricted_is_real_endpoint_but_unusable(self):
        for code in (401, 403, 429, 500):
            c = ED.classify_probe(code, "", 0)
            self.assertTrue(c["is_endpoint"]); self.assertFalse(c["usable"])

    def test_404_is_not_an_endpoint(self):
        self.assertFalse(ED.classify_probe(404, "", 0)["is_endpoint"])

    def test_timeout_is_real_endpoint_unusable(self):
        c = ED.classify_probe(0, "", 0)
        self.assertTrue(c["is_endpoint"]); self.assertFalse(c["usable"])


class TestDedupAndCount(unittest.TestCase):
    def test_redirect_dedup_key_uses_final_domain(self):
        self.assertEqual(ED.dedup_key("https://a.com/products.json", "https://b.com/products.json"), "b.com")
        self.assertEqual(ED.dedup_key("https://a.com/products.json", ""), "a.com")

    def test_is_duplicate_against_existing_and_seen(self):
        self.assertEqual(ED.is_duplicate("https://benks.com/products.json", "", ["benks.com"], set()), "benks.com")
        self.assertEqual(ED.is_duplicate("https://new.com/products.json", "", ["benks.com"], {"new.com"}), "new.com")
        self.assertEqual(ED.is_duplicate("https://fresh.com/products.json", "", ["benks.com"], set()), "")

    def test_count_discovered_dedups_and_excludes_nonendpoints(self):
        results = [
            {"organization": "A", "endpoint_url": "https://a.com/products.json", "final_url": "", "usable": True, "is_endpoint": True},
            {"organization": "A2", "endpoint_url": "https://a.com/wp-json/wc/store/products", "final_url": "", "usable": True, "is_endpoint": True},  # same domain -> dup
            {"organization": "B", "endpoint_url": "https://b.com/products.json", "final_url": "", "usable": True, "is_endpoint": True},
            {"organization": "C404", "endpoint_url": "https://c.com/products.json", "final_url": "", "usable": False, "is_endpoint": False},  # not endpoint
            {"organization": "Existing", "endpoint_url": "https://spigen.com/products.json", "final_url": "", "usable": True, "is_endpoint": True},  # already discovered
        ]
        counted = ED.count_discovered(results, ["spigen.com"])
        names = {c["organization"] for c in counted}
        self.assertEqual(names, {"A", "B"})           # A2 deduped, C404 excluded, Existing excluded
        self.assertEqual(len(counted), 2)

    def test_count_unusable_flag_includes_restricted(self):
        results = [{"organization": "R", "endpoint_url": "https://r.com/products.json", "final_url": "",
                    "usable": False, "is_endpoint": True}]
        self.assertEqual(len(ED.count_discovered(results, [])), 0)                       # default: usable only
        self.assertEqual(len(ED.count_discovered(results, [], count_unusable=True)), 1)  # opt-in restricted


if __name__ == "__main__":
    unittest.main()
