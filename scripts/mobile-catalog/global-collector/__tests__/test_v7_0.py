"""GMC V7.0 — Device Physical Compatibility Intelligence (offline fixtures).

Fixture records are TEST DATA ONLY — never live production data. Covers geometry/unit normalization, tolerance
boundaries, case/protector/display engines (hard blockers, fail-closed display), evidence + confidence, alias
resolution (4G/5G, Pro/Pro+, model code, ambiguity), supplier feed parsing, claim->edge expansion, conflict
detection, workshop verification, review queues, templates, Excel==JSON, and governance.
"""
import csv
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.dirname(ROOT))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v66 import model_identity as MI
from v70 import measurement_units as U
from v70 import geometry_normalizer as GN
from v70 import physical_schema as PS
from v70 import part_master as PM
from v70 import model_alias_resolver as AR
from v70 import device_matcher as DM
from v70 import case_compatibility_engine as CASE
from v70 import protector_compatibility_engine as PROT
from v70 import display_module_compatibility_engine as DISP
from v70 import confidence_engine as CONF
from v70 import evidence_engine as EV
from v70 import conflict_engine as CE
from v70 import workshop_verification as WV
from v70 import compatibility_claim_parser as CP
from v70 import compatibility_graph as CG
from v70 import review_queue_builder as RQ
from v70 import import_preview as IP

TH = U.DEFAULT_THRESHOLDS


class TestUnitsAndGeometry(unittest.TestCase):
    def test_unit_conversion(self):
        self.assertEqual(U.parse_length_mm("6.2 in"), round(6.2 * 25.4, 4))
        self.assertEqual(U.parse_length_mm("15.8cm"), 158.0)
        self.assertEqual(U.parse_length_mm("160.1"), 160.1)
        self.assertEqual(U.parse_mass_g("0.2 kg"), 200.0)
        self.assertEqual(U.parse_inches('6.5"'), 6.5)

    def test_geometry_normalization_no_fabrication(self):
        g = GN.normalize_geometry({"body_height_mm": "160,1", "body_width_mm": "76.8", "notch_type": "punch_hole"}, EV.TIER_1, "u")
        self.assertNotIn("body_height_mm", g["values"])   # unparseable -> dropped, not guessed
        self.assertEqual(g["values"]["body_width_mm"], 76.8)
        self.assertIn("body_width_mm", g["provenance"])

    def test_geometry_provenance_retains_source_id_url_tier(self):
        # directive #6: keep source_id + source_url + evidence_tier per field
        g = GN.normalize_geometry({"body_height_mm": "160.1"}, EV.TIER_1, "https://official/spec", source_id="samsung_a15_official")
        pv = g["provenance"]["body_height_mm"]
        self.assertEqual(pv["source_id"], "samsung_a15_official")
        self.assertEqual(pv["source_url"], "https://official/spec")
        self.assertEqual(pv["source_tier"], EV.TIER_1)

    def test_tolerance_boundary(self):
        self.assertTrue(U.within(160.0, 160.5, 0.5))
        self.assertFalse(U.within(160.0, 160.6, 0.5))


class TestCaseEngine(unittest.TestCase):
    def _dev(self, **o):
        return {"body_height_mm": 160.0, "body_width_mm": 76.0, "body_thickness_mm": 8.0, "camera_island_position": "top-left",
                "power_button_position": "right", "volume_button_position": "right", "charging_port_position": "bottom-center",
                "corner_radius_mm": 3.0, **o}

    def _part(self, **o):
        return {"part_height_mm": 160.0, "part_width_mm": 76.0, "part_thickness_mm": 8.0, "camera_cutout_geometry": "top-left",
                "button_geometry": "right", "port_cutout_geometry": "bottom-center", "corner_radius_mm": 3.0, **o}

    def test_exact_geometry_verified_exact(self):
        r = CASE.evaluate(self._dev(), self._part(), TH)
        self.assertEqual(r["compatibility_level"], "VERIFIED_EXACT")

    def test_camera_mismatch_not_compatible(self):
        r = CASE.evaluate(self._dev(), self._part(camera_cutout_geometry="top-center"), TH)
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")
        self.assertFalse(r["hard_constraints_passed"])

    def test_blocked_port_not_compatible(self):
        r = CASE.evaluate(self._dev(), self._part(port_cutout_geometry="blocked"), TH)
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")

    def test_minor_tolerance_likely(self):
        r = CASE.evaluate(self._dev(), self._part(part_height_mm=160.7), TH)   # 0.7 > 0.5 tol -> decays
        self.assertEqual(r["compatibility_level"], "LIKELY_COMPATIBLE")

    def test_body_oversize_blocker(self):
        r = CASE.evaluate(self._dev(), self._part(part_height_mm=163.0), TH)
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")


class TestProtectorEngine(unittest.TestCase):
    def _dev(self, **o):
        return {"front_glass_height_mm": 150.0, "front_glass_width_mm": 71.0, "notch_type": "punch_hole",
                "screen_curvature": "flat", "corner_radius_mm": 3.0, "earpiece_position": "top-center",
                "front_camera_position": "top-center", **o}

    def _part(self, **o):
        return {"part_height_mm": 150.0, "part_width_mm": 71.0, "notch_compatibility": "punch_hole", "shape": "flat",
                "corner_radius_mm": 3.0, "cutout_geometry": "top-center", **o}

    def test_exact_verified(self):
        r = PROT.evaluate(self._dev(), self._part(), TH)
        self.assertEqual(r["compatibility_level"], "VERIFIED_EXACT")
        self.assertEqual(r["protector_class"], "EXACT_FULL_COVERAGE")

    def test_notch_mismatch_not_compatible(self):
        r = PROT.evaluate(self._dev(), self._part(notch_compatibility="notch"), TH)
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")
        self.assertEqual(r["protector_class"], "CUTOUT_MISMATCH")

    def test_curved_flat_mismatch(self):
        r = PROT.evaluate(self._dev(screen_curvature="curved"), self._part(shape="flat"), TH)
        self.assertEqual(r["protector_class"], "CURVATURE_MISMATCH")
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")

    def test_universal_cut(self):
        r = PROT.evaluate(self._dev(), {"shape": "universal", "notch_compatibility": "universal"}, TH)
        self.assertEqual(r["protector_class"], "UNIVERSAL_CUT_FIT")
        self.assertEqual(r["compatibility_level"], "LIKELY_COMPATIBLE")


class TestDisplayEngine(unittest.TestCase):
    def _dev(self, **o):
        return {"connector_type": "BTB-40", "connector_pin_count": 40, "pinout_id": "P1", "flex_code": "DS-A155", **o}

    def _part(self, **o):
        return {"connector_type": "BTB-40", "connector_pin_count": 40, "pinout_id": "P1", "flex_code": "DS-A155", **o}

    def test_different_connector_not_compatible(self):
        r = DISP.evaluate(self._dev(), self._part(connector_type="BTB-38"), {}, TH)
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")

    def test_different_pinout_not_compatible(self):
        r = DISP.evaluate(self._dev(), self._part(pinout_id="P2"), {}, TH)
        self.assertEqual(r["compatibility_level"], "NOT_COMPATIBLE")

    def test_part_number_and_workshop_verified_exact(self):
        r = DISP.evaluate(self._dev(), self._part(), {"part_number_match": True, "workshop_success": True}, TH)
        self.assertEqual(r["compatibility_level"], "VERIFIED_EXACT")
        self.assertEqual(r["display_evidence_level"], "A")

    def test_incomplete_connector_unknown(self):
        r = DISP.evaluate({"connector_type": "BTB-40"}, {"connector_type": "BTB-40"}, {}, TH)   # pins/pinout/flex missing
        self.assertEqual(r["compatibility_level"], "UNKNOWN")

    def test_supplier_claim_alone_not_verified(self):
        r = DISP.evaluate({"connector_type": "BTB-40"}, {"connector_type": "BTB-40"}, {"supplier_cross_ref": False}, TH)
        self.assertEqual(r["compatibility_level"], "UNKNOWN")

    def test_size_alone_never_verified(self):
        r = DISP.evaluate({"display_size_inch": 6.5, "resolution": "1080x2400"},
                          {"resolution": "1080x2400"}, {"technically_probable": True}, TH)
        self.assertNotIn(r["compatibility_level"], ("VERIFIED_EXACT", "VERIFIED_COMPATIBLE"))

    def test_tier1_source_without_connector_stays_unknown(self):
        # a Tier-1-sourced module with NO critical connector data and no part-number match must fail-closed to UNKNOWN
        r = DISP.evaluate({"connector_type": "BTB-40"}, {"connector_type": "BTB-40"}, {"service_manual_equiv": True}, TH)
        self.assertEqual(r["compatibility_level"], "UNKNOWN")

    def test_service_manual_with_full_connector_verified(self):
        r = DISP.evaluate(self._dev(), self._part(), {"service_manual_equiv": True}, TH)
        self.assertEqual(r["compatibility_level"], "VERIFIED_EXACT")


class TestConfidence(unittest.TestCase):
    def test_visual_only_never_exceeds_low(self):
        self.assertEqual(CONF.assess(evidence=[{"tier": EV.TIER_3, "source_id": "s"}], level="LIKELY_COMPATIBLE", geometry_match=True, missing_critical=False, visual_only=True), CONF.LOW)

    def test_manufacturer_very_high(self):
        self.assertEqual(CONF.assess(evidence=[{"tier": EV.TIER_1, "source_id": "m"}], level="VERIFIED_EXACT", geometry_match=True, missing_critical=False), CONF.VERY_HIGH)

    def test_missing_critical_unverified(self):
        self.assertEqual(CONF.assess(evidence=[], level="UNKNOWN", geometry_match=False, missing_critical=True), CONF.UNVERIFIED)


class TestAlias(unittest.TestCase):
    def _devices(self):
        return [{"brand": "Samsung", "commercial_model": "Galaxy A15", "variant": "base", "canonical_key": ["V6_7", "samsung", "galaxy a15", "base", "global"], "model_codes": ["SM-A155F"]},
                {"brand": "Samsung", "commercial_model": "Galaxy A15 5G", "variant": "5G", "canonical_key": ["V6_7", "samsung", "galaxy a15 5g", "5g", "global"], "model_codes": ["SM-A156B"]}]

    def test_model_code_exact(self):
        idx = AR.build_index(self._devices())
        r = AR.resolve("SM-A155F", idx)
        self.assertEqual(r["match_type"], AR.MODEL_CODE_EXACT)
        self.assertFalse(r["human_review_required"])
        self.assertEqual(r["matched_canonical_model"], "Galaxy A15")

    def test_exact_identity(self):
        idx = AR.build_index(self._devices())
        r = AR.resolve("Samsung Galaxy A15", idx)
        self.assertEqual(r["match_type"], AR.EXACT_IDENTITY)

    def test_4g_5g_separate(self):
        idx = AR.build_index(self._devices())
        r5 = AR.resolve("Galaxy A15 5G", idx, "Samsung")
        self.assertEqual(r5["matched_canonical_model"], "Galaxy A15 5G")     # not merged into A15 (4G)

    def test_variant_ambiguous_review(self):
        devs = [{"brand": "Apple", "commercial_model": "iPhone 15 Pro", "variant": "Pro", "canonical_key": ["V6_7", "apple", "iphone 15 pro", "pro", "global"], "model_codes": []}]
        idx = AR.build_index(devs)
        r = AR.resolve("iPhone 15 Pro Max", idx, "Apple")   # Pro Max not present -> must not merge into Pro
        self.assertIn(r["match_type"], (AR.VARIANT_AMBIGUOUS, AR.NO_MATCH))
        self.assertTrue(r["human_review_required"])


class TestWorkshop(unittest.TestCase):
    def test_success_status(self):
        w = WV.normalize({"part_id": "p", "target_device": "Galaxy A15", "installation_attempted": "yes", "installation_successful": "yes", "power_on_successful": "yes", "touch_test_passed": "yes", "display_test_passed": "yes"})
        self.assertEqual(w["status"], "VERIFIED_FUNCTIONAL_SUCCESS")

    def test_failure_status(self):
        w = WV.normalize({"part_id": "p", "target_device": "Galaxy A15", "installation_attempted": "yes", "installation_successful": "no"})
        self.assertEqual(w["status"], "VERIFIED_INSTALL_FAILURE")

    def test_partial_function(self):
        w = WV.normalize({"part_id": "p", "target_device": "Galaxy A15", "installation_attempted": "yes", "installation_successful": "yes", "power_on_successful": "yes", "touch_test_passed": "yes", "display_test_passed": "yes", "fingerprint_test_passed": "no"})
        self.assertEqual(w["status"], "VERIFIED_PARTIAL_FUNCTION")
        self.assertFalse(WV.is_success(w["status"]))

    def test_no_credentials_stored(self):
        w = WV.normalize({"part_id": "p", "target_device": "x", "technician_password": "secret", "installation_successful": "yes", "installation_attempted": "yes"})
        self.assertFalse(any("password" in k.lower() for k in w))


class TestClaimsAndConflicts(unittest.TestCase):
    def test_column_aliases_and_expand(self):
        m = CP.resolve_row({"type": "TEMPERED_GLASS", "fits": "Galaxy A15; Galaxy A25", "screen_size": "6.5", "weird": "keep"})
        self.assertEqual(m["part_type"], "TEMPERED_GLASS")
        self.assertEqual(CP.expand_models(m["claimed_compatible_models"]), ["Galaxy A15", "Galaxy A25"])
        self.assertEqual(m["source_metadata"]["weird"], "keep")

    def test_part_number_multi_geometry_conflict(self):
        parts = [{"manufacturer_part_number": "PN1", "geometry": {"connector_type": "BTB-40", "pinout_id": "P1"}},
                 {"manufacturer_part_number": "PN1", "geometry": {"connector_type": "BTB-38", "pinout_id": "P2"}}]
        self.assertTrue(CE.part_number_multi_geometry(parts))

    def test_supplier_claim_vs_geometry(self):
        edge = {"supplier_claimed": True, "compatibility_level": "NOT_COMPATIBLE", "hard_constraint_failures": [{"constraint": "camera"}], "part_id": "p", "target_device_id": "d"}
        self.assertIsNotNone(CE.supplier_claim_vs_geometry(edge))

    def test_workshop_contradiction(self):
        edge = {"supplier_claimed": True, "part_id": "p", "target_device_id": "d"}
        self.assertIsNotNone(CE.workshop_vs_claim(edge, "VERIFIED_INSTALL_FAILURE"))


class TestGraphAndPipeline(unittest.TestCase):
    def _devices(self):
        return [{"brand": "Samsung", "commercial_model": "Galaxy A15", "variant": "base", "region": "global",
                 "canonical_key": ["V6_7", "samsung", "galaxy a15", "base", "global"], "catalog_row_id": "v70:a15",
                 "model_codes": ["SM-A155F"], "manufacturer_part_numbers": []}]

    def _geometry(self):
        return {"v70:a15": {"values": {"body_height_mm": 160.0, "body_width_mm": 76.0, "body_thickness_mm": 8.0,
                                       "camera_island_position": "top-left", "power_button_position": "right",
                                       "volume_button_position": "right", "charging_port_position": "bottom-center", "corner_radius_mm": 3.0}}}

    def test_claim_expands_to_edge(self):
        idx = AR.build_index(self._devices())
        part = {"part_id": "part:1", "part_category": "CASE", "part_type": "CASE", "source_tier": EV.TIER_3, "source_id": "distA",
                "claimed_compatible_models": ["Galaxy A15"], "geometry": {"part_height_mm": 160.0, "part_width_mm": 76.0, "part_thickness_mm": 8.0, "camera_cutout_geometry": "top-left", "button_geometry": "right", "port_cutout_geometry": "bottom-center", "corner_radius_mm": 3.0}}
        graph = CG.build_edges([part], idx, self._geometry(), {}, TH, "2026-01-01T00:00:00Z")
        self.assertEqual(len(graph["edges"]), 1)
        self.assertEqual(graph["edges"][0]["compatibility_level"], "VERIFIED_EXACT")

    def test_ambiguous_claim_no_edge(self):
        idx = AR.build_index(self._devices())
        part = {"part_id": "part:2", "part_category": "PROTECTOR", "part_type": "TEMPERED_GLASS", "source_tier": EV.TIER_3,
                "source_id": "distA", "claimed_compatible_models": ["Galaxy A15 Ultra"], "geometry": {}}
        graph = CG.build_edges([part], idx, {}, {}, TH, "t")
        self.assertEqual(len(graph["edges"]), 0)              # ambiguous variant -> no auto edge
        self.assertTrue(graph["ambiguous"] or graph["unmatched"])

    def test_aftermarket_display_claim_resolves_to_phone_brand(self):
        # the part manufacturer (aftermarket) must NOT be forced as the phone-brand hint; the claim string carries it
        idx = AR.build_index(self._devices())
        part = {"part_id": "d1", "part_category": "DISPLAY", "part_type": "OLED_MODULE", "manufacturer": "GenericCo",
                "source_tier": EV.TIER_3, "source_id": "distA", "claimed_compatible_models": ["Galaxy A15"], "geometry": {}}
        graph = CG.build_edges([part], idx, {}, {}, TH, "t")
        self.assertEqual(len(graph["edges"]), 1)                              # resolves despite aftermarket manufacturer
        self.assertEqual(graph["edges"][0]["compatibility_level"], "UNKNOWN")  # no connector data -> fail-closed

    def test_import_preview_only_verified(self):
        edges = [{"part_id": "p", "target_device_id": "d", "compatibility_type": "CASE_FIT", "compatibility_level": "VERIFIED_EXACT", "confidence": "MEDIUM"},
                 {"part_id": "p2", "target_device_id": "d", "compatibility_type": "CASE_FIT", "compatibility_level": "LIKELY_COMPATIBLE", "confidence": "LOW"}]
        p = IP.build_import_preview(edges, 0, 0, 0, 0, 0)
        self.assertEqual(len(p["reviewable_compatibility_edges"]), 1)     # only VERIFIED
        self.assertTrue(p["preview_only"]); self.assertEqual(p["would_import"], []); self.assertFalse(p["production_db_approved"])


class TestGeometryUnmatchedReview(unittest.TestCase):
    """Regression: unmatched device-geometry rows go to review (traceable), never silently dropped or merged."""

    def test_runner_routes_unmatched_geometry_to_review(self):
        import subprocess
        repo = os.path.dirname(os.path.dirname(os.path.dirname(ROOT)))  # global-collector -> .../REBUILD
        v67 = os.path.join(repo, "data", "mobile-catalog-research", "global-collector-v6-7", "canonical_devices.jsonl")
        if not os.path.exists(v67):
            self.skipTest("V6.7 canonical catalog not present")
        d = tempfile.mkdtemp()
        man = os.path.join(d, "m.json")
        with open(man, "w", encoding="utf-8") as f:
            json.dump({"sources": [{"source_id": "s1", "source_name": "Off", "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE",
                                    "imported_at": "2026-01-01T00:00:00Z", "source_url": "https://x", "official_manufacturer": True}]}, f)
        geo = os.path.join(d, "g.csv")
        with open(geo, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f); w.writerow(["source_id", "brand", "commercial_model", "body_height_mm", "body_width_mm", "body_thickness_mm"])
            w.writerow(["s1", "Apple", "iPhone 15", "147.6", "71.6", "7.8"])          # exact canonical match
            w.writerow(["s1", "Samsung", "Galaxy A15 5G", "160.1", "76.8", "8.4"])    # only base "Galaxy A15" is canonical -> review
        runner = os.path.join(repo, "scripts", "mobile-catalog", "global-collector", "v70", "run_compatibility_intelligence.py")
        out = subprocess.run([sys.executable, runner, "--source-manifest", man, "--device-geometry-csv", geo, "--offline", "--dry-run"],
                             cwd=repo, capture_output=True, text=True, timeout=180)
        rep = json.loads(out.stdout)
        self.assertEqual(rep["geometry_unmatched_to_review"], 1)      # A15 5G routed to review
        self.assertGreaterEqual(rep["geometry_covered_devices"], 1)   # iPhone 15 attached
        self.assertTrue(rep["invariants_all_passed"])
        self.assertEqual(rep["compatibility_edges"], 0)               # dimensions alone -> zero edges


class TestGovernance(unittest.TestCase):
    def test_no_db_business_or_prompt(self):
        for name in os.listdir(os.path.join(ROOT, "v70")):
            if not name.endswith(".py"):
                continue
            s = open(os.path.join(ROOT, "v70", name), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            low = s.lower()
            for banned in ("input(", "add_to_cart", "insert into", "update device_models", "sqlite3.connect",
                           "getpass", "webdriver", "solve_captcha", "checkout", "login("):
                self.assertNotIn(banned, low, f"{name}:{banned}")

    def test_part_master_no_fabrication(self):
        p = PM.normalize_part({"part_type": "CASE", "part_height_mm": "abc"}, EV.TIER_3, "u")
        self.assertNotIn("part_height_mm", p["geometry"])     # unparseable dropped

    def test_part_ids_unique_without_part_numbers(self):
        # regression: distinct supplier claims lacking part numbers must NOT collide on part_id
        a = PM.normalize_part({"part_type": "DISPLAY_ASSEMBLY", "source_id": "sA", "claimed_compatible_models": "Galaxy A14 4G"}, EV.TIER_3, "uA")
        b = PM.normalize_part({"part_type": "DISPLAY_ASSEMBLY", "source_id": "sB", "claimed_compatible_models": "Galaxy A13 5G"}, EV.TIER_3, "uB")
        self.assertNotEqual(a["part_id"], b["part_id"])
        # same manufacturer_part_number across sources still dedupes to one id
        c = PM.normalize_part({"part_type": "DISPLAY_ASSEMBLY", "manufacturer_part_number": "GH-1", "source_id": "sC"}, EV.TIER_3, "uC")
        d = PM.normalize_part({"part_type": "DISPLAY_ASSEMBLY", "manufacturer_part_number": "GH-1", "source_id": "sD"}, EV.TIER_3, "uD")
        self.assertEqual(c["part_id"], d["part_id"])

    def test_excel_equals_json_smoke(self):
        from v70 import output_writer as OW
        from v70.excel_builder import build, build_templates
        d = tempfile.mkdtemp()
        OW.write_jsonl(d, "canonical_devices.jsonl", [{"brand": "Samsung", "commercial_model": "Galaxy A15", "variant": "base"}])
        OW.write_json(d, "collection_report.json", {"canonical_devices": 1, "compatibility_edges": 0, "conflicts": 0})
        OW.write_json(d, "aggregate_invariant_report.json", {"invariants": [], "all_passed": True})
        OW.write_json(d, "import_preview.json", {"preview_only": True, "would_import": [], "reviewable_compatibility_edges": [], "production_db_approved": False, "human_import_approved": False})
        path = build(d)
        self.assertTrue(os.path.exists(path))
        self.assertTrue(build_templates(d))


if __name__ == "__main__":
    unittest.main(verbosity=2)
