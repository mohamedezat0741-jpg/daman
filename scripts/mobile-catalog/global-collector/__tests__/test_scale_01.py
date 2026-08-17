"""SCALE-01 tests: raw-lake dedup/resume/streaming, deterministic IDs, evidence preservation, candidate lifecycle +
auto-approval rules, alias/model-code collisions, bulk expansion, generic imports, unresolved routing, edge dedup,
graph replay, category compatibility rules, workshop promotion, performance fixtures, zero Dev-DB writes."""
import csv
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
GC = os.path.dirname(HERE)                               # global-collector
MC = os.path.dirname(GC)                                 # mobile-catalog
sys.path.insert(0, MC)
sys.path.insert(0, GC)

from scale import raw_lake, generic_importers as GI, normalize as NZ, candidate_queue as CQ, compat_graph as CG
from scale import scale_fixtures as F, workshop as WS
from v66 import model_identity as MI


def _devs():
    return [{"brand": "Samsung", "commercial_model": "Galaxy A14", "variant": "base",
             "canonical_key": ["V6_7", "samsung", "galaxy a14", "base"], "catalog_row_id": "d:a14",
             "model_codes": ["SM-A145F"], "aliases": ["Galaxy A14 4G"], "strongest_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE"},
            {"brand": "Samsung", "commercial_model": "Galaxy A14 5G", "variant": "5G",
             "canonical_key": ["V6_7", "samsung", "galaxy a14 5g", "5g"], "catalog_row_id": "d:a145g",
             "model_codes": ["SM-A146B"], "aliases": [], "strongest_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE"}]


class TestRawLake(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.recs = [{"raw_title": "A", "raw_text": "x", "raw_fields": {"m": 1}, "collected_at": "2026-07-29T00:00:00Z", "record_type": "DEVICE_SPECIFICATION", "parse_status": "OK"},
                     {"raw_title": "A", "raw_text": "x", "raw_fields": {"m": 1}, "collected_at": "2026-07-29T00:00:00Z", "record_type": "DEVICE_SPECIFICATION", "parse_status": "OK"}]  # dup

    def test_content_dedup(self):
        s = raw_lake.write_records("s1", "TIER_2_TRUSTED_REPAIR_REFERENCE", self.recs, "v", "r", root=self.d)
        self.assertEqual((s["written"], s["deduped"]), (1, 1))

    def test_collection_resume(self):
        raw_lake.write_records("s1", "TIER_2_TRUSTED_REPAIR_REFERENCE", self.recs[:1], "v", "r1", root=self.d)
        s2 = raw_lake.write_records("s1", "TIER_2_TRUSTED_REPAIR_REFERENCE", self.recs, "v", "r2", root=self.d)  # resume: already seen
        self.assertEqual(s2["written"], 0)

    def test_deterministic_ids(self):
        self.assertEqual(raw_lake.content_hash("A", "x", {"m": 1}), raw_lake.content_hash("A", "x", {"m": 1}))
        self.assertEqual(CG.edge_id("CLAIMED_FIT", "a", "b"), CG.edge_id("CLAIMED_FIT", "a", "b"))

    def test_streaming_and_quarantine(self):
        recs = [{"raw_title": "ok", "raw_fields": {}, "collected_at": "2026-07-29T00:00:00Z", "record_type": "PARTS", "parse_status": "OK"},
                {"raw_title": "bad", "raw_fields": {}, "collected_at": "2026-07-29T00:00:00Z", "record_type": "PARTS", "parse_status": "PARSE_ERROR", "parse_errors": ["boom"]}]
        s = raw_lake.write_records("s2", "TIER_3_SUPPLIER_FITMENT_CLAIM", recs, "v", "r", root=self.d)
        self.assertEqual(s["quarantined"], 1)
        self.assertEqual(sum(1 for _ in raw_lake.stream_records(self.d, "s2")), 1)  # quarantined excluded from stream


class TestNormalizeAndImport(unittest.TestCase):
    def test_field_provenance_preserved(self):
        rec = {"source_id": "off", "source_url": "https://x", "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "collected_at": "t", "parser_version": "v"}
        p = NZ.normalize_field("body_height_mm", "160.1 mm", rec)
        self.assertEqual(p["normalized_value"], 160.1)
        for k in ("source_id", "source_url", "source_tier", "raw_value", "confidence", "extraction_method", "collected_at"):
            self.assertIn(k, p)

    def test_generic_csv_import(self):
        d = tempfile.mkdtemp(); p = os.path.join(d, "a.csv")
        with open(p, "w", newline="") as f:
            csv.DictWriter(f, fieldnames=["brand", "commercial_model"]).writeheader()
        with open(p, "a", newline="") as f:
            csv.writer(f).writerow(["Samsung", "Galaxy A12"])
        out = GI.import_file(p, "DEVICE_SPECIFICATION", "t")
        self.assertFalse(out["skipped"]); self.assertEqual(len(out["records"]), 1)

    def test_pdf_declared_not_fabricated(self):
        out = GI.import_file("x.pdf", "CASE_PRODUCT", "t")
        self.assertTrue(out["skipped"]); self.assertIn("PDF", out["reason"])


class TestCandidateQueue(unittest.TestCase):
    def test_tier1_auto_approves(self):
        c = CQ.build_candidate("Samsung", "Galaxy NEW 5G", [{"source_id": "off", "source_tier": CQ.T1, "model_codes": ["SM-N1"]}])
        self.assertEqual(CQ.run_queue([c], _devs())["candidates"][0]["state"], CQ.AUTO_APPROVED_IDENTITY)

    def test_tier3_alone_insufficient(self):
        c = CQ.build_candidate("Samsung", "Galaxy NEW3 5G", [{"source_id": "sup", "source_tier": CQ.T3}])
        self.assertEqual(CQ.run_queue([c], _devs())["candidates"][0]["state"], CQ.INSUFFICIENT_EVIDENCE)

    def test_two_tier2_agree_approves(self):
        c = CQ.build_candidate("Samsung", "Galaxy T2 5G", [{"source_id": "a", "source_tier": CQ.T2}, {"source_id": "b", "source_tier": CQ.T2}])
        self.assertEqual(CQ.run_queue([c], _devs())["candidates"][0]["state"], CQ.AUTO_APPROVED_IDENTITY)

    def test_model_code_collision_reviews(self):
        c = CQ.build_candidate("Samsung", "Galaxy Clash 5G", [{"source_id": "off", "source_tier": CQ.T1, "model_codes": ["SM-A146B"]}])  # code owned by A14 5G
        r = CQ.run_queue([c], _devs())["candidates"][0]
        self.assertEqual(r["state"], CQ.REVIEW_REQUIRED); self.assertIn("model_code", r["reason"])

    def test_alias_shadow_rejected(self):
        # proposing "Galaxy A14 5G" (a real distinct device) as an alias of Galaxy A14 must fail closed (never approved)
        c = CQ.build_candidate("Samsung", "Galaxy A14 5G", [{"source_id": "off", "source_tier": CQ.T1}], proposed_alias_target="Samsung Galaxy A14")
        st = CQ.run_queue([c], _devs())["candidates"][0]["state"]
        self.assertIn(st, (CQ.REJECTED_CONFLICT, CQ.REJECTED_DUPLICATE))
        self.assertNotIn(st, (CQ.AUTO_APPROVED_ALIAS, CQ.AUTO_APPROVED_IDENTITY))

    def test_alias_shadow_distinct_name_rejected(self):
        # alias name that resolves to a DIFFERENT real device than the target -> REJECTED_CONFLICT (fail closed)
        c = CQ.build_candidate("Samsung", "Galaxy A14 5G", [{"source_id": "off", "source_tier": CQ.T1}], proposed_alias_target="Samsung Galaxy Zzz")
        # not a duplicate of target Zzz; the alias name IS a real distinct device -> conflict
        st = CQ.run_queue([c], _devs())["candidates"][0]["state"]
        self.assertIn(st, (CQ.REJECTED_CONFLICT, CQ.REJECTED_DUPLICATE))


class TestGraphReplayAndDedup(unittest.TestCase):
    def test_edge_dedup_and_bulk_expansion(self):
        parts = [{"part_id": "p1", "part_type": "DISPLAY_ASSEMBLY", "claimed_compatible_models": ["Galaxy A14", "Galaxy A14 5G"]}]
        edges = [{"part_id": "p1", "target_device_id": "d:a14", "compatibility_type": "DISPLAY_MODULE_FIT", "compatibility_level": "UNKNOWN", "strongest_evidence_tier": CQ.T3, "confidence": "UNVERIFIED", "verification_status": "UNVERIFIED", "hard_constraint_failures": []},
                 {"part_id": "p1", "target_device_id": "d:a14", "compatibility_type": "DISPLAY_MODULE_FIT", "compatibility_level": "UNKNOWN", "strongest_evidence_tier": CQ.T3, "confidence": "UNVERIFIED", "verification_status": "UNVERIFIED", "hard_constraint_failures": []}]  # identical -> dedup
        g = CG.build_graph(_devs(), parts, edges, "t")
        claimed = [e for e in g["edges"] if e["edge_type"] == "CLAIMED_FIT"]
        self.assertEqual(len(claimed), 1)                 # identical claim deduped
        self.assertTrue(any(e["edge_type"] == "ALIAS_OF" for e in g["edges"]))       # structural alias edge
        self.assertTrue(any(e["edge_type"] == "MODEL_CODE_OF" for e in g["edges"]))

    def test_category_display_stays_unknown(self):
        # supplier Tier-3 display edge maps to CLAIMED_FIT and never VERIFIED_FIT
        edges = [{"part_id": "p1", "target_device_id": "d:a14", "compatibility_type": "DISPLAY_MODULE_FIT", "compatibility_level": "UNKNOWN", "strongest_evidence_tier": CQ.T3, "confidence": "UNVERIFIED", "verification_status": "UNVERIFIED", "hard_constraint_failures": []}]
        g = CG.build_graph(_devs(), [], edges, "t")
        self.assertFalse(any(e["edge_type"] == "VERIFIED_FIT" for e in g["edges"]))


class TestWorkshopAndFixtures(unittest.TestCase):
    def test_workshop_promotion_and_no_credentials(self):
        c = WS.import_contract([{"technician_id": "t", "part_id": "p", "device_id": "d", "result": "FULL_SUCCESS", "technician_password": "secret"},
                                {"technician_id": "t", "part_id": "p2", "device_id": "d", "result": "PARTIAL_SUCCESS"}])
        self.assertEqual(c["promotable_to_verified_compatible"], 1)         # only FULL_SUCCESS promotes
        self.assertTrue(c["preview_only"]); self.assertEqual(c["dev_db_writes"], 0)
        self.assertFalse(any("password" in k.lower() for r in c["records"] for k in r))

    def test_performance_fixtures_synthetic(self):
        devs = list(F.gen_devices(50))
        self.assertEqual(len(devs), 50)
        self.assertTrue(all(d["strongest_tier"] == "SYNTHETIC" for d in devs))   # clearly synthetic, never real


class TestGovernance(unittest.TestCase):
    def test_no_db_or_business_writes(self):
        for name in os.listdir(os.path.join(GC, "..", "scale")):
            if not name.endswith(".py"):
                continue
            s = open(os.path.join(GC, "..", "scale", name), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            low = s.lower()
            for banned in ("insert into", "update device_models", "sqlite3.connect", "add_to_cart", "checkout", "getpass"):
                self.assertNotIn(banned, low, f"{name}:{banned}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
