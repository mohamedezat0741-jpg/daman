"""GMC Global Collector V5.1 HOTFIX 4 — browser-context media download & exact primary completion (offline).

22 regressions proving: cached response bytes are preferred and the same logical asset (even with query-order-different
URLs) downloads once; browser-context download is used (not urllib) for supervised Apple media; content-type/bytes/
dimension gates with deterministic Fix-7 codes; exact black gallery render accepted, mist blue / carrier / payment
rejected; exactly one primary chosen by deterministic ranking; the original is saved in its real format with a PNG
Excel derivative and a saved-hash == evidence assertion; media-only resume never changes the proven configuration and
the aggregate missing-primary moves 8→7."""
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

from apple_supervised import (run_media_stage, save_primary_image, rank_primary_media, logical_asset_key,
                              SupervisedSelection, sha256_hex, IMAGE_HASH_MISMATCH, IMAGE_CONTENT_TYPE_INVALID,
                              IMAGE_DIMENSIONS_TOO_SMALL, BROWSER_CONTEXT_IMAGE_REQUEST_FAILED)
from aggregate_apple import build_apple_aggregate

CDN = "https://store.storeimages.cdn-apple.com/"


def _png(w=800, h=800):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (0, 0, 0)).save(b, "PNG"); return b.getvalue()


def _sel():
    return SupervisedSelection("iPhone 17", "17", "base", "black", "512gb", "us", "MG4E4LL/A", "", "u", "s", "", "", "", "", "ISO", accepted_candidate_id="cfg:x")


def _c(url, klass="GALLERY_RENDER", mm=True, fm=True, rej=None):
    d = {"asset_url": url, "candidate_class": klass, "model_match": mm, "finish_match": fm}
    if rej is not None:
        d["rejection_reasons"] = rej
    return d


class TestDownloadAndCache(unittest.TestCase):
    def test_01_cached_bytes_preferred(self):
        url = CDN + "iphone-17-black_AV1?wid=5120&hei=2880"
        cache = {logical_asset_key(url): {"sha256": "x", "size": 1, "mime": "image/png", "_data": _png()}}
        calls = []
        best, prov = run_media_stage("iPhone 17", _sel(), [_c(url)], downloader=lambda u: (calls.append(u), (_png(), "image/png"))[1], cache=cache)
        self.assertEqual(prov[0]["download_method"], "cache")
        self.assertEqual(calls, [])   # downloader NOT called

    def test_02_browser_context_downloader_used_not_urllib(self):
        # the supervised runner uses bs.browser_request (ctx.request.get) and never urllib for Apple media
        code = open(os.path.join(ROOT, "run_apple_supervised_v51.py"), encoding="utf-8").read()
        self.assertIn("bs.browser_request", code)
        resume = code[code.index("def _resume_media"):code.index("def _finalize")]
        self.assertNotIn("urllib", resume)

    def test_03_same_logical_asset_downloads_once(self):
        url = CDN + "a_AV1?wid=5120"
        calls = []
        run_media_stage("iPhone 17", _sel(), [_c(url), _c(url)], downloader=lambda u: (calls.append(u), (_png(), "image/png"))[1], cache={})
        self.assertEqual(len(calls), 1)   # second identical asset reused from cache

    def test_04_query_order_equivalent_urls_dedupe(self):
        a = CDN + "x_AV1?wid=5120&hei=2880"
        b = CDN + "x_AV1?hei=2880&wid=5120"
        self.assertEqual(logical_asset_key(a), logical_asset_key(b))
        calls = []
        run_media_stage("iPhone 17", _sel(), [_c(a), _c(b)], downloader=lambda u: (calls.append(u), (_png(), "image/png"))[1], cache={})
        self.assertEqual(len(calls), 1)

    def test_05_html_entities_normalized(self):
        from apple_response_extract import normalize_media_url
        self.assertNotIn("&amp;", normalize_media_url(CDN + "a.jpg?wid=200&amp;hei=200"))

    def test_06_webp_without_extension_accepted(self):
        best, prov = run_media_stage("iPhone 17", _sel(), [_c(CDN + "iphone-17-black_AV1?wid=5120")],
                                     downloader=lambda u: (_png(), "image/webp"), cache={})
        self.assertTrue(best)

    def test_07_content_type_mismatch_rejected(self):
        best, prov = run_media_stage("iPhone 17", _sel(), [_c(CDN + "iphone-17-black_AV1?wid=5120")],
                                     downloader=lambda u: (b"<html>", "text/html"), cache={})
        self.assertIsNone(best)
        self.assertIn(IMAGE_CONTENT_TYPE_INVALID, prov[0]["rejection_reasons"])

    def test_08_invalid_bytes_rejected(self):
        best, prov = run_media_stage("iPhone 17", _sel(), [_c(CDN + "iphone-17-black_AV1?wid=5120")],
                                     downloader=lambda u: (b"not-an-image", "image/png"), cache={})
        self.assertIsNone(best)

    def test_09_small_image_rejected(self):
        best, prov = run_media_stage("iPhone 17", _sel(), [_c(CDN + "iphone-17-black_AV1?wid=5120")],
                                     downloader=lambda u: (_png(100, 100), "image/png"), cache={})
        self.assertIsNone(best)
        self.assertIn(IMAGE_DIMENSIONS_TOO_SMALL, prov[0]["rejection_reasons"])


class TestClassificationAndPrimary(unittest.TestCase):
    def test_10_exact_black_gallery_render_accepted(self):
        best, _ = run_media_stage("iPhone 17", _sel(), [_c(CDN + "iphone-17-finish-select-202509-black_AV1?wid=5120")],
                                  downloader=lambda u: (_png(), "image/png"), cache={})
        self.assertTrue(best)
        self.assertEqual(best["candidate_class"], "GALLERY_RENDER")

    def test_11_mist_blue_rejected_for_black(self):
        best, prov = run_media_stage("iPhone 17", _sel(), [_c(CDN + "iphone-17-mistblue_AV1?wid=5120", fm=False)],
                                     downloader=lambda u: (_png(), "image/png"), cache={})
        self.assertIsNone(best)
        self.assertTrue(any("wrong finish" in r for r in prov[0]["rejection_reasons"]))

    def test_12_carrier_payment_tradein_rejected(self):
        cands = [_c(CDN + "carrier-logo.png", rej=["carrier"]), _c(CDN + "payment/x.png", rej=["payment"])]
        best, prov = run_media_stage("iPhone 17", _sel(), cands, downloader=lambda u: (_png(), "image/png"), cache={})
        self.assertIsNone(best)

    def test_13_one_primary_only(self):
        cands = [_c(CDN + "iphone-17-black_AV1?wid=5120"), _c(CDN + "iphone-17-black_AV2?wid=5120")]
        best, prov = run_media_stage("iPhone 17", _sel(), cands, downloader=lambda u: (_png(700, 700), "image/png"), cache={})
        self.assertEqual(sum(1 for p in prov if p["selected_as_primary"]), 1)

    def test_14_primary_ranking_deterministic(self):
        front = {"candidate_class": "FRONT", "width": 600, "height": 600, "source_url": "f"}
        gallery = {"candidate_class": "GALLERY_RENDER", "width": 5120, "height": 2880, "source_url": "g"}
        comp = {"candidate_class": "COMPOSITION", "width": 500, "height": 500, "source_url": "c"}
        self.assertEqual(rank_primary_media([gallery, front, comp])["candidate_class"], "COMPOSITION")
        self.assertEqual(rank_primary_media([gallery, front])["candidate_class"], "FRONT")


class TestSaveAndSnapshot(unittest.TestCase):
    def test_15_16_17_original_excel_and_hash(self):
        with tempfile.TemporaryDirectory() as t:
            data = _png()
            saved = save_primary_image(t, data, sha256_hex(data))
            self.assertTrue(os.path.exists(saved["original_path"]))              # 15 original saved
            self.assertTrue(saved["original_path"].endswith(".png"))             # real format
            self.assertTrue(os.path.exists(saved["excel_path"]) and saved["excel_path"].endswith(".png"))  # 16 excel derivative
            self.assertTrue(saved["saved_hash_matches"])                          # 17 saved hash == evidence
            self.assertEqual(sha256_hex(open(saved["original_path"], "rb").read()), saved["image_sha256"])

    def test_17b_hash_mismatch_raises(self):
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(ValueError) as cm:
                save_primary_image(t, _png(), "deadbeef")
            self.assertIn(IMAGE_HASH_MISMATCH, str(cm.exception))

    def test_18_resume_media_does_not_change_configuration(self):
        code = open(os.path.join(ROOT, "run_apple_supervised_v51.py"), encoding="utf-8").read()
        resume = code[code.index("def _resume_media"):code.index("def _finalize")]
        for banned in ("score_config_candidate", "bind_configuration", "assemble_capture"):
            self.assertNotIn(banned, resume)   # resume never rescores/rebinds the configuration

    def test_19_prior_attempts_preserved(self):
        code = open(os.path.join(ROOT, "run_apple_supervised_v51.py"), encoding="utf-8").read()
        resume = code[code.index("def _resume_media"):code.index("def _finalize")]
        self.assertIn('cp.get("provenance") or []', resume)   # appends, never replaces prior provenance

    def test_20_21_missing_primary_moves_8_to_7(self):
        # 8 canonical, 1 with primary -> missing 7 (mirrors iPhone 17 gaining a primary)
        canon = [{"canonical_name": f"iPhone {n}", "variant": "base", "generation": str(n), "region": "us",
                  "canonical_url": f"u{n}", "status": "APPLE_IDENTITY_AMBIGUOUS"} for n in range(10, 18)]
        with tempfile.TemporaryDirectory() as t:
            rep0 = build_apple_aggregate(canon, [], os.path.join(t, "a0"))
            rep1 = build_apple_aggregate(canon, [{"commercial_model": "iPhone 17", "image_sha256": "s"}], os.path.join(t, "a1"))
            self.assertEqual(rep0["missing_primary"], 8)
            self.assertEqual(rep1["missing_primary"], 7)
            self.assertEqual(rep1["current_with_primary_packshot"], 1)

    def test_22_no_db_or_business_writes(self):
        for mod in ("apple_supervised.py", "run_apple_supervised_v51.py", "apple_response_extract.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
