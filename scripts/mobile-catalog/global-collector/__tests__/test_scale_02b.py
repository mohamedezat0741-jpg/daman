"""SCALE-02B tests: catalog value estimator (+ priority scoring, fail-closed on invalid pack), the supplier queue
model (candidate validation, fabrication guards, marketplace-never-Tier1/2, state machine), the discovery seed
integrity (real attributable candidates only, empty contacts, category minimums), and the acquisition plan
(projected vs actual strictly separated, balanced first-10). No Dev DB writes; no external sends."""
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

from inbox import (estimate_catalog_value as EST, queue_model as QM, discovery_seed as DS,
                   run_acquisition_plan as PLAN, run_discovery_queue as DQ)


def _pack(dirpath, name, text, manifest=None):
    with open(os.path.join(dirpath, name), "w", encoding="utf-8") as f:
        f.write(text)
    if manifest is not None:
        with open(os.path.join(dirpath, "source_pack.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f)
    return dirpath


_HYDRO = ("brand,commercial_model,claimed_compatible_models,model_codes,supplier_part_number\n"
          "Samsung,Galaxy A12,Galaxy A12 / A13 5G / A04s,SM-A125F;SM-A135F,HG-A12\n"
          "Xiaomi,Redmi Note 11,Redmi Note 11 4G/5G / Note 11S,,HG-RN11\n")


class TestEstimator(unittest.TestCase):
    def test_valid_pack_estimates_and_score(self):
        d = _pack(tempfile.mkdtemp(), "h.csv", _HYDRO, {"source_category": "hydrogel_template_system", "country": "EG"})
        r, code = EST.estimate(d)
        self.assertEqual(code, 0)
        self.assertTrue(r["valid"])
        self.assertGreaterEqual(r["estimated_model_claims"], 5)      # expanded across combined lists
        self.assertEqual(r["estimated_edges"], r["estimated_resolved_claims"])
        self.assertGreater(r["priority_score"], 40)                  # template + model codes + SKU + EG + recent
        self.assertIn("supplier_fitment_claims", r["expected_gate_contribution"])
        self.assertIn("PLANNING ESTIMATE", r["note"])

    def test_invalid_pack_nonzero(self):
        d = _pack(tempfile.mkdtemp(), "readme.txt", "nothing structured here")
        r, code = EST.estimate(d)
        self.assertEqual(code, 12)
        self.assertFalse(r["valid"])
        self.assertEqual(EST.main([d]), 12)

    def test_pdf_only_is_valid_but_review_heavy(self):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "cat.pdf"), "wb") as f:
            f.write(b"%PDF-1.4 fake")
        r, code = EST.estimate(d)
        self.assertEqual(code, 0)
        self.assertGreaterEqual(r["expected_review_burden"], 50)

    def test_main_usage_exit(self):
        self.assertEqual(EST.main([]), 2)


class TestQueueModel(unittest.TestCase):
    def _rec(self, **over):
        base = {k: "" for k in QM.REQUIRED_FIELDS}
        base.update({"source_candidate_id": "c1", "organization": "Acme", "website": "https://acme.example",
                     "source_category": "display_module_supplier", "discovery_evidence_url": "https://ev.example",
                     "source_tier_candidate": "TIER_3_SUPPLIER_FITMENT_CLAIM", "acquisition_priority": "HIGH"})
        base.update(over)
        return base

    def test_valid_candidate(self):
        self.assertEqual(QM.validate_candidate(self._rec()), [])

    def test_missing_evidence_is_rejected(self):
        self.assertIn("missing_discovery_evidence", QM.validate_candidate(self._rec(discovery_evidence_url="")))

    def test_marketplace_cannot_be_tier1_or_tier2(self):
        p = QM.validate_candidate(self._rec(source_category="marketplace_aggregator",
                                            source_tier_candidate="TIER_2_TRUSTED_REPAIR_REFERENCE"))
        self.assertIn("marketplace_cannot_be_tier1_or_tier2", p)

    def test_guessed_contact_without_public_source_rejected(self):
        p = QM.validate_candidate(self._rec(contact_email="guess@x.com"))
        self.assertIn("contact_not_publicly_sourced:contact_email", p)
        self.assertEqual(QM.validate_candidate(self._rec(contact_email="p@x.com", contact_public_source="https://x")), [])

    def test_state_machine_transitions(self):
        self.assertTrue(QM.valid_transition("PACK_RECEIVED", "VERIFYING"))
        self.assertTrue(QM.valid_transition("VERIFYING", "ACCEPTED"))
        self.assertFalse(QM.valid_transition("DISCOVERED", "ACCEPTED"))
        self.assertFalse(QM.valid_transition("CLOSED", "CONTACTED"))
        for s in QM.STATES:
            self.assertIn(s, QM.TRANSITIONS)


class TestDiscoverySeed(unittest.TestCase):
    def test_all_candidates_valid_and_attributable(self):
        recs = DS.build_records()
        report = QM.validate_queue(recs)
        self.assertEqual(report["invalid"], 0, report["problems"][:3])
        self.assertGreaterEqual(len(recs), 70)

    def test_contacts_empty_by_default(self):
        for r in DS.build_records():
            self.assertEqual(r["contact_email"], "")
            self.assertEqual(r["WhatsApp"], "")
            self.assertEqual(r["Telegram"], "")

    def test_every_candidate_has_evidence_url(self):
        for r in DS.build_records():
            self.assertTrue(r["discovery_evidence_url"].startswith("http"))

    def test_no_marketplace_elevated(self):
        for r in DS.build_records():
            if r["source_category"] == "marketplace_aggregator" or r["source_tier_candidate"] == "MARKETPLACE_AGGREGATOR":
                self.assertNotIn(r["source_tier_candidate"], QM._TIER_1_2)

    def test_category_minimums_met(self):
        by = {}
        for r in DS.build_records():
            by[r["source_category"]] = by.get(r["source_category"], 0) + 1
        self.assertGreaterEqual(by.get("hydrogel_template_system", 0), 15)
        self.assertGreaterEqual(by.get("display_module_supplier", 0), 15)
        self.assertGreaterEqual(by.get("screen_protector_supplier", 0), 10)
        self.assertGreaterEqual(by.get("case_accessory_supplier", 0), 10)
        self.assertGreaterEqual(by.get("spare_parts_catalog", 0), 10)
        self.assertGreaterEqual(by.get("official_device_evidence", 0), 10)


class TestAcquisitionPlan(unittest.TestCase):
    def test_plan_separates_projected_from_actual(self):
        out = tempfile.mkdtemp()
        p = PLAN.build(out=out)
        self.assertIn("PLANNING ESTIMATES ONLY", p["disclaimer"])
        self.assertEqual(p["actual_current"], dict(PLAN.BASELINE))    # real values, unchanged
        self.assertEqual(p["gate_status"], "GMC_SCALE_02_BLOCKED_INSUFFICIENT_REAL_SOURCE_FILES")
        self.assertTrue(os.path.exists(os.path.join(out, "acquisition_plan.json")))

    def test_first_10_is_balanced_mix(self):
        p = PLAN.build(out=tempfile.mkdtemp())
        first10 = p["recommended_first_10_contacts"]
        self.assertEqual(len(first10), 10)
        cats = [x["category"] for x in first10]
        self.assertEqual(cats.count("hydrogel_template_system"), 4)
        self.assertEqual(cats.count("display_module_supplier"), 3)
        self.assertEqual(cats.count("screen_protector_supplier"), 1)
        self.assertEqual(cats.count("case_accessory_supplier"), 1)
        self.assertEqual(cats.count("official_device_evidence"), 1)

    def test_all_sources_blocked_by_missing_contact_and_no_network_block(self):
        p = PLAN.build(out=tempfile.mkdtemp())
        self.assertEqual(p["sources_blocked_by_missing_contact"], p["candidate_count"])  # contacts intentionally empty
        self.assertEqual(p["sources_blocked_by_network"], 0)


class TestDiscoveryQueueBuild(unittest.TestCase):
    def test_build_writes_runtime_queue_and_scaffolds(self):
        out = tempfile.mkdtemp()
        r = DQ.build(out=out)
        self.assertEqual(r["status"], "OK")
        self.assertGreaterEqual(r["written"], 70)
        self.assertTrue(os.path.exists(os.path.join(out, "candidate_sources.jsonl")))
        for fn in DQ.TRACKING_FILES:
            self.assertTrue(os.path.exists(os.path.join(out, fn)))


class TestOutreachDrafts(unittest.TestCase):
    def test_all_outreach_drafts_present(self):
        base = os.path.join(ROOT, "docs", "mobile-catalog", "source-acquisition", "outreach")
        for name in ("HYDROGEL_VENDOR_REQUEST_AR.md", "HYDROGEL_VENDOR_REQUEST_EN.md",
                     "DISPLAY_SUPPLIER_REQUEST_AR.md", "DISPLAY_SUPPLIER_REQUEST_EN.md",
                     "CASE_PROTECTOR_REQUEST_AR.md", "CASE_PROTECTOR_REQUEST_EN.md",
                     "OFFICIAL_DISTRIBUTOR_REQUEST_AR.md", "OFFICIAL_DISTRIBUTOR_REQUEST_EN.md",
                     "WHATSAPP_SHORT_REQUEST_AR.txt", "EMAIL_SUBJECTS_AR_EN.txt",
                     "FOLLOWUP_1_AR_EN.md", "FOLLOWUP_2_AR_EN.md"):
            self.assertTrue(os.path.exists(os.path.join(base, name)), name)

    def test_drafts_request_existing_export_not_rebuild(self):
        base = os.path.join(ROOT, "docs", "mobile-catalog", "source-acquisition", "outreach")
        en = open(os.path.join(base, "HYDROGEL_VENDOR_REQUEST_EN.md"), encoding="utf-8").read().lower()
        self.assertIn("as-is", en)
        self.assertIn("rebuild", en)                             # asks for existing export, not a manual rebuild
        self.assertIn("export of your existing", en)


if __name__ == "__main__":
    unittest.main()
