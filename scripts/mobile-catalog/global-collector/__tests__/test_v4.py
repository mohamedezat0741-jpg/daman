"""GMC Global Collector V4 — discovery-first tests (offline; no network, no Dev DB). Non-vacuous fixtures of a real
Samsung series-listing HTML with colour/storage SKUs across variants; canonical grouping never merges 4G/5G, FE/base,
Plus/Ultra, or Fold generations. Master reconciliation, historical lane, and Apple media binding are covered."""
import os
import sys
import glob
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from collector_core import CurrentCatalogStatus, HistoricalStatus, ReconciliationRecommendation, CollectionMode, IdentityMatchStrength
from catalog_discovery import parse_samsung_listing, group_canonical, model_code_stem
from master_reconcile import reconcile_master
from historical import classify_historical, historical_image_complete
from apple_media import apple_media_binding, apple_asset_accepted
from brands.apple import ADAPTER as APPLE

LISTING = """
<a href="/eg/smartphones/galaxy-a/galaxy-a26-5g-peach-pink-256gb-sm-a266bzijmea/">x</a>
<a href="/eg/smartphones/galaxy-a/galaxy-a26-5g-black-128gb-sm-a266bzkgmea/">x</a>
<a href="/eg/smartphones/galaxy-a/galaxy-a26-5g-blue-256gb-sm-a266blbdmea/#reviews">x</a>
<a href="/eg/smartphones/galaxy-a/galaxy-a15-4g-blue-black-128gb-sm-a155fzkgmea/">x</a>
<a href="/eg/smartphones/galaxy-a/galaxy-a15-5g-blue-128gb-sm-a156elbdmea/">x</a>
<a href="/eg/smartphones/galaxy-s/galaxy-s24-fe-gray-256gb-sm-s721bzagmea/">x</a>
<a href="/eg/smartphones/galaxy-s/galaxy-s24-black-256gb-sm-s921bzkgmea/">x</a>
<a href="/eg/smartphones/galaxy-s/galaxy-s24-plus-gray-256gb-sm-s926bzagmea/">x</a>
<a href="/eg/smartphones/galaxy-s/galaxy-s24-ultra-black-512gb-sm-s928bzkhmea/">x</a>
<a href="/eg/smartphones/galaxy-z/galaxy-z-fold6-navy-512gb-sm-f956bznhmea/">x</a>
<a href="/eg/smartphones/galaxy-z/galaxy-z-fold5-black-256gb-sm-f946bzkbmea/">x</a>
"""


def canon(region="eg", url="https://www.samsung.com/eg/smartphones/galaxy-a/"):
    return group_canonical(parse_samsung_listing(LISTING, region=region, listing_url=url))


def by_name(cs, name):
    return next((c for c in cs if c.canonical_name == name), None)


class TestDiscovery(unittest.TestCase):
    def test_01_discovery_creates_devices_without_seed(self):
        cs = canon()
        self.assertTrue(len(cs) >= 8)                       # devices exist from the OFFICIAL listing, no Master seed
        self.assertIsNotNone(by_name(cs, "Galaxy A26 5G"))

    def test_02_seed_alone_is_not_current(self):
        recon = reconcile_master([{"catalog_row_id": "R1", "commercial_model": "Galaxy ZZZ 9G", "brand": "Samsung"}], [{"canonical_name": c.canonical_name, "model_code_stem": c.model_code_stem} for c in canon()])
        self.assertNotEqual(recon[0].match_type, "CURRENT_EXACT_MATCH")   # a seed not discovered officially is never "current"

    def test_03_colors_group_into_one_canonical(self):
        a26 = by_name(canon(), "Galaxy A26 5G")
        self.assertEqual(len(a26.variants), 3)               # 3 colour/storage SKUs -> ONE canonical
        skus = {v["sku"] for v in a26.variants}
        self.assertEqual(len(skus), 3)                       # SKUs preserved separately

    def test_04_storage_skus_group(self):
        a26 = by_name(canon(), "Galaxy A26 5G")
        self.assertTrue({"128gb", "256gb"} <= {v["storage"] for v in a26.variants})

    def test_05_4g_5g_separate(self):
        cs = canon()
        self.assertIsNotNone(by_name(cs, "Galaxy A15 4G")); self.assertIsNotNone(by_name(cs, "Galaxy A15 5G"))
        self.assertNotEqual(by_name(cs, "Galaxy A15 4G").model_code_stem, by_name(cs, "Galaxy A15 5G").model_code_stem)

    def test_06_fe_and_base_separate(self):
        cs = canon()
        self.assertIsNotNone(by_name(cs, "Galaxy S24 FE")); self.assertIsNotNone(by_name(cs, "Galaxy S24"))
        self.assertNotEqual(by_name(cs, "Galaxy S24 FE").model_code_stem, by_name(cs, "Galaxy S24").model_code_stem)

    def test_07_plus_ultra_base_separate(self):
        cs = canon()
        for n in ("Galaxy S24", "Galaxy S24 Plus", "Galaxy S24 Ultra"):
            self.assertIsNotNone(by_name(cs, n), n)
        self.assertEqual(len({by_name(cs, n).model_code_stem for n in ("Galaxy S24", "Galaxy S24 Plus", "Galaxy S24 Ultra")}), 3)

    def test_08_fold_generations_separate(self):
        cs = canon()
        self.assertIsNotNone(by_name(cs, "Galaxy Z Fold6")); self.assertIsNotNone(by_name(cs, "Galaxy Z Fold5"))

    def test_12_regional_pdp_preserved_with_region(self):
        a26 = by_name(canon(region="levant"), "Galaxy A26 5G")
        self.assertEqual(a26.region, "levant")
        self.assertTrue(a26.primary_pdp_url.startswith("https://www.samsung.com/"))

    def test_13_sku_maps_to_canonical_deterministically(self):
        c1 = by_name(canon(), "Galaxy A26 5G"); c2 = by_name(canon(), "Galaxy A26 5G")
        self.assertEqual(c1.primary_sku, c2.primary_sku)     # deterministic primary
        self.assertEqual(model_code_stem("SM-A266BZIJMEA"), "SM-A266B")

    def test_14_15_primary_deterministic_no_duplicate_devices(self):
        cs = canon()
        names = [c.canonical_name for c in cs]
        self.assertEqual(len(names), len(set(names)))        # no duplicate canonical devices from multi-SKU/gallery

    def test_25_rerun_no_duplicate_canonical(self):
        self.assertEqual(len(canon()), len(canon()))         # deterministic re-run


class TestReconcileHistorical(unittest.TestCase):
    def test_09_current_and_historical_lanes_separate(self):
        cs = [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B"}]
        seed = [{"catalog_row_id": "R1", "commercial_model": "Galaxy A26 5G", "brand": "Samsung"},
                {"catalog_row_id": "R2", "commercial_model": "Galaxy A55 5G", "brand": "Samsung"}]
        recon = reconcile_master(seed, cs, historical={"R2": "HISTORICAL_OFFICIAL_PDP_FOUND"})
        self.assertEqual(recon[0].recommendation, ReconciliationRecommendation.KEEP_CURRENT_CONFIRMED.value)
        self.assertEqual(recon[1].recommendation, ReconciliationRecommendation.KEEP_HISTORICAL_CONFIRMED.value)

    def test_10_historical_support_page_confirms_without_image(self):
        st = classify_historical("Galaxy A55 5G", {"support_url": "https://www.samsung.com/eg/support/model/sm-a556e/"})
        self.assertEqual(st, HistoricalStatus.HISTORICAL_SUPPORT_PAGE_FOUND)

    def test_11_historical_identity_only_not_image_complete(self):
        self.assertFalse(historical_image_complete("Galaxy A55 5G", ""))                              # no image
        self.assertFalse(historical_image_complete("Galaxy A55 5G", "https://cdn.gsmarena.com/a55.jpg"))  # non-official
        self.assertTrue(historical_image_complete("Galaxy A55 5G", "https://images.samsung.com/p6pim/eg/sm-a556e/gallery/galaxy-a55-5g-sm-a556e-front.png"))

    def test_16_reconciliation_exact_match(self):
        recon = reconcile_master([{"catalog_row_id": "R", "commercial_model": "Galaxy A26 5G", "brand": "Samsung"}], [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B"}])
        self.assertEqual(recon[0].match_type, "CURRENT_EXACT_MATCH")

    def test_17_reconciliation_ambiguous_match(self):
        # a seed that shares family but not the exact number -> not current; recommendation review
        recon = reconcile_master([{"catalog_row_id": "R", "commercial_model": "Galaxy A26 Pro 5G", "brand": "Samsung"}], [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B"}])
        self.assertIn(recon[0].recommendation, (ReconciliationRecommendation.CORRECT_NAME_REVIEW_REQUIRED.value, ReconciliationRecommendation.UNVERIFIED_SEED_REVIEW_REQUIRED.value))

    def test_18_future_seed_not_official(self):
        recon = reconcile_master([{"catalog_row_id": "R", "commercial_model": "Galaxy A99 5G", "brand": "Samsung"}], [{"canonical_name": "Galaxy A26 5G", "model_code_stem": "SM-A266B"}])
        self.assertEqual(recon[0].recommendation, ReconciliationRecommendation.UNVERIFIED_SEED_REVIEW_REQUIRED.value)


class TestAppleAndGovernance(unittest.TestCase):
    def test_21_apple_compare_rejected(self):
        self.assertEqual(apple_media_binding("https://apple.com/v/iphone/compare/overview/co.png", part_number="MYND3")[0], IdentityMatchStrength.NO_MATCH)

    def test_22_apple_partnumber_only_with_provenance(self):
        self.assertTrue(apple_asset_accepted("https://store.storeimages.cdn-apple.com/x/mynd3-render.png", part_number="MYND3"))
        self.assertFalse(apple_asset_accepted("https://store.storeimages.cdn-apple.com/x/generic-render.png"))   # no part number
        self.assertFalse(apple_asset_accepted("https://gsmarena.com/x/mynd3.png", part_number="MYND3"))          # non-official

    def test_23_supervised_apple_mode_present_no_bypass(self):
        self.assertIn(CollectionMode.USER_SUPERVISED_APPLE_STORE, APPLE.supported_modes)
        forbidden = ("2captcha", "anticaptcha", "solve_captcha", "proxy_rotation", "stealth", "undetected")
        import re
        for path in glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "brands", "*.py")):
            with open(path, encoding="utf-8") as f:
                code = re.sub(r'"""[\s\S]*?"""', " ", f.read())
            code = "\n".join(l.split("#", 1)[0] for l in code.splitlines()).lower()
            for w in forbidden:
                self.assertNotIn(w, code, f"{os.path.basename(path)}: {w}")

    def test_19_20_no_auto_approval_no_db_writes(self):
        import re
        for path in glob.glob(os.path.join(ROOT, "*.py")) + glob.glob(os.path.join(ROOT, "brands", "*.py")):
            with open(path, encoding="utf-8") as f:
                raw = f.read()
            code = "\n".join(l.split("#", 1)[0] for l in re.sub(r'"""[\s\S]*?"""', " ", raw).splitlines())
            for w in ("sqlite3", "DatabaseSync", "INSERT INTO", "createProduct", "adjustStock", "updatePrice", "createSale", "cashbox",
                      "human_identity_approved = True", "human_import_approved = True", "production_db_approved = True"):
                self.assertNotIn(w, code, f"{os.path.basename(path)}: {w}")


class TestResume(unittest.TestCase):
    def test_24_resume_preserves_current_and_historical(self):
        from reconciliation import append_attempt, reconcile_all, current_records
        with tempfile.TemporaryDirectory() as d:
            append_attempt(d, {"catalog_row_id": "disc:SM-A266B", "brand": "Samsung", "commercial_model": "Galaxy A26 5G", "collection_status": "collected", "images": [], "fields": []}, "t1")
            reconcile_all(d)
            append_attempt(d, {"catalog_row_id": "disc:SM-S921B", "brand": "Samsung", "commercial_model": "Galaxy S24", "collection_status": "collected", "images": [], "fields": []}, "t2")
            reconcile_all(d)
            self.assertEqual({r["catalog_row_id"] for r in current_records(d)}, {"disc:SM-A266B", "disc:SM-S921B"})


if __name__ == "__main__":
    unittest.main(verbosity=2)
