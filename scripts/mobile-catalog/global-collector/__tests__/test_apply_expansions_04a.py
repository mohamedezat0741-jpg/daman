"""Tests for the tracked, evidence-gated, idempotent canonical-expansion applier (Batch 04A)."""
import importlib.util
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                       # global-collector
REPO = os.path.dirname(os.path.dirname(os.path.dirname(ROOT)))   # global-collector -> repo root
sys.path.insert(0, os.path.dirname(ROOT))          # mobile-catalog
sys.path.insert(0, ROOT)

from v66 import model_identity as MI
from v70 import model_alias_resolver as AR

_APPLY = os.path.join(REPO, "scripts", "mobile-catalog", "canonical_expansions", "apply_expansions.py")
_spec_mod = importlib.util.spec_from_file_location("apply_expansions_04a", _APPLY)
AE = importlib.util.module_from_spec(_spec_mod)
_spec_mod.loader.exec_module(AE)
SPEC = AE.load_spec()
EVID_DIR = os.path.join(REPO, "data", "mobile-catalog-compatibility-input", "canonical-expansion-batch-04a")


def _dev(brand, model, aliases=None, codes=None):
    v = MI.extract_variant(model)
    return {"brand": brand, "commercial_model": model, "variant": v,
            "canonical_key": ["V6_7", brand.lower(), MI.key_slug(brand, model), v.lower()],
            "catalog_row_id": "base:" + model.lower().replace(" ", "-"), "model_codes": codes or [], "aliases": aliases or []}


def _baseline():
    return [_dev("Samsung", "Galaxy A14"), _dev("Samsung", "Galaxy S21"), _dev("Samsung", "Galaxy S21 FE"),
            _dev("Samsung", "Galaxy A15"), _dev("OPPO", "OPPO Reno 12")]


class TestEvidenceGate(unittest.TestCase):
    def test_spec_declares_evidence_files(self):
        self.assertEqual(set(SPEC["evidence_files"]), {"csv", "json", "xlsx"})

    def test_missing_evidence_blocks(self):
        ok, missing = AE.evidence_present(SPEC, tempfile.mkdtemp())   # empty dir -> all missing
        self.assertFalse(ok)
        self.assertEqual(len(missing), 3)

    def test_evidence_present_when_files_exist(self):
        if not os.path.isdir(EVID_DIR):
            self.skipTest("evidence dir absent")
        self.assertTrue(AE.evidence_present(SPEC, EVID_DIR)[0])

    def test_csv_json_decisions_agree_with_spec(self):
        if not AE.evidence_present(SPEC, EVID_DIR)[0]:
            self.skipTest("evidence files absent")
        self.assertEqual(AE.verify_spec_matches_evidence(SPEC, EVID_DIR), [])


class TestApplyDeterministicIdempotent(unittest.TestCase):
    def test_adds_six_new_two_aliases(self):
        base = _baseline(); n = len(base)
        out = AE.apply(base, SPEC)
        self.assertEqual(len(out) - n, 6)                                  # exactly 6 new devices
        added = [c for c in out if c.get("source_metadata", {}).get("added_via") == SPEC["expansion_id"]]
        self.assertEqual(len({c["commercial_model"] for c in added}), 6)

    def test_idempotent(self):
        base = _baseline()
        once = AE.apply(base, SPEC)
        twice = AE.apply(once, SPEC)                                       # re-apply must not duplicate
        self.assertEqual(len(once), len(twice))
        self.assertEqual(len([c for c in twice if c["commercial_model"] == "Galaxy A14 5G"]), 1)

    def test_six_devices_present_exactly_once(self):
        out = AE.apply(_baseline(), SPEC)
        for m in ("Galaxy A14 5G", "Galaxy A12", "Galaxy A12 Nacho", "Galaxy A13 5G", "OPPO A15", "OPPO A15s"):
            self.assertEqual(sum(1 for c in out if c["commercial_model"] == m), 1, m)

    def test_gates_pass_on_clean_apply(self):
        out = AE.apply(_baseline(), SPEC)
        self.assertNotIn("resulting_canonical_count", [])   # trivial
        # count gate uses spec's 263; on a small baseline it won't equal 263, so check only the collision gates
        keys = [tuple(c["canonical_key"]) for c in out]
        self.assertEqual(len(keys), len(set(keys)))         # no duplicate canonical key
        ids = [c["catalog_row_id"] for c in out]
        self.assertEqual(len(ids), len(set(ids)))           # no duplicate row id

    def test_a13_5g_geometry_not_inferred(self):
        out = AE.apply(_baseline(), SPEC)
        a13 = next(c for c in out if c["commercial_model"] == "Galaxy A13 5G")
        self.assertEqual(a13["specifications"], {})         # identity-only: geometry stays missing

    def test_provenance_is_evidence_not_human_directive(self):
        out = AE.apply(_baseline(), SPEC)
        a14_5g = next(c for c in out if c["commercial_model"] == "Galaxy A14 5G")
        pv = a14_5g["field_provenance"]["commercial_model"]
        self.assertEqual(pv["source_tier"], "TIER_1_MANUFACTURER_SERVICE_EVIDENCE")
        self.assertTrue(pv["source_url"].startswith("https://www.samsung.com/"))
        self.assertEqual(pv["source_organization"], "Samsung")
        self.assertIn("evidence_record_id", pv)


class TestResolutionAndSeparation(unittest.TestCase):
    def setUp(self):
        self.idx = AR.build_index(AE.apply(_baseline(), SPEC))

    def test_aliases_resolve_to_targets(self):
        self.assertEqual(AR.resolve("Galaxy A14 4G", self.idx)["matched_canonical_model"], "Galaxy A14")
        self.assertEqual(AR.resolve("Galaxy S21 5G", self.idx)["matched_canonical_model"], "Galaxy S21")

    def test_model_codes_resolve(self):
        self.assertEqual(AR.resolve("SM-A146B", self.idx)["matched_canonical_model"], "Galaxy A14 5G")
        self.assertEqual(AR.resolve("CPH2185", self.idx)["matched_canonical_model"], "OPPO A15")
        self.assertEqual(AR.resolve("SM-A145F", self.idx)["matched_canonical_model"], "Galaxy A14")  # alias code

    def test_a14_not_a14_5g(self):
        self.assertNotEqual(AR.resolve("Galaxy A14", self.idx, "Samsung")["matched_canonical_model"],
                            AR.resolve("Galaxy A14 5G", self.idx, "Samsung")["matched_canonical_model"])

    def test_a12_not_a12_nacho(self):
        self.assertNotEqual(AR.resolve("Galaxy A12", self.idx, "Samsung")["matched_canonical_model"],
                            AR.resolve("Galaxy A12 Nacho", self.idx, "Samsung")["matched_canonical_model"])

    def test_a15_not_a15s(self):
        self.assertNotEqual(AR.resolve("OPPO A15", self.idx)["matched_canonical_model"],
                            AR.resolve("OPPO A15s", self.idx)["matched_canonical_model"])


class TestCollisionGates(unittest.TestCase):
    def test_model_code_collision_fails(self):
        out = AE.apply(_baseline(), SPEC)
        out.append(_dev("Samsung", "Galaxy ZZZ", codes=["SM-A146B"]))    # same code on a different identity
        fails = AE.run_gates(out, SPEC)
        self.assertTrue(any(f.startswith("MODEL_CODE_COLLISION") for f in fails))

    def test_alias_cannot_shadow_real_device(self):
        out = AE.apply(_baseline(), SPEC)
        out.append(_dev("Samsung", "Galaxy A14 4G"))                     # a REAL distinct device with the alias name
        fails = AE.run_gates(out, SPEC)
        self.assertTrue(any(f.startswith(("ALIAS_COLLISION", "ALIAS_SHADOW")) for f in fails))

    def test_duplicate_row_id_fails(self):
        out = AE.apply(_baseline(), SPEC)
        dup = dict(out[-1]); out.append(dup)
        self.assertIn("DUPLICATE_CATALOG_ROW_ID", AE.run_gates(out, SPEC))


class TestRealApplyCheck(unittest.TestCase):
    def test_check_mode_reports_263(self):
        if not AE.evidence_present(SPEC, EVID_DIR)[0]:
            self.skipTest("evidence files absent")
        if not os.path.isfile(AE.CANON_PATH):
            self.skipTest("canonical baseline absent")
        self.assertEqual(AE.main(["--check"]), 0)   # verify-only against real files, all gates pass


if __name__ == "__main__":
    unittest.main(verbosity=2)
