"""GMC Global Collector V5.1 HOTFIX 2 — response classification, configuration/media extraction & runtime timestamps.

30 regressions proving the 156-response run now yields real candidates: extensionless CDN images are inventoried and
become media candidates; configuration is extracted from JSON/fetch/HTML-script/JS with recursive path tracking;
Watch/wrong-variant candidates are rejected; a lone part number is not enough; DOM establishes selection but never
confirms identity alone; live timestamps are real UTC (never epoch) while --fixture stays deterministic; the safe
response inventory carries no cookies/auth; failure rows carry inventory paths + counts."""
import contextlib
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

import apple_response_extract as E
from apple_response_extract import (parse_type_for, extract_config_candidates, score_config_candidate,
                                    extract_media_candidates, extract_dom_selection, assemble_capture, inventory_row)
from apple_supervised import now_iso, is_epoch, assert_live_timestamps, _FIXTURE_ISO, RUNTIME_TIMESTAMP_INVALID
import run_apple_supervised_v51 as R


def _cfg_body(model="iPhone 17", part="MW5G3", finish="Cosmic Orange", storage="256GB"):
    return json.dumps({"page": {"selectedProduct": {"partNumber": part, "model": model, "finish": finish, "storage": storage}}})


class TestTimestamps(unittest.TestCase):
    def test_01_live_timestamp_not_epoch(self):
        self.assertFalse(now_iso(fixture=False).startswith("1970"))

    def test_02_fixture_timestamp_deterministic(self):
        self.assertEqual(now_iso(fixture=True), _FIXTURE_ISO)
        self.assertFalse(is_epoch(_FIXTURE_ISO))

    def test_03_invalid_epoch_in_live_fails_visibly(self):
        with self.assertRaises(ValueError) as cm:
            assert_live_timestamps([{"commercial_model": "iPhone 17", "startedAtIso": "1970-01-01T00:00:00Z"}], fixture=False)
        self.assertIn(RUNTIME_TIMESTAMP_INVALID, str(cm.exception))

    def test_03b_epoch_allowed_under_fixture(self):
        assert_live_timestamps([{"startedAtIso": "1970-01-01T00:00:00Z"}], fixture=True)   # no raise


class TestResponseClassification(unittest.TestCase):
    def test_04_image_resource_is_inventoried(self):
        cap = assemble_capture([{"seq": 0, "url": "https://store.storeimages.cdn-apple.com/x", "content_type": "image/webp", "resource_type": "image"}], {}, "iPhone 17")
        self.assertEqual(cap["_inventory"][0]["parse_type"], "IMAGE")

    def test_05_extensionless_image_becomes_media_candidate(self):
        cap = assemble_capture([{"seq": 0, "url": "https://store.storeimages.cdn-apple.com/hero-noext", "content_type": "image/webp", "resource_type": "image"}], {}, "iPhone 17")
        self.assertIn("https://store.storeimages.cdn-apple.com/hero-noext", cap["image_urls"])

    def test_06_image_url_with_query_string_handled(self):
        media = extract_media_candidates([], [{"body": '"img":"https://store.storeimages.cdn-apple.com/a.jpg?wid=200&hei=200"', "source_type": "xhr"}], None)
        self.assertTrue(any("wid=200" in m["asset_url"] for m in media))

    def test_21_inventory_contains_safe_metadata(self):
        row = inventory_row(0, "https://www.apple.com/x", 200, "fetch", "application/json")
        for k in ("url", "http_status", "resource_type", "content_type", "parse_type", "official_apple_host"):
            self.assertIn(k, row)

    def test_22_inventory_excludes_cookies_auth(self):
        row = inventory_row(0, "https://www.apple.com/x", 200, "fetch", "application/json")
        blob = json.dumps(row).lower()
        for secret in ("cookie", "authorization", "set-cookie", "token", "password"):
            self.assertNotIn(secret, blob)

    def test_23_debug_summary_includes_counts(self):
        cap = assemble_capture([{"seq": 0, "url": "https://www.apple.com/a.js", "content_type": "application/javascript", "resource_type": "script", "body": "x=1"}], {}, "iPhone 17")
        self.assertIn("script", cap["resource_type_counts"])
        self.assertIn("application/javascript", cap["content_type_counts"])


class TestConfigExtraction(unittest.TestCase):
    def test_07_json_xhr_config_found(self):
        c = extract_config_candidates(_cfg_body(), "JSON", "u", "xhr")
        self.assertTrue(any(x["part_number"] == "MW5G3" for x in c))

    def test_08_json_fetch_config_found(self):
        c = extract_config_candidates(_cfg_body(), "JSON", "u", "fetch")
        self.assertTrue(c and c[0]["part_number"] == "MW5G3")

    def test_09_config_inside_html_script_found(self):
        html = f'<html><script type="application/ld+json">{_cfg_body()}</script></html>'
        c = extract_config_candidates(html, "HTML", "u", "document")
        self.assertTrue(any(x["part_number"] == "MW5G3" for x in c))

    def test_10_config_inside_javascript_found(self):
        js = 'window.state = {"selectedProduct":{"partNumber":"MW5G3","model":"iPhone 17"}};'
        c = extract_config_candidates(js, "JAVASCRIPT", "u", "script")
        self.assertTrue(any(x["part_number"] == "MW5G3" for x in c))

    def test_11_recursive_nested_part_number_with_path(self):
        body = json.dumps({"a": {"b": {"c": {"partNumber": "MW5G3", "model": "iPhone 17"}}}})
        c = extract_config_candidates(body, "JSON", "u", "xhr")
        self.assertTrue(any(x["part_number"] == "MW5G3" and "a.b.c" in x["path"] for x in c))

    def test_12_nested_config_id_with_path(self):
        body = json.dumps({"x": {"productId": "ABCD-1234", "model": "iPhone 17"}})
        c = extract_config_candidates(body, "JSON", "u", "xhr")
        self.assertTrue(any(x["config_id"] == "ABCD-1234" and "x" in x["path"] for x in c))

    def test_13_unrelated_watch_rejected(self):
        cand = {"source_url": "u", "source_type": "x", "path": "$.nav", "part_number": "MX2X3", "config_id": "", "model": "", "finish": "", "storage": "", "context": "apple watch series 10"}
        self.assertFalse(score_config_candidate(cand, "iPhone 17")["accepted"])

    def test_14_wrong_variant_rejected(self):
        cand = {"source_url": "u", "source_type": "x", "path": "p", "part_number": "MZ9Q3", "config_id": "", "model": "iPhone 17 Pro", "finish": "", "storage": "", "context": "iphone 17 pro"}
        r = score_config_candidate(cand, "iPhone 17")
        self.assertFalse(r["accepted"])
        self.assertTrue(any("different variant" in x for x in r["rejection_reasons"]))

    def test_15_correct_model_finish_storage_accepted(self):
        cand = extract_config_candidates(_cfg_body(), "JSON", "u", "fetch")[0]
        r = score_config_candidate(cand, "iPhone 17", "Cosmic Orange", "256GB")
        self.assertTrue(r["accepted"])

    def test_20_candidate_rejection_reason_persisted(self):
        cand = {"source_url": "u", "source_type": "x", "path": "p", "part_number": "MW5G3", "config_id": "", "model": "", "finish": "", "storage": "", "context": ""}
        r = score_config_candidate(cand, "iPhone 17")
        self.assertFalse(r["accepted"])
        self.assertTrue(r["rejection_reasons"])   # lone part number -> documented reason

    def test_25_156_generic_no_config_fails_honestly(self):
        resp = [{"seq": i, "url": f"https://www.apple.com/{i}.js", "content_type": "application/javascript", "resource_type": "script", "body": "x=1"} for i in range(156)]
        cap = assemble_capture(resp, {}, "iPhone 17")
        self.assertEqual(cap["configuration_candidate_count"], 0)


class TestDomSelection(unittest.TestCase):
    def test_16_dom_selected_finish_extracted(self):
        d = extract_dom_selection({"heading": "iPhone 17", "selected": [{"data_autom": "dimensionColor", "label": "Cosmic Orange"}]})
        self.assertEqual(d["finish"], "Cosmic Orange")

    def test_17_dom_selected_storage_extracted(self):
        d = extract_dom_selection({"heading": "iPhone 17", "selected": [{"data_autom": "dimensionCapacity", "label": "256GB"}]})
        self.assertEqual(d["storage"], "256GB")

    def test_18_dom_model_heading_extracted(self):
        d = extract_dom_selection({"heading": "Buy iPhone 17 Pro", "selected": []})
        self.assertEqual(d["model"], "iPhone 17 Pro")

    def test_19_dom_alone_does_not_mark_exact_identity(self):
        # DOM says iPhone 17 + finish + storage, but NO configuration response -> no part number / config id captured
        dom = {"heading": "iPhone 17", "selected": [{"data_autom": "dimensionColor", "label": "Cosmic Orange"},
                                                    {"data_autom": "dimensionCapacity", "label": "256GB"}]}
        cap = assemble_capture([{"seq": 0, "url": "https://www.apple.com/a.js", "content_type": "application/javascript", "resource_type": "script", "body": "x=1"}], dom, "iPhone 17")
        self.assertEqual(cap["part_number"], "")
        self.assertEqual(cap["configuration_candidate_count"], 0)


class TestMediaAndIntegration(unittest.TestCase):
    def test_27_media_url_embedded_in_json_discovered(self):
        media = extract_media_candidates([], [{"body": '{"heroImage":"https://store.storeimages.cdn-apple.com/x/iphone-17.jpg"}', "source_type": "xhr"}], None)
        self.assertTrue(any("iphone-17.jpg" in m["asset_url"] for m in media))

    def test_28_srcset_media_discovered(self):
        media = extract_media_candidates([], [], {"srcset": ["https://store.storeimages.cdn-apple.com/a.jpg 1x, https://store.storeimages.cdn-apple.com/b.jpg 2x"]})
        urls = [m["asset_url"] for m in media]
        self.assertIn("https://store.storeimages.cdn-apple.com/a.jpg", urls)
        self.assertIn("https://store.storeimages.cdn-apple.com/b.jpg", urls)

    def test_29_css_background_image_discovered(self):
        media = extract_media_candidates([], [], {"bg": ["url('https://store.storeimages.cdn-apple.com/bg.jpg')"]})
        self.assertTrue(any("bg.jpg" in m["asset_url"] for m in media))

    def test_24_failure_row_includes_inventory_paths_and_counts(self):
        with tempfile.TemporaryDirectory() as t:
            canon = {"iPhone 17": {"canonical_name": "iPhone 17", "canonical_url": "https://www.apple.com/iphone-17/",
                                   "store_url": "https://www.apple.com/shop/buy-iphone/iphone-17", "variant": "base",
                                   "generation": "17", "region": "us", "status": "APPLE_IDENTITY_AMBIGUOUS"}}
            from apple_supervised import PartNumberIndex
            res = R.attempt_model(None, "iPhone 17", canon, "us", PartNumberIndex(), "run-x", "", "", False, "real-156-negative")
            with contextlib.redirect_stdout(io.StringIO()):
                R.persist_attempt(t, res, False)
            frow = R.read_jsonl(os.path.join(t, R.FAILED))[0]
            self.assertIn("response_inventory_path", frow)
            self.assertIn("resource_type_counts", frow)
            self.assertEqual(frow["error_code"], "NO_CONFIGURATION_RESPONSE_FOUND")
            self.assertEqual(len(R.read_jsonl(os.path.join(t, R.INV_RESP))), 156)

    def test_26_exact_config_no_media_is_config_captured_media_missing(self):
        with tempfile.TemporaryDirectory() as t:
            canon = {"iPhone 17": {"canonical_name": "iPhone 17", "canonical_url": "u", "store_url": "s",
                                   "variant": "base", "generation": "17", "region": "us", "status": "APPLE_IDENTITY_AMBIGUOUS"}}
            from apple_supervised import PartNumberIndex
            res = R.attempt_model(None, "iPhone 17", canon, "us", PartNumberIndex(), "run-y", "", "", False, "real-156-positive")
            self.assertEqual(res["config_status"], "CONFIG_CAPTURED")
            self.assertEqual(res["status"], "config_captured_media_missing")

    def test_30_no_db_or_business_writes(self):
        for mod in ("apple_response_extract.py", "run_apple_supervised_v51.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
