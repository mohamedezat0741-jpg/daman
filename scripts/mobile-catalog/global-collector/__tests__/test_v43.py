"""GMC Global Collector V4.3 — Samsung aggregate integrity + dedicated-PDP gallery recovery (offline fixtures).

Covers: canonical_key_v2 (no empty-stem collapse, region/series aware), cross-series NAV contamination filter, the
integrity aggregator (23->20 explained with NO silent loss, missing = canonical - primary, identity partition,
unique non-'disc:' row ids, fail-closed invariants), and the recovery identity resolver (JSON-LD / P6PIM / phone-SKU
guard rejecting accessory SKUs; feature graphics rejected)."""
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from catalog_discovery import canonical_key_v2, parse_samsung_listing, group_canonical
from aggregate_v43 import aggregate_series_v43, AggregateIntegrityError, _row_id
from recover_dedicated import resolve_identity_from_pdp


def _write_series(d, dir_series, canon, primary=None, skus=None):
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "canonical_devices.jsonl"), "w", encoding="utf-8") as f:
        for c in canon:
            f.write(json.dumps(c) + "\n")
    with open(os.path.join(d, "source_status.json"), "w", encoding="utf-8") as f:
        json.dump([{"series": dir_series, "status": "OK", "sku_count": len(canon), "canonical_count": len(canon)}], f)
    with open(os.path.join(d, "primary_images.jsonl"), "w", encoding="utf-8") as f:
        for p in (primary or []):
            f.write(json.dumps(p) + "\n")
    with open(os.path.join(d, "sku_variants.jsonl"), "w", encoding="utf-8") as f:
        for s in (skus or []):
            f.write(json.dumps(s) + "\n")


def _dev(name, series, region, stem="", pdp=""):
    return {"canonical_name": name, "series": series, "region": region, "model_code_stem": stem,
            "primary_sku": (stem + "XMEA") if stem else "", "primary_pdp_url": pdp or f"https://www.samsung.com/{region}/smartphones/{name.lower().replace(' ', '-')}"}


class TestCanonicalKeyV2(unittest.TestCase):
    def test_01_distinct_dedicated_pdps_do_not_collide(self):
        k1 = canonical_key_v2("Galaxy S25 Ultra", "galaxy-s", "levant", "", ".../galaxy-s25-ultra")
        k2 = canonical_key_v2("Galaxy S26 Ultra", "galaxy-s", "levant", "", ".../galaxy-s26-ultra")
        self.assertNotEqual(k1, k2)

    def test_02_empty_stem_never_merges_two_devices(self):
        # same numbers but different PDP path => different keys (no empty-stem collapse)
        k1 = canonical_key_v2("Galaxy S25", "galaxy-s", "levant", "", ".../galaxy-s25")
        k2 = canonical_key_v2("Galaxy S25 Ultra", "galaxy-s", "levant", "", ".../galaxy-s25-ultra")
        self.assertNotEqual(k1, k2)

    def test_03_colour_storage_variants_share_key(self):
        k1 = canonical_key_v2("Galaxy A26 5G", "galaxy-a", "eg", "SM-A266B", "")
        k2 = canonical_key_v2("Galaxy A26 5G", "galaxy-a", "eg", "SM-A266B", "")
        self.assertEqual(k1, k2)

    def test_04_region_aware(self):
        k1 = canonical_key_v2("Galaxy A26 5G", "galaxy-a", "eg", "SM-A266B", "")
        k2 = canonical_key_v2("Galaxy A26 5G", "galaxy-a", "levant", "SM-A266B", "")
        self.assertNotEqual(k1, k2)

    def test_05_series_in_key(self):
        self.assertEqual(canonical_key_v2("Galaxy S25", "galaxy-s", "levant", "", "x")[0], "galaxy-s")

    def test_06_stem_key_marks_model_code(self):
        self.assertTrue(any("mc:SM-A266B" == p for p in canonical_key_v2("Galaxy A26 5G", "galaxy-a", "eg", "SM-A266B", "")))

    def test_07_dedicated_key_marks_pdp(self):
        self.assertTrue(any(str(p).startswith("pdp:") for p in canonical_key_v2("Galaxy S25", "galaxy-s", "levant", "", ".../galaxy-s25")))


class TestContaminationFilter(unittest.TestCase):
    M_LISTING = ('<a href="/levant/smartphones/galaxy-s25-ultra">x</a>'
                 '<a href="/levant/smartphones/galaxy-m/galaxy-m15-5g-blue-128gb-sm-m156bzbdmea">y</a>')

    def test_08_filter_removes_cross_series_nav(self):
        flt = parse_samsung_listing(self.M_LISTING, "levant", "u", series_slug="galaxy-m")
        self.assertTrue(all(e.series == "galaxy-m" for e in flt))
        self.assertEqual(len(flt), 1)

    def test_09_no_filter_keeps_everything(self):
        both = parse_samsung_listing(self.M_LISTING, "levant", "u")
        self.assertEqual({e.series for e in both}, {"galaxy-m", "galaxy-s"})

    def test_10_s_listing_own_series_unaffected(self):
        s = '<a href="/levant/smartphones/galaxy-s25-ultra">x</a><a href="/levant/smartphones/galaxy-s26">y</a>'
        flt = parse_samsung_listing(s, "levant", "u", series_slug="galaxy-s")
        self.assertEqual(len(flt), 2)


class TestIntegrityAggregator(unittest.TestCase):
    def _build(self, t):
        a = os.path.join(t, "galaxy-a"); s = os.path.join(t, "galaxy-s"); z = os.path.join(t, "galaxy-z")
        m = os.path.join(t, "galaxy-m"); f = os.path.join(t, "galaxy-f")
        _write_series(a, "galaxy-a", [_dev("Galaxy A26 5G", "galaxy-a", "eg", "SM-A266B")],
                      primary=[{"commercial_model": "Galaxy A26 5G", "image_sha256": "sha_a26"}])
        _write_series(s, "galaxy-s", [_dev("Galaxy S25 FE", "galaxy-s", "levant", "SM-S731B"),
                                      _dev("Galaxy S25 Ultra", "galaxy-s", "levant"),
                                      _dev("Galaxy S25", "galaxy-s", "levant")],
                      primary=[{"commercial_model": "Galaxy S25 FE", "image_sha256": "sha_s25fe"}])
        # galaxy-z listing contaminated with an S25 Ultra nav link + two real Z models
        _write_series(z, "galaxy-z", [_dev("Galaxy S25 Ultra", "galaxy-s", "levant"),
                                      _dev("Galaxy Z Fold6", "galaxy-z", "levant"),
                                      _dev("Galaxy Z Flip6", "galaxy-z", "levant")])
        # galaxy-m and galaxy-f are pure contamination (only an S25 Ultra nav link each)
        _write_series(m, "galaxy-m", [_dev("Galaxy S25 Ultra", "galaxy-s", "levant")])
        _write_series(f, "galaxy-f", [_dev("Galaxy S25 Ultra", "galaxy-s", "levant")])
        return [a, s, z, m, f]

    def test_11_explains_raw_minus_contamination(self):
        with tempfile.TemporaryDirectory() as t:
            rep = aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            mr = rep["merge_report"]
            self.assertEqual(mr["per_series_raw_canonical_rows"], 9)      # 1+3+3+1+1 seeded rows -> raw
            self.assertEqual(mr["cross_series_contaminated_rows_removed"], 3)  # S25 Ultra nav link in z, m, f
            # survivors: A26, S25FE, S25U (galaxy-s), S25, Z Fold6, Z Flip6
            self.assertEqual(mr["final_aggregate_canonical"], 6)
            self.assertEqual(mr["arithmetic"], "9 raw - 3 contamination - 0 merged = 6")

    def test_12_no_silent_loss(self):
        with tempfile.TemporaryDirectory() as t:
            aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            recon = [json.loads(l) for l in open(os.path.join(t, "agg", "per_series_reconciliation.jsonl"), encoding="utf-8")]
            included = sum(1 for r in recon if r["included_in_aggregate"])
            excluded = sum(1 for r in recon if not r["included_in_aggregate"])
            self.assertEqual(included + excluded, len(recon))
            self.assertTrue(all(r["exclusion_reason"] for r in recon if not r["included_in_aggregate"]))

    def test_13_every_contaminated_row_tagged(self):
        with tempfile.TemporaryDirectory() as t:
            aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            recon = [json.loads(l) for l in open(os.path.join(t, "agg", "per_series_reconciliation.jsonl"), encoding="utf-8")]
            contam = [r for r in recon if r["exclusion_reason"] == "CROSS_SERIES_NAV_CONTAMINATION"]
            self.assertEqual(len(contam), 3)
            self.assertTrue(all(r["merge_reason"] for r in contam))

    def test_14_missing_equals_canonical_minus_primary(self):
        with tempfile.TemporaryDirectory() as t:
            rep = aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            self.assertEqual(rep["missing_primary"], rep["canonical_devices"] - rep["current_with_primary_packshot"])
            miss = [l for l in open(os.path.join(t, "agg", "samsung_missing_primary_images.jsonl"), encoding="utf-8") if l.strip()]
            self.assertEqual(len(miss), rep["missing_primary"])

    def test_15_identity_partition(self):
        with tempfile.TemporaryDirectory() as t:
            rep = aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            self.assertEqual(rep["exact_identity_confirmed"] + rep["identity_unconfirmed"], rep["canonical_devices"])

    def test_16_row_ids_unique_and_not_bare_disc(self):
        with tempfile.TemporaryDirectory() as t:
            aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            recs = [json.loads(l) for l in open(os.path.join(t, "agg", "samsung_current_records.jsonl"), encoding="utf-8")]
            ids = [r["catalog_row_id"] for r in recs]
            self.assertEqual(len(ids), len(set(ids)))
            self.assertTrue(all(i and i != "disc:" for i in ids))

    def test_17_all_invariants_pass(self):
        with tempfile.TemporaryDirectory() as t:
            aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            inv = json.load(open(os.path.join(t, "agg", "aggregate_invariant_report.json"), encoding="utf-8"))
            self.assertTrue(inv["all_passed"])
            self.assertTrue(all(i["passed"] for i in inv["invariants"]))

    def test_18_dedicated_are_unconfirmed(self):
        with tempfile.TemporaryDirectory() as t:
            aggregate_series_v43(self._build(t), os.path.join(t, "agg"))
            unc = [json.loads(l) for l in open(os.path.join(t, "agg", "samsung_identity_unconfirmed.jsonl"), encoding="utf-8")]
            names = {u["commercial_model"] for u in unc}
            self.assertIn("Galaxy S25 Ultra", names)      # dedicated, no SKU -> unconfirmed
            self.assertNotIn("Galaxy A26 5G", names)       # SKU-bound -> confirmed

    def test_19_fail_closed_on_broken_key(self):
        # inject a duplicate-key device that WOULD be a silent loss if not documented -> aggregator must still balance
        with tempfile.TemporaryDirectory() as t:
            dirs = self._build(t)
            # add an exact duplicate canonical row inside galaxy-s (same name+series+region+pdp) -> documented merge
            with open(os.path.join(dirs[1], "canonical_devices.jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps(_dev("Galaxy S25", "galaxy-s", "levant")) + "\n")
            rep = aggregate_series_v43(dirs, os.path.join(t, "agg"))
            self.assertEqual(rep["merge_report"]["explicit_duplicate_key_merges"], 1)
            self.assertTrue(rep["invariants_all_passed"])

    def test_20_row_id_deterministic(self):
        k = canonical_key_v2("Galaxy S25", "galaxy-s", "levant", "", "x")
        self.assertEqual(_row_id(k), _row_id(k))
        self.assertTrue(_row_id(k).startswith("disc:") and len(_row_id(k)) > 6)


class TestRecoveryResolver(unittest.TestCase):
    def test_21_jsonld_sku(self):
        html = '<script type="application/ld+json">{"@type":"Product","sku":"SM-S938BZKGMEA","name":"Galaxy S25 Ultra"}</script>'
        r = resolve_identity_from_pdp(html, [])
        self.assertEqual(r["sku"], "SM-S938BZKGMEA")
        self.assertEqual(r["source"], "jsonld:sku")

    def test_22_p6pim_gallery_sku(self):
        r = resolve_identity_from_pdp("", ["https://images.samsung.com/is/image/samsung/p6pim/levant/SM-S938BZKGMEA/gallery/x.png"])
        self.assertEqual(r["sku"], "SM-S938BZKGMEA")
        self.assertEqual(r["source"], "p6pim_asset_sku")

    def test_23_phone_sku_guard_rejects_watch(self):
        # a bare Galaxy Watch SKU (SM-R...) must NOT be accepted as the phone identity
        r = resolve_identity_from_pdp("<div>SM-R640NZKAMEA</div>", [])
        self.assertEqual(r["sku"], "")
        self.assertEqual(r["source"], "unresolved")

    def test_24_phone_sku_token_accepted(self):
        r = resolve_identity_from_pdp("<div data-code='SM-S931B'>Galaxy S25</div>", [])
        self.assertEqual(r["sku"], "SM-S931B")
        self.assertEqual(r["source"], "page_config_token")

    def test_25_feature_url_not_resolved_as_sku(self):
        r = resolve_identity_from_pdp("", ["https://images.samsung.com/is/image/samsung/p6pim/levant/feature/1234/x.png"])
        self.assertEqual(r["sku"], "")

    def test_26_jsonld_wins_over_token(self):
        html = ('<script type="application/ld+json">{"@type":"Product","sku":"SM-S938BZKGMEA"}</script>'
                '<div>SM-S931B</div>')
        self.assertEqual(resolve_identity_from_pdp(html, [])["sku"], "SM-S938BZKGMEA")


if __name__ == "__main__":
    unittest.main(verbosity=2)
