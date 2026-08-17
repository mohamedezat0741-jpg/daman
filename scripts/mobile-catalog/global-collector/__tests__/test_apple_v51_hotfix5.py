"""GMC Global Collector V5.1 HOTFIX 5 — Pro vs Pro Max selected-variant resolution (offline fixtures).

18 regressions proving: the generic 'iPhone 17 Pro' heading is not exact variant identity; the versioned size table
maps 6.3-inch->Pro and 6.9-inch->Pro Max; official selection analytics parse safely (no tracking ids); 2TB alone never
implies Pro Max; a Pro Max candidate corroborates the 6.9-inch state while a Pro-only candidate does not; requested Pro
+ selected Pro Max triggers a mismatch that is NOT saved under Pro unless --accept-selected-variant; a Pro Max outside
the proof set becomes a scope-gap research candidate without expanding canonical scope; and the real run resolves
MFXU4LL/A."""
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

import apple_variant_resolve as V
from apple_variant_resolve import (parse_analytics_state, variant_from_size, resolve_variant, is_ambiguous_family,
                                   extract_selected_size_from_texts, APPLE_VARIANT_TABLE_VERSION)
from apple_response_extract import extract_dom_selection
from apple_supervised import (process_capture, PartNumberIndex, SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL,
                              DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET)

ANALYTICS = "abc&v45=iphone:iphone_17_pro_6_9inch>deepblue>2tb&fid=SECRET_FID&aid=SESSION123"
PROMAX_CANDS = [
    {"candidate_model": "iPhone 17 Pro Max", "candidate_part_number": "MFXR4LL/A", "candidate_finish": "Silver", "candidate_storage": "2TB"},
    {"candidate_model": "iPhone 17 Pro Max", "candidate_part_number": "MFXU4LL/A", "candidate_finish": "Deep Blue", "candidate_storage": "2TB"},
]


class TestVariantTable(unittest.TestCase):
    def test_01_generic_heading_not_exact_variant(self):
        dom = extract_dom_selection({"heading": "iPhone 17 Pro", "selected": []})
        self.assertEqual(dom["model"], "iPhone 17 Pro")
        self.assertTrue(is_ambiguous_family(dom["model"]))            # heading alone is ambiguous
        r = resolve_variant("iPhone 17 Pro", {}, {}, [])              # no size evidence
        self.assertEqual(r["variant_resolution"], "UNRESOLVED")

    def test_02_63_inch_maps_to_pro(self):
        self.assertEqual(variant_from_size("iPhone 17 Pro", "6.3-inch"), "iPhone 17 Pro")

    def test_03_69_inch_maps_to_pro_max(self):
        self.assertEqual(variant_from_size("iPhone 17 Pro", "6_9inch"), "iPhone 17 Pro Max")

    def test_versioned_table(self):
        self.assertEqual(APPLE_VARIANT_TABLE_VERSION, "APPLE_VARIANT_V1")


class TestAnalytics(unittest.TestCase):
    def test_04_analytics_6_9inch_parses(self):
        self.assertEqual(parse_analytics_state(ANALYTICS)["device_size"], "6.9inch")

    def test_05_analytics_deepblue_parses(self):
        self.assertEqual(parse_analytics_state(ANALYTICS)["finish"], "deepblue")

    def test_06_analytics_2tb_parses(self):
        self.assertEqual(parse_analytics_state(ANALYTICS)["storage"], "2tb")

    def test_07_tracking_ids_not_persisted(self):
        st = parse_analytics_state(ANALYTICS)
        blob = str(st).lower()
        for secret in ("secret_fid", "session123", "fid", "aid=", "v45"):
            self.assertNotIn(secret, blob)

    def test_size_recovered_from_encoded_url(self):
        self.assertEqual(extract_selected_size_from_texts(["x%7C6_9INCH%7CSelected%7C"]), "6.9inch")


class TestResolutionConsensus(unittest.TestCase):
    def test_08_2tb_alone_does_not_imply_pro_max(self):
        # no size signal at all -> unresolved even though a 2TB Pro Max candidate exists
        r = resolve_variant("iPhone 17 Pro", {}, {}, PROMAX_CANDS)
        self.assertEqual(r["variant_resolution"], "UNRESOLVED")
        self.assertEqual(variant_from_size("iPhone 17 Pro", ""), "")

    def test_09_pro_max_candidate_corroborates_69(self):
        r = resolve_variant("iPhone 17 Pro", {}, parse_analytics_state(ANALYTICS), PROMAX_CANDS,
                            selected_finish="deepblue", selected_storage="2tb")
        self.assertEqual(r["resolved_model"], "iPhone 17 Pro Max")
        self.assertEqual(r["variant_resolution"], "EXACT")
        self.assertEqual(r["part_number"], "MFXU4LL/A")

    def test_10_pro_candidate_rejects_69_state(self):
        # 6.9-inch says Pro Max but only a Pro candidate is present -> resolved size stands, but NO exact candidate
        pro_only = [{"candidate_model": "iPhone 17 Pro", "candidate_part_number": "MG0X4LL/A", "candidate_finish": "Deep Blue", "candidate_storage": "2TB"}]
        r = resolve_variant("iPhone 17 Pro", {}, parse_analytics_state(ANALYTICS), pro_only)
        self.assertEqual(r["resolved_model"], "iPhone 17 Pro Max")
        self.assertEqual(r["variant_resolution"], "RESOLVED_STATE_NO_CANDIDATE")

    def test_16_replay_resolves_mfxu4(self):
        r = resolve_variant("iPhone 17 Pro", {"device_size": "6.9inch"}, {"finish": "deepblue", "storage": "2tb"},
                            PROMAX_CANDS, selected_finish="deepblue", selected_storage="2tb")
        self.assertEqual(r["part_number"], "MFXU4LL/A")


class TestMismatchAndScope(unittest.TestCase):
    def _cap(self, resolved="iPhone 17 Pro Max"):
        return {"network_response_count": 5, "config_ambiguous": False,
                "resolved_variant": {"resolved_model": resolved, "variant_resolution": "EXACT", "device_size": "6.9inch",
                                     "evidence_sources": ["APPLE_SELECTION_ANALYTICS"], "part_number": "MFXU4LL/A"},
                "analytics_selection_state": {"device_size": "6.9inch"}, "dom_selection": {"finish": "deepblue", "storage": "2tb"},
                "selected_finish": "deepblue", "selected_storage": "2tb", "image_urls": [], "_media_candidates": [],
                "accepted_config": {"part_number": "MFXU4LL/A", "config_id": "", "model": "iPhone 17 Pro Max",
                                    "finish": "Deep Blue", "storage": "2TB", "candidate_id": "cfg:z", "source_url": "u",
                                    "path": "p", "score": 8, "evidence": "e"}}

    def test_11_requested_pro_selected_pro_max_mismatch(self):
        res = process_capture("iPhone 17 Pro", "u", "s", "us", "", "", self._cap(), PartNumberIndex(), "r", "ISO")
        self.assertEqual(res["failure_code"], SELECTED_VARIANT_DIFFERS_FROM_REQUESTED_MODEL)
        self.assertEqual(res["selected_model"], "iPhone 17 Pro Max")
        self.assertEqual(res["selected_size"], "6.9inch")

    def test_12_mismatch_does_not_save_under_pro(self):
        res = process_capture("iPhone 17 Pro", "u", "s", "us", "", "", self._cap(), PartNumberIndex(), "r", "ISO")
        self.assertIsNone(res["selection"])
        self.assertNotEqual(res.get("config_status"), "CONFIG_CAPTURED")

    def test_13_accept_flag_required_for_reassignment(self):
        strict = process_capture("iPhone 17 Pro", "u", "s", "us", "", "", self._cap(), PartNumberIndex(), "r", "ISO")
        self.assertIsNone(strict["selection"])
        accepted = process_capture("iPhone 17 Pro", "u", "s", "us", "", "", self._cap(), PartNumberIndex(), "r", "ISO", accept_selected_variant=True)
        self.assertEqual(accepted["config_status"], "CONFIG_CAPTURED")
        self.assertEqual(accepted["selection"]["commercial_model"], "iPhone 17 Pro Max")
        self.assertEqual(accepted["selection"]["part_number"], "MFXU4LL/A")

    def test_14_15_scope_gap_and_no_canonical_expansion(self):
        import run_apple_supervised_v51 as R
        import tempfile
        with tempfile.TemporaryDirectory() as t:
            canon_names = {"iPhone 17 Pro", "iPhone 17"}   # Pro Max NOT present
            before = list(canon_names)
            sc = R._variant_scope_check(t, canon_names, "iPhone 17 Pro Max", "MFXU4LL/A", ["ANALYTICS"])
            self.assertFalse(sc["in_scope"])
            self.assertEqual(sc["scope_gap"]["state"], DISCOVERED_VARIANT_OUTSIDE_CURRENT_PROOF_SET)
            self.assertEqual(list(canon_names), before)    # canonical scope NOT expanded
            rc = R.read_jsonl(os.path.join(t, "research_candidates.jsonl"))
            self.assertEqual(rc[0]["commercial_model"], "iPhone 17 Pro Max")
            self.assertFalse(rc[0]["production_db_approved"])

    def test_17_prior_history_preserved(self):
        code = open(os.path.join(ROOT, "run_apple_supervised_v51.py"), encoding="utf-8").read()
        rep = code[code.index("def _replay"):code.index("def _finalize")]
        self.assertIn("append_jsonl", rep)              # replay appends session/failure, never truncates

    def test_18_no_db_or_business_writes(self):
        for mod in ("apple_variant_resolve.py", "apple_response_extract.py", "apple_supervised.py", "run_apple_supervised_v51.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
