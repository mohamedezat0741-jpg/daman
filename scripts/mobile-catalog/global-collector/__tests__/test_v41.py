"""GMC Global Collector V4.1 — corrections tests (offline). A17 vs A17 5G separation, historical semantics
(NOT_YET_CHECKED default, IDENTITY_ONLY requires official evidence), source status empty/blocked, single-primary,
variant recovery with provenance, and reconciliation states."""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from collector_core import HistoricalStatus, CurrentCatalogStatus, HISTORICAL_CONFIRMED
from catalog_discovery import parse_samsung_listing, group_canonical
from historical import classify_historical, historical_record, historical_image_complete
from master_reconcile import reconcile_master
from primary_selection import select_primary, recover_primary_from_variants, assert_single_primary

A17_LISTING = """
<a href="/eg/smartphones/galaxy-a/galaxy-a17-black-256gb-sm-a175fzkomea/">x</a>
<a href="/eg/smartphones/galaxy-a/galaxy-a17-5g-gray-256gb-sm-a176bzagmea/">x</a>
"""


def by_name(cs, n):
    return next((c for c in cs if c.canonical_name == n), None)


class TestA17Separation(unittest.TestCase):
    def test_01_a17_and_a17_5g_separate_identities(self):
        cs = group_canonical(parse_samsung_listing(A17_LISTING, "eg", "u"))
        a17 = by_name(cs, "Galaxy A17"); a175g = by_name(cs, "Galaxy A17 5G")
        self.assertIsNotNone(a17); self.assertIsNotNone(a175g)
        self.assertNotEqual(a17.model_code_stem, a175g.model_code_stem)     # SM-A175F vs SM-A176B
        self.assertNotEqual(a17.primary_sku, a175g.primary_sku)

    def test_02_a17_states_do_not_mix(self):
        # A17 collected, A17 5G missing -> distinct records, distinct model codes; a report keyed by canonical never mixes
        recs = [{"commercial_model": "Galaxy A17", "collection_status": "collected", "images": [{"image_status": "OFFICIAL_PRODUCT_GALLERY", "source_url": "u/front.png", "width": 500}]},
                {"commercial_model": "Galaxy A17 5G", "collection_status": "review_required", "images": [{"image_status": "REJECTED_LIFESTYLE_IMAGE", "source_url": "u/feature.png"}]}]
        prim = {r["commercial_model"]: select_primary(r["images"])["primary_count"] for r in recs}
        self.assertEqual(prim["Galaxy A17"], 1)
        self.assertEqual(prim["Galaxy A17 5G"], 0)


class TestHistoricalSemantics(unittest.TestCase):
    def test_03_master_only_row_is_not_yet_checked(self):
        self.assertEqual(classify_historical("Galaxy A55 5G", None), HistoricalStatus.HISTORICAL_EVIDENCE_NOT_YET_CHECKED)
        self.assertEqual(classify_historical("Galaxy A55 5G", {}), HistoricalStatus.HISTORICAL_EVIDENCE_NOT_YET_CHECKED)

    def test_04_identity_only_requires_official_evidence(self):
        # name-in-Master / non-official evidence never yields IDENTITY_ONLY
        self.assertNotEqual(classify_historical("Galaxy A55 5G", {"identity_evidence_url": "https://gsmarena.com/a55"}), HistoricalStatus.HISTORICAL_IDENTITY_ONLY)
        # official evidence URL that binds strongly -> IDENTITY_ONLY, with a real evidence chain
        st = classify_historical("Galaxy A55 5G", {"identity_evidence_url": "https://images.samsung.com/p6pim/eg/sm-a556e/galaxy-a55-5g-sm-a556e.png"})
        self.assertEqual(st, HistoricalStatus.HISTORICAL_IDENTITY_ONLY)
        rec = historical_record("Galaxy A55 5G", {"identity_evidence_url": "https://images.samsung.com/p6pim/eg/sm-a556e/galaxy-a55-5g-sm-a556e.png"})
        self.assertTrue(rec["official_evidence_url"] and rec["evidence_hash"] and rec["official_evidence_type"])

    def test_11_confirmed_set_excludes_not_yet_checked(self):
        self.assertNotIn(HistoricalStatus.HISTORICAL_EVIDENCE_NOT_YET_CHECKED, HISTORICAL_CONFIRMED)
        self.assertNotIn(HistoricalStatus.HISTORICAL_NOT_FOUND_OFFICIALLY, HISTORICAL_CONFIRMED)
        self.assertIn(HistoricalStatus.HISTORICAL_SUPPORT_PAGE_FOUND, HISTORICAL_CONFIRMED)


class TestSourceAndReconcile(unittest.TestCase):
    def test_05_06_empty_source_status(self):
        empty = parse_samsung_listing("<html>no products</html>", "eg", "u")
        self.assertEqual(empty, [])                         # empty listing -> no entries (series would be SOURCE_EMPTY)

    def test_07_reconcile_not_current_when_absent(self):
        recon = reconcile_master([{"catalog_row_id": "R", "commercial_model": "Galaxy A55 5G", "brand": "Samsung"}], [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B"}])
        self.assertEqual(recon[0].match_type, "HISTORICAL_EVIDENCE_NOT_YET_CHECKED")

    def test_08_reconcile_current_and_historical_confirmed(self):
        recon = reconcile_master([{"catalog_row_id": "C", "commercial_model": "Galaxy A26 5G", "brand": "Samsung"}, {"catalog_row_id": "H", "commercial_model": "Galaxy A55 5G", "brand": "Samsung"}],
                                 [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B"}], historical={"H": "HISTORICAL_SUPPORT_PAGE_FOUND"})
        self.assertEqual(recon[0].match_type, "CURRENT_EXACT_MATCH")
        self.assertEqual(recon[1].match_type, "HISTORICAL_OFFICIAL_MATCH")


class TestPrimaryAndRecovery(unittest.TestCase):
    def test_15_16_feature_not_primary_single_primary(self):
        imgs = [{"image_status": "REJECTED_LIFESTYLE_IMAGE", "source_url": "u/feature.png"},
                {"image_status": "OFFICIAL_PRODUCT_GALLERY", "source_url": "u/front.png", "width": 500},
                {"image_status": "OFFICIAL_PRODUCT_GALLERY", "source_url": "u/back.png", "width": 400}]
        sel = select_primary(imgs)
        self.assertEqual(sel["primary_count"], 1)
        self.assertIn("front", sel["primary"]["source_url"])   # feature never primary; front wins
        self.assertEqual(len(sel["additional"]), 1)

    def test_17_primary_selection_deterministic(self):
        imgs = [{"image_status": "OFFICIAL_PRODUCT_GALLERY", "source_url": "u/back.png", "width": 400}, {"image_status": "OFFICIAL_PRODUCT_GALLERY", "source_url": "u/front.png", "width": 400}]
        self.assertEqual(select_primary(imgs)["primary"]["source_url"], select_primary(imgs)["primary"]["source_url"])

    def test_13_14_variant_recovery_with_provenance(self):
        other = {"SM-A176BZAGMEA": [{"image_status": "OFFICIAL_PRODUCT_GALLERY", "source_url": "u/a176b-blue-front.png", "width": 500}]}
        p = recover_primary_from_variants("SM-A176B", other)
        self.assertIsNotNone(p)
        self.assertEqual(p["variant_relationship"], "SAME_CANONICAL_DIFFERENT_VARIANT")
        self.assertEqual(p["image_sku"], "SM-A176BZAGMEA")       # attributed to its real SKU, not another
        self.assertIsNone(recover_primary_from_variants("SM-A176B", {}))   # nothing to borrow -> None (stays missing)

    def test_18_missing_stays_missing(self):
        self.assertEqual(select_primary([{"image_status": "REJECTED_LIFESTYLE_IMAGE", "source_url": "u/feature.png"}])["primary_count"], 0)

    def test_16b_single_primary_assertion(self):
        self.assertTrue(assert_single_primary([0, 1, 1, 0]))
        self.assertFalse(assert_single_primary([2]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
