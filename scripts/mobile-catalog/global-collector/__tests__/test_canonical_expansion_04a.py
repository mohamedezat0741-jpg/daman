"""Identity regression tests for Canonical Expansion Batch 04A: 6 new identities stay separate from look-alikes, and
the 2 approved name-aliases resolve to their existing canonical targets (never as duplicate new devices)."""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.dirname(ROOT))          # mobile-catalog
sys.path.insert(0, ROOT)

from v66 import model_identity as MI
from v70 import model_alias_resolver as AR


def _dev(brand, model, aliases=None, codes=None):
    return {"brand": brand, "commercial_model": model, "variant": MI.extract_variant(model),
            "aliases": aliases or [], "model_codes": codes or []}


# the post-expansion canonical set (subset relevant to Batch 04A)
DEVICES = [
    _dev("Samsung", "Galaxy A14", aliases=["Galaxy A14 4G"], codes=["SM-A145F", "SM-A145M"]),
    _dev("Samsung", "Galaxy A14 5G", codes=["SM-A146B", "SM-A146M", "SM-A146P"]),
    _dev("Samsung", "Galaxy A12", codes=["SM-A125"]),
    _dev("Samsung", "Galaxy A12 Nacho", codes=["SM-A127F", "SM-A127M"]),
    _dev("Samsung", "Galaxy A13 5G", codes=["SM-A136U", "SM-A136U1"]),
    _dev("Samsung", "Galaxy S21", aliases=["Galaxy S21 5G"], codes=["SM-G991B", "SM-G991U", "SM-G991U1"]),
    _dev("OPPO", "OPPO A15", codes=["CPH2185"]),
    _dev("OPPO", "OPPO A15s", codes=["CPH2179"]),
]
IDX = AR.build_index(DEVICES)


def _k(b, m):
    return (b.lower(), MI.key_slug(b, m), (MI.extract_variant(m) or "base").lower())


class TestExpansionIdentitySeparation(unittest.TestCase):
    def test_a14_not_a14_5g(self):
        self.assertNotEqual(_k("Samsung", "Galaxy A14"), _k("Samsung", "Galaxy A14 5G"))

    def test_a12_not_a12_nacho(self):
        self.assertNotEqual(_k("Samsung", "Galaxy A12"), _k("Samsung", "Galaxy A12 Nacho"))

    def test_a13_lte_not_a13_5g(self):
        self.assertNotEqual(_k("Samsung", "Galaxy A13"), _k("Samsung", "Galaxy A13 5G"))

    def test_a15_not_a15s(self):
        self.assertNotEqual(_k("OPPO", "OPPO A15"), _k("OPPO", "OPPO A15s"))


class TestExpansionAliasResolution(unittest.TestCase):
    def test_a14_4g_resolves_to_galaxy_a14(self):
        r = AR.resolve("Galaxy A14 4G", IDX)
        self.assertEqual(r["match_type"], AR.EXACT_IDENTITY)
        self.assertEqual(r["matched_canonical_model"], "Galaxy A14")
        self.assertFalse(r["human_review_required"])

    def test_s21_5g_resolves_to_galaxy_s21(self):
        r = AR.resolve("Galaxy S21 5G", IDX)
        self.assertEqual(r["match_type"], AR.EXACT_IDENTITY)
        self.assertEqual(r["matched_canonical_model"], "Galaxy S21")

    def test_a14_5g_resolves_to_itself_not_a14(self):
        r = AR.resolve("Galaxy A14 5G", IDX)
        self.assertEqual(r["matched_canonical_model"], "Galaxy A14 5G")   # NOT merged into Galaxy A14

    def test_new_identities_resolve_exactly(self):
        for m in ("Galaxy A12", "Galaxy A12 Nacho", "Galaxy A13 5G"):
            self.assertEqual(AR.resolve(m, IDX, "Samsung")["matched_canonical_model"], m)
        for m in ("OPPO A15", "OPPO A15s"):
            self.assertEqual(AR.resolve(m, IDX)["matched_canonical_model"], m)

    def test_model_code_resolves(self):
        self.assertEqual(AR.resolve("SM-A146B", IDX)["matched_canonical_model"], "Galaxy A14 5G")
        self.assertEqual(AR.resolve("CPH2185", IDX)["matched_canonical_model"], "OPPO A15")

    def test_alias_does_not_shadow_real_device(self):
        # the alias key must never overwrite a distinct real device (setdefault ordering)
        self.assertEqual(AR.resolve("Galaxy A14", IDX, "Samsung")["matched_canonical_model"], "Galaxy A14")


if __name__ == "__main__":
    unittest.main(verbosity=2)
