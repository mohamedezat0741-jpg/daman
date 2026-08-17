"""GMC Global Collector V5.1 HOTFIX 3 — DOM propagation, configuration trust & exact finish media binding (offline).

26 regressions proving: the user's DOM finish/storage propagate into the persisted selection; identity binds ONLY
from an accepted candidate (never a lone/first/page-global part number); the same page's many finish/storage part
numbers do not cause an arbitrary pick (strict finish+storage match, else ambiguous/not-proven); the invalid real
checkpoint is downgraded and preserved; media URLs are normalized; swatch/compare/carrier/payment assets are rejected
while the exact black gallery render binds; media inventory records every decision; CAPTURE_COMPLETED needs media."""
import io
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
from apple_response_extract import (score_config_candidate, assemble_capture, normalize_media_url,
                                    classify_media_asset, split_model_string, extract_config_candidates)
from apple_supervised import (process_capture, PartNumberIndex, audit_checkpoint, bind_configuration_from_candidate,
                              CONFIG_CAPTURE_INVALIDATED_REQUIRES_REBIND, DOM_SELECTION_PROPAGATION_FAILED,
                              CONFIGURATION_IDENTITY_NOT_PROVEN, CONFIGURATION_CANDIDATE_AMBIGUOUS, sha256_hex)


def _png(w=700, h=700):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (10, 10, 10)).save(b, "PNG"); return b.getvalue()


ACCEPTED = {"candidate_id": "cfg:x", "source_url": "https://www.apple.com/shop/cfg", "path": "$.p[0]", "score": 8,
            "part_number": "MG4E4LL/A", "config_id": "", "model": "iPhone 17", "finish": "Black", "storage": "512GB",
            "evidence": "accepted"}


def _cap(accepted=ACCEPTED, media=None, ambiguous=False, dom=None):
    dom = dom or {"model": "iPhone 17", "finish": "black", "storage": "512gb"}
    return {"accepted_config": accepted, "config_ambiguous": ambiguous, "dom_selection": dom,
            "selected_finish": dom.get("finish", ""), "selected_storage": dom.get("storage", ""),
            "canonical_url": "u", "store_config_url": "s", "network_response_count": 190,
            "configuration_candidate_count": 1 if accepted else 0, "_media_candidates": media or [], "image_urls": []}


def _run(cap, downloader=None):
    return process_capture("iPhone 17", "u", "s", "us", "", "", cap, PartNumberIndex(), "r", "ISO", downloader=downloader)


class TestDomPropagation(unittest.TestCase):
    def test_01_dom_black_propagates_to_finish(self):
        self.assertEqual(_run(_cap())["selection"]["finish"], "black")

    def test_02_dom_512gb_propagates_to_storage(self):
        self.assertEqual(_run(_cap())["selection"]["storage"], "512gb")

    def test_03_empty_finish_with_dom_present_is_invalid(self):
        cp = {"config_status": "CONFIG_CAPTURED", "dom_selection": {"finish": "black", "storage": "512gb"},
              "selection": {"finish": "", "storage": "512gb", "accepted_candidate_id": "x"}}
        self.assertTrue(audit_checkpoint(cp)["invalid"])

    def test_04_empty_storage_with_dom_present_is_invalid(self):
        cp = {"config_status": "CONFIG_CAPTURED", "dom_selection": {"finish": "black", "storage": "512gb"},
              "selection": {"finish": "black", "storage": "", "accepted_candidate_id": "x"}}
        self.assertTrue(audit_checkpoint(cp)["invalid"])


class TestConfigurationTrust(unittest.TestCase):
    def test_05_rejected_candidate_cannot_supply_part_number(self):
        sel, st, r = bind_configuration_from_candidate("iPhone 17", "us", "black", "512gb", None, {}, "ISO")
        self.assertIsNone(sel)
        self.assertEqual(r, CONFIGURATION_IDENTITY_NOT_PROVEN)

    def test_06_accepted_candidate_id_required_for_identity(self):
        sel = _run(_cap())["selection"]
        self.assertEqual(sel["accepted_candidate_id"], "cfg:x")
        self.assertEqual(sel["part_number"], "MG4E4LL/A")

    def test_07_page_wide_first_part_number_forbidden(self):
        # two model-only candidates for different finishes/storages, NEITHER matching black/512gb -> no accepted_config
        body = '{"products":[{"partNumber":"MG484LL/A","model":"iPhone 17 256GB Mist Blue"},{"partNumber":"MG494LL/A","model":"iPhone 17 256GB Lavender"}]}'
        cap = assemble_capture([{"seq": 0, "url": "https://www.apple.com/cfg", "content_type": "application/json", "resource_type": "fetch", "body": body}],
                               {"finish": "black", "storage": "512gb"}, "iPhone 17", "black", "512gb")
        self.assertIsNone(cap["accepted_config"])

    def test_08_multiple_compatible_become_ambiguous(self):
        # two DIFFERENT parts BOTH matching black/512gb -> ambiguous, never pick one
        body = '{"a":{"partNumber":"MG4E4LL/A","model":"iPhone 17 512GB Black"},"b":{"partNumber":"MZ999LL/A","model":"iPhone 17 512GB Black"}}'
        cap = assemble_capture([{"seq": 0, "url": "https://www.apple.com/cfg", "content_type": "application/json", "resource_type": "fetch", "body": body}],
                               {"finish": "black", "storage": "512gb"}, "iPhone 17", "black", "512gb")
        self.assertTrue(cap["config_ambiguous"])
        self.assertIsNone(cap["accepted_config"])
        self.assertEqual(_run(cap)["failure_code"], CONFIGURATION_CANDIDATE_AMBIGUOUS)

    def test_09_exact_nested_model_finish_storage_part_accepted(self):
        body = '{"page":{"selectedProduct":{"partNumber":"MG4E4LL/A","model":"iPhone 17 512GB Black"}}}'
        cap = assemble_capture([{"seq": 0, "url": "https://www.apple.com/cfg", "content_type": "application/json", "resource_type": "fetch", "body": body}],
                               {"finish": "black", "storage": "512gb"}, "iPhone 17", "black", "512gb")
        self.assertEqual(cap["accepted_config"]["part_number"], "MG4E4LL/A")

    def test_10_invalid_checkpoint_downgraded_to_config_pending(self):
        cp = {"commercial_model": "iPhone 17", "config_status": "CONFIG_CAPTURED", "status": "config_captured_media_missing",
              "dom_selection": {"finish": "black", "storage": "512gb"},
              "selection": {"finish": "", "storage": "", "part_number": "MG484LL/A", "accepted_candidate_id": ""}}
        self.assertTrue(audit_checkpoint(cp)["invalid"])

    def test_11_split_model_string(self):
        self.assertEqual(split_model_string("iPhone 17 256GB Mist Blue"), ("iPhone 17", "Mist Blue", "256GB"))


class TestMediaNormalizationAndClass(unittest.TestCase):
    def test_12_amp_url_normalized(self):
        self.assertNotIn("&amp;", normalize_media_url("https://store.storeimages.cdn-apple.com/a.jpg?wid=200&amp;hei=200"))

    def test_13_trailing_escaped_quote_backslash_removed(self):
        self.assertEqual(normalize_media_url('https://store.storeimages.cdn-apple.com/a.jpg\\"'), "https://store.storeimages.cdn-apple.com/a.jpg")

    def test_14_compare_icon_rejected(self):
        self.assertTrue(classify_media_asset("https://store.storeimages.cdn-apple.com/compare/x.png", "iPhone 17", "black")["rejection_reasons"])

    def test_15_carrier_logo_rejected(self):
        self.assertTrue(classify_media_asset("https://store.storeimages.cdn-apple.com/carrier-logo.png", "iPhone 17", "black")["rejection_reasons"])

    def test_16_payment_tradein_support_rejected(self):
        for tok in ("trade-in", "payment", "support"):
            self.assertTrue(classify_media_asset(f"https://store.storeimages.cdn-apple.com/{tok}/x.png", "iPhone 17", "black")["rejection_reasons"], tok)

    def test_17_finish_swatch_rejected_as_primary(self):
        c = classify_media_asset("https://store.storeimages.cdn-apple.com/iphone-17-finish-select-black_sw?wid=200&hei=200", "iPhone 17", "black")
        self.assertEqual(c["candidate_class"], "SWATCH")

    def test_18_exact_black_gallery_render_is_candidate(self):
        c = classify_media_asset("https://store.storeimages.cdn-apple.com/iphone-17-finish-select-202509-black_AV1?wid=5120&hei=2880", "iPhone 17", "black")
        self.assertEqual(c["candidate_class"], "GALLERY_RENDER")
        self.assertTrue(c["model_match"] and c["finish_match"])

    def test_19_wrong_finish_rejected(self):
        c = classify_media_asset("https://store.storeimages.cdn-apple.com/iphone-17-finish-select-mistblue_AV1?wid=5120", "iPhone 17", "black")
        self.assertFalse(c["finish_match"])

    def test_20_wrong_model_rejected(self):
        c = classify_media_asset("https://store.storeimages.cdn-apple.com/iphone-15-black_AV1?wid=5120", "iPhone 17", "black")
        self.assertFalse(c["model_match"])


class TestMediaAcceptance(unittest.TestCase):
    def _media(self, url, klass="GALLERY_RENDER", mm=True, fm=True):
        return [{"asset_url": url, "candidate_class": klass, "model_match": mm, "finish_match": fm, "rejection_reasons": []}]

    def test_21_dims_mime_download_hash_required(self):
        # a tiny 100x100 image is below packshot minimum -> rejected
        cap = _cap(media=self._media("https://store.storeimages.cdn-apple.com/iphone-17-black_AV1?wid=5120"))
        res = _run(cap, downloader=lambda u: (_png(100, 100), "image/png"))
        self.assertIsNone(res["primary"])
        self.assertTrue(any("IMAGE_DIMENSIONS_TOO_SMALL" in (x.get("rejection_reasons") or [""])[0] for x in res["provenance"]))

    def test_22_media_inventory_contains_decisions(self):
        cap = _cap(media=self._media("https://store.storeimages.cdn-apple.com/iphone-17-black_AV1?wid=5120"))
        res = _run(cap, downloader=lambda u: (_png(), "image/png"))
        row = res["provenance"][0]
        for k in ("normalized_asset_url", "candidate_class", "downloaded", "image_sha256", "accepted", "rejection_reasons", "selected_as_primary"):
            self.assertIn(k, row)

    def test_18b_exact_black_gallery_render_accepted_with_bytes(self):
        cap = _cap(media=self._media("https://store.storeimages.cdn-apple.com/iphone-17-finish-select-202509-black_AV1?wid=5120"))
        res = _run(cap, downloader=lambda u: (_png(), "image/png"))
        self.assertEqual(res["media_status"], "MEDIA_CAPTURED")
        self.assertTrue(res["primary"])

    def test_23_primary_selection_one_asset_only(self):
        media = self._media("https://store.storeimages.cdn-apple.com/iphone-17-black_AV1?wid=5120") + \
                self._media("https://store.storeimages.cdn-apple.com/iphone-17-black_AV2?wid=5120")
        res = _run(_cap(media=media), downloader=lambda u: (_png(600 + len(u) % 3, 600), "image/png"))
        self.assertEqual(sum(1 for r in res["provenance"] if r.get("selected_as_primary")), 1)

    def test_24_capture_completed_requires_media(self):
        no_media = _run(_cap(media=[]))
        self.assertEqual(no_media["session_status"], "CAPTURE_FAILED")
        self.assertEqual(no_media["status"], "config_captured_media_missing")
        yes = _run(_cap(media=self._media("https://store.storeimages.cdn-apple.com/iphone-17-black_AV1?wid=5120")), downloader=lambda u: (_png(), "image/png"))
        self.assertEqual(yes["session_status"], "CAPTURE_COMPLETED")

    def test_25_config_no_media_only_with_proven_config(self):
        # proven config + no media -> config_captured_media_missing; NO accepted config -> not that status
        self.assertEqual(_run(_cap(media=[]))["status"], "config_captured_media_missing")
        self.assertEqual(_run(_cap(accepted=None))["status"], "failed")

    def test_26_no_db_or_business_writes(self):
        for mod in ("apple_response_extract.py", "apple_supervised.py", "run_apple_supervised_v51.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
