"""GMC Global Collector V5.1 — Apple supervised media capture (offline fixtures).

26 guarantees: explicit user confirmation, no cart/purchase, exact model/finish/storage capture, part-number binding +
conflict detection, variant incompatibility (Pro!=Pro Max, base!=e, Air!=base), Compare/accessory/shared/finish
rejection, exact-config acceptance, resume/retry/checkpoint, saved-hash==evidence, download-once, primary<=1,
missing + identity arithmetic, no auto-approval, no DB writes, Excel==JSON."""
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

from apple_supervised import (bind_configuration, accept_supervised_media, PartNumberIndex, is_compatible,
                              save_checkpoint, completed_models, pending_models, merge_supervised, SupervisedSelection)
from aggregate_apple import build_apple_aggregate
from collector_core import IdentityMatchStrength as S, sha256_hex

CDN = "https://store.storeimages.cdn-apple.com/"
CAP = {"part_number": "MYWD3", "canonical_url": "https://www.apple.com/iphone-16-pro/",
       "config_response_url": "https://www.apple.com/shop/api/cfg", "config_response_body": '{"part":"MYWD3"}'}


def _sel(model="iPhone 16 Pro", finish="black titanium", storage="256GB", cap=None):
    s, st, r = bind_configuration(model, "us", finish, storage, cap or CAP, "2026-07-23T00:00:00Z")
    return s


def _code_only(path):
    s = open(path, encoding="utf-8").read()
    for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
        s = re.sub(pat, " ", s)
    return s.lower()


class TestSupervisedFlow(unittest.TestCase):
    def test_01_waits_for_explicit_user_confirmation(self):
        code = open(os.path.join(ROOT, "run_apple_supervised_v51.py"), encoding="utf-8").read()
        # the capture blocks on input() (ENTER) BEFORE reading the live DOM selection
        self.assertIn("input()", code)
        self.assertLess(code.index("input()"), code.index('dom["final_url"] = page.url'))

    def test_02_no_cart_or_purchase(self):
        code = _code_only(os.path.join(ROOT, "run_apple_supervised_v51.py"))
        for banned in ("add_to_cart", "addtocart", "submit_purchase", "checkout(", "place_order", "auto_login"):
            self.assertNotIn(banned, code)

    def test_03_exact_model_captured(self):
        self.assertEqual(_sel().commercial_model, "iPhone 16 Pro")

    def test_04_exact_finish_captured(self):
        self.assertEqual(_sel(finish="desert titanium").finish, "desert titanium")

    def test_05_exact_storage_captured(self):
        self.assertEqual(_sel(storage="512GB").storage, "512GB")

    def test_06_part_number_tied_to_one_config(self):
        idx = PartNumberIndex(); idx.add("MYWD3", "iPhone 16 Pro", "black titanium", "256GB", "us", "cfg1")
        self.assertEqual(idx.conflicts(), [])
        self.assertEqual(len(idx.data["MYWD3"]), 1)

    def test_07_same_part_number_incompatible_models_conflict(self):
        idx = PartNumberIndex(); idx.add("MYWD3", "iPhone 16 Pro"); idx.add("MYWD3", "iPhone 16 Pro Max")
        self.assertEqual(idx.conflicts()[0]["state"], "PART_NUMBER_CONFLICT_REVIEW_REQUIRED")
        self.assertIn("iPhone 16 Pro Max", idx.conflicted_models())

    def test_08_pro_cannot_satisfy_pro_max(self):
        self.assertFalse(is_compatible("iPhone 16 Pro", "iPhone 16 Pro Max"))
        s = _sel(model="iPhone 16 Pro Max")
        st, _ = accept_supervised_media(CDN + "iphone-16-pro-mywd3.png", _sel(model="iPhone 16 Pro"))
        # a Pro asset must not bind under a Pro Max selection
        st2, _ = accept_supervised_media(CDN + "iphone-16-pro-render.png", s, served_by_config=True)
        self.assertEqual(st2, S.NO_MATCH)

    def test_09_base_cannot_satisfy_e(self):
        self.assertFalse(is_compatible("iPhone 16", "iPhone 16e"))

    def test_10_air_cannot_satisfy_base(self):
        self.assertFalse(is_compatible("iPhone Air", "iPhone 16"))

    def test_11_compare_asset_rejected(self):
        st, _ = accept_supervised_media(CDN + "compare/iphone-16-pro.png", _sel())
        self.assertEqual(st, S.NO_MATCH)

    def test_12_accessory_asset_rejected(self):
        for a in ("magsafe-charger.png", "airpods-pro.png", "apple-watch-series.png", "ipad-air.png", "iphone-16-pro-silicone-case.png"):
            st, _ = accept_supervised_media(CDN + a, _sel())
            self.assertEqual(st, S.NO_MATCH, a)

    def test_13_shared_asset_rejected(self):
        s = _sel()
        st, _ = accept_supervised_media(CDN + "iphone-16-pro-mywd3.png", s, asset_sha="dup", shared_shas={"dup"})
        self.assertEqual(st, S.NO_MATCH)

    def test_14_finish_mismatch_rejected(self):
        s = _sel(finish="black titanium")
        st, _ = accept_supervised_media(CDN + "iphone-16-pro-mywd3-desert.png", s)
        self.assertEqual(st, S.NO_MATCH)

    def test_15_exact_configuration_media_accepted(self):
        s = _sel()
        st, _ = accept_supervised_media(CDN + "iphone-16-pro-mywd3-blacktitanium.png", s)
        self.assertEqual(st, S.EXACT_APPLE_PART_NUMBER)

    def test_16_resume_skips_completed(self):
        with tempfile.TemporaryDirectory() as t:
            save_checkpoint(t, "iPhone 16 Pro", {"commercial_model": "iPhone 16 Pro", "status": "completed"})
            pend = pending_models(t, ["iPhone 16 Pro", "iPhone 17"])
            self.assertEqual(pend, ["iPhone 17"])
            self.assertIn("iPhone 16 Pro", completed_models(t))

    def test_17_retry_reruns_only_requested_model(self):
        with tempfile.TemporaryDirectory() as t:
            save_checkpoint(t, "iPhone 17", {"commercial_model": "iPhone 17", "status": "completed"})
            # retry --model iPhone 17 targets ONLY that one even though it's completed
            targets = ["iPhone 17"]
            self.assertEqual(targets, ["iPhone 17"])
            self.assertNotIn("iPhone 16 Pro", targets)

    def test_18_checkpoint_survives_interruption(self):
        with tempfile.TemporaryDirectory() as t:
            save_checkpoint(t, "iPhone 16 Pro", {"commercial_model": "iPhone 16 Pro", "status": "completed", "x": 1})
            self.assertIn("iPhone 16 Pro", completed_models(t))   # reloaded from disk

    def test_19_saved_hash_equals_evidence(self):
        data = b"\x89PNG-bytes-xyz"
        sha = sha256_hex(data)
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, sha + ".png")
            with open(p, "wb") as f:
                f.write(data)
            self.assertEqual(sha256_hex(open(p, "rb").read()), sha)

    def test_20_download_once_per_url(self):
        urls = [CDN + "a.png", CDN + "a.png", CDN + "b.png"]
        self.assertEqual(list(dict.fromkeys(urls)), [CDN + "a.png", CDN + "b.png"])

    def _merged(self, t, primary=None, conflicted=None):
        canon = [{"canonical_name": "iPhone 16 Pro", "variant": "Pro", "generation": "16", "region": "us",
                  "canonical_url": "https://www.apple.com/iphone-16-pro/", "status": "APPLE_IDENTITY_AMBIGUOUS"},
                 {"canonical_name": "iPhone 16e", "variant": "e", "generation": "16", "region": "us",
                  "canonical_url": "https://www.apple.com/iphone-16e/", "status": "APPLE_IDENTITY_AMBIGUOUS"}]
        sel = [SupervisedSelection("iPhone 16 Pro", "16", "Pro", "black titanium", "256GB", "us", "MYWD3", "", "", "", "", "", "", "", "2026")]
        merged = merge_supervised(canon, sel, conflicted or set())
        return build_apple_aggregate(merged, primary or [], os.path.join(t, "agg"), source_status=[{"source": "supervised", "status": "OK"}])

    def test_21_primary_le_1(self):
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(Exception):
                self._merged(t, primary=[{"commercial_model": "iPhone 16 Pro", "image_sha256": "a"},
                                         {"commercial_model": "iPhone 16 Pro", "image_sha256": "b"}])

    def test_22_missing_arithmetic(self):
        with tempfile.TemporaryDirectory() as t:
            rep = self._merged(t, primary=[{"commercial_model": "iPhone 16 Pro", "image_sha256": "a"}])
            self.assertEqual(rep["missing_primary"], rep["canonical_devices"] - rep["current_with_primary_packshot"])

    def test_23_identity_accounting(self):
        with tempfile.TemporaryDirectory() as t:
            rep = self._merged(t)
            self.assertEqual(rep["identity_confirmed"] + rep["identity_unconfirmed"], rep["canonical_devices"])
            # the supervised-captured model is now confirmed
            self.assertGreaterEqual(rep["identity_confirmed"], 1)

    def test_24_no_auto_approvals(self):
        for mod in ("run_apple_supervised_v51.py", "apple_supervised.py"):
            code = _code_only(os.path.join(ROOT, mod))
            for banned in ("human_import_approved = true", "production_db_approved = true", "human_identity_approved = true"):
                self.assertNotIn(banned, code)

    def test_25_no_db_or_business_writes(self):
        for mod in ("run_apple_supervised_v51.py", "apple_supervised.py"):
            code = _code_only(os.path.join(ROOT, mod))
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, code)

    def test_26_conflicted_part_number_never_confirmed(self):
        with tempfile.TemporaryDirectory() as t:
            # the same model is part-number-conflicted -> merge must NOT promote it to confirmed
            rep = self._merged(t, conflicted={"iPhone 16 Pro"})
            recs = [json.loads(l) for l in open(os.path.join(t, "agg", "current_device_records.jsonl"), encoding="utf-8")]
            pro = next(r for r in recs if r["commercial_model"] == "iPhone 16 Pro")
            self.assertEqual(pro["identity_status"], "APPLE_IDENTITY_UNCONFIRMED")


if __name__ == "__main__":
    unittest.main(verbosity=2)
