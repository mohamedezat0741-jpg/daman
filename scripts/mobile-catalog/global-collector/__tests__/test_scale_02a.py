"""SCALE-02A tests: intake verification (verify_source_pack) reports + fail-closed blockers, current-gaps dashboard
generation + runtime queue scaffold, and tracked source-acquisition templates/docs presence. No Dev DB writes, no
fabrication: verification refuses unknown org / manifest-content conflict / synthetic data / unjustified tier /
absent identity fields, and the dashboard honestly reports BLOCKED against the real-data gates."""
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
GC = os.path.dirname(HERE)
MC = os.path.dirname(GC)
ROOT = os.path.dirname(os.path.dirname(MC))
sys.path.insert(0, MC)
sys.path.insert(0, GC)

from inbox import verify_source_pack as VS, run_gaps_dashboard as GD, run_acquisition as RA


def _pack(dirpath, csv_name, csv_text, manifest):
    with open(os.path.join(dirpath, csv_name), "w", encoding="utf-8") as f:
        f.write(csv_text)
    if manifest is not None:
        with open(os.path.join(dirpath, "source_pack.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f)
    return dirpath


_GOOD_MANIFEST = {"source_pack_id": "sp1", "organization": "Acme Parts Co",
                  "source_tier": "TIER_3_SUPPLIER_FITMENT_CLAIM", "record_types": ["supplier_fitment_claim"],
                  "brands": ["Samsung"]}
_GOOD_CSV = "brand,commercial_model,claimed_compatible_models,model_codes\nSamsung,Galaxy A12,Galaxy A12 / A13 5G,SM-A125F;SM-A135F\n"


class TestVerifyReport(unittest.TestCase):
    def test_good_supplier_pack_ready(self):
        d = _pack(tempfile.mkdtemp(), "disp.csv", _GOOD_CSV, _GOOD_MANIFEST)
        r = VS.verify(d)
        self.assertTrue(r["ready_for_import"])
        self.assertEqual(r["blockers"], [])
        self.assertEqual(r["organization"], "Acme Parts Co")
        self.assertEqual(r["declared_source_tier"], "TIER_3_SUPPLIER_FITMENT_CLAIM")
        self.assertGreaterEqual(r["projected_claims"], 2)          # Galaxy A12 + A13 5G
        self.assertIn("claimed_compatible_models", r["required_columns_found"])

    def test_report_fields_present(self):
        d = _pack(tempfile.mkdtemp(), "disp.csv", _GOOD_CSV, _GOOD_MANIFEST)
        r = VS.verify(d)
        for k in ("files_discovered", "supported_formats", "source_manifest", "estimated_rows", "duplicate_files",
                  "encodings", "worksheets", "required_columns_found", "required_columns_missing",
                  "projected_record_types", "projected_claims", "projected_parts", "projected_edges", "blockers"):
            self.assertIn(k, r)
        self.assertEqual(r["source_manifest"], "present")
        self.assertEqual(r["files_discovered"], 1)

    def test_main_exit_codes(self):
        good = _pack(tempfile.mkdtemp(), "disp.csv", _GOOD_CSV, _GOOD_MANIFEST)
        self.assertEqual(VS.main([good]), 0)
        bad = _pack(tempfile.mkdtemp(), "x.csv", "foo,bar\n1,2\n", None)   # no manifest, no identity cols
        self.assertEqual(VS.main([bad]), 10)
        self.assertEqual(VS.main([]), 2)


class TestVerifyBlockers(unittest.TestCase):
    def test_unknown_organization(self):
        d = _pack(tempfile.mkdtemp(), "d.csv", _GOOD_CSV, None)
        self.assertIn("unknown_source_organization", VS.verify(d)["blockers"])

    def test_manifest_conflicts_with_contents(self):
        m = dict(_GOOD_MANIFEST, brands=["Samsung"])
        d = _pack(tempfile.mkdtemp(), "d.csv", "brand,claimed_compatible_models\nApple,iPhone 12\n", m)
        self.assertIn("manifest_conflicts_with_file_contents:brands", VS.verify(d)["blockers"])

    def test_synthetic_data_detected(self):
        d = _pack(tempfile.mkdtemp(), "d.csv", "brand,claimed_compatible_models\nSynthModel,synthetic row\n", _GOOD_MANIFEST)
        self.assertIn("synthetic_or_generated_data_detected", VS.verify(d)["blockers"])

    def test_tier_unjustifiably_elevated_supplier_as_tier1(self):
        m = dict(_GOOD_MANIFEST, source_tier="TIER_1_MANUFACTURER_SERVICE_EVIDENCE")
        d = _pack(tempfile.mkdtemp(), "d.csv", _GOOD_CSV, m)
        b = VS.verify(d)["blockers"]
        self.assertTrue(any(x.startswith("tier_unjustifiably_elevated") for x in b))

    def test_required_identity_fields_absent(self):
        m = dict(_GOOD_MANIFEST)
        d = _pack(tempfile.mkdtemp(), "d.csv", "price,qty\n10,5\n", m)
        self.assertIn("required_identity_fields_absent", VS.verify(d)["blockers"])

    def test_marketplace_cannot_be_tier2(self):
        m = dict(_GOOD_MANIFEST, organization="Noon marketplace", source_tier="TIER_2_TRUSTED_REPAIR_REFERENCE",
                 record_types=["display_module"], independent_reference=True)
        d = _pack(tempfile.mkdtemp(), "d.csv", _GOOD_CSV, m)
        b = VS.verify(d)["blockers"]
        self.assertTrue(any("marketplace_cannot_be_tier1_or_tier2" in x for x in b))


class TestGapsDashboard(unittest.TestCase):
    def test_dashboard_blocked_and_missing(self):
        out = tempfile.mkdtemp()
        d = GD.build(out=out)
        self.assertFalse(d["all_real_data_gates_pass"])
        self.assertEqual(d["status"], "GMC_SCALE_02_BLOCKED_INSUFFICIENT_REAL_SOURCE_FILES")
        self.assertEqual(d["highest_missing_gate"], "supplier_fitment_claims")
        self.assertEqual(d["exact_missing_quantities"]["supplier_fitment_claims"],
                         RA.GATES["supplier_fitment_claims"] - GD.BASELINE["supplier_fitment_claims"])
        self.assertGreater(d["estimated_source_packs_required"], 0)
        self.assertTrue(os.path.exists(os.path.join(out, "gaps_dashboard.json")))

    def test_queue_scaffold_created_and_nondestructive(self):
        out = tempfile.mkdtemp()
        # pre-seed one queue file with content -> scaffold must NOT overwrite it
        seeded = os.path.join(out, "candidate_sources.jsonl")
        with open(seeded, "w", encoding="utf-8") as f:
            f.write('{"id":"keep-me"}\n')
        GD.scaffold_queue(out=out)
        for fn in GD.QUEUE_FILES:
            self.assertTrue(os.path.exists(os.path.join(out, fn)))
        self.assertIn("keep-me", open(seeded, encoding="utf-8").read())

    def test_dashboard_gates_pass_when_measured_meets_gates(self):
        out = tempfile.mkdtemp()
        d = GD.build(measured=dict(RA.GATES), out=out)
        self.assertTrue(d["all_real_data_gates_pass"])
        self.assertEqual(d["exact_missing_quantities"], {})


class TestTrackedTemplates(unittest.TestCase):
    def test_source_acquisition_docs_present(self):
        base = os.path.join(ROOT, "docs", "mobile-catalog", "source-acquisition")
        for name in ("SUPPLIER_DATA_REQUEST_AR.md", "SUPPLIER_DATA_REQUEST_EN.md",
                     "HYDROGEL_CATALOG_TEMPLATE.xlsx", "DISPLAY_CATALOG_TEMPLATE.xlsx",
                     "CASE_CATALOG_TEMPLATE.xlsx", "PROTECTOR_CATALOG_TEMPLATE.xlsx",
                     "DEVICE_EVIDENCE_TEMPLATE.xlsx", "SOURCE_PACK_MANIFEST_TEMPLATE.json",
                     "DATA_USAGE_AND_PROVENANCE_NOTICE.md", "SUPPLIER_ONBOARDING_CHECKLIST.md",
                     "BULK_DROP_OPERATOR_GUIDE_AR.md"):
            self.assertTrue(os.path.exists(os.path.join(base, name)), name)

    def test_manifest_template_is_valid_json(self):
        p = os.path.join(ROOT, "docs", "mobile-catalog", "source-acquisition", "SOURCE_PACK_MANIFEST_TEMPLATE.json")
        json.load(open(p, encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
