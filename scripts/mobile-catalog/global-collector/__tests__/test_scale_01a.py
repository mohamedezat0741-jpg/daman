"""SCALE-01A hardening tests: replay integrity, Tier-2 consensus, deterministic workshop IDs, evidence-instance
preservation. Includes a two-process determinism proof for workshop IDs."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
import unittest.mock as M

HERE = os.path.dirname(os.path.abspath(__file__))
GC = os.path.dirname(HERE)
MC = os.path.dirname(GC)
REPO = os.path.dirname(os.path.dirname(GC))
sys.path.insert(0, MC)
sys.path.insert(0, GC)

from scale import raw_lake as RL, candidate_queue as CQ, workshop as WS, run_replay as RR
from v70 import model_alias_resolver as AR


def _canon():
    return [{"brand": "Samsung", "commercial_model": "Galaxy A14", "variant": "base",
             "canonical_key": ["V6_7", "samsung", "galaxy a14", "base"], "catalog_row_id": "d:a14",
             "model_codes": ["SM-A145F"], "aliases": ["Galaxy A14 4G"]}]


# ---------- Blocker 1: replay integrity ----------
class TestReplayIntegrity(unittest.TestCase):
    def _fake_writer(self, path, run_id, mutate=True):
        def _run(*a, **k):
            with open(path, "w", encoding="utf-8") as f:
                json.dump({"collection_run_id": run_id, "n": (os.urandom(4).hex() if mutate else "x")}, f)
            return type("R", (), {"returncode": 0, "stdout": "", "stderr": ""})()
        return _run

    def test_child_failure_blocks(self):
        with M.patch.object(RR.subprocess, "run", return_value=type("R", (), {"returncode": 1, "stdout": "boom", "stderr": "e"})()):
            self.assertRaises(RR.ReplayError, RR._run_v70, "rid", os.path.join(tempfile.mkdtemp(), "r.json"))

    def test_missing_report_blocks(self):
        p = os.path.join(tempfile.mkdtemp(), "r.json")
        with M.patch.object(RR.subprocess, "run", return_value=type("R", (), {"returncode": 0, "stdout": "", "stderr": ""})()):
            self.assertRaises(RR.ReplayError, RR._run_v70, "rid", p)   # returncode 0 but no report produced

    def test_stale_or_foreign_report_blocks(self):
        p = os.path.join(tempfile.mkdtemp(), "r.json")
        json.dump({"collection_run_id": "OLD-RUN"}, open(p, "w"))       # pre-existing foreign report
        with M.patch.object(RR.subprocess, "run", side_effect=self._fake_writer(p, "OLD-RUN", mutate=False)):
            self.assertRaises(RR.ReplayError, RR._run_v70, "MY-RUN", p)  # report belongs to OLD-RUN != MY-RUN

    def test_current_run_report_passes(self):
        p = os.path.join(tempfile.mkdtemp(), "r.json")
        with M.patch.object(RR.subprocess, "run", side_effect=self._fake_writer(p, "MY-RUN")):
            rep = RR._run_v70("MY-RUN", p)
        self.assertEqual(rep["collection_run_id"], "MY-RUN")


# ---------- Blocker 2: Tier-2 consensus ----------
class TestTier2Consensus(unittest.TestCase):
    def _decide(self, cand):
        return CQ.decide(dict(cand), AR.build_index(_canon()))["state"]

    def _ev(self, org, ch, **kw):
        return {"source_tier": CQ.T2, "organization": org, "content_hash": ch, **kw}

    def test_two_independent_orgs_agree_approves(self):
        c = CQ.build_candidate("Samsung", "Galaxy N1 5G", [self._ev("gsmdb", "h1"), self._ev("phonedb", "h2")])
        self.assertEqual(self._decide(c), CQ.AUTO_APPROVED_IDENTITY)

    def test_same_org_not_independent(self):
        c = CQ.build_candidate("Samsung", "Galaxy N2 5G", [self._ev("gsmdb", "h1"), self._ev("gsmdb", "h2")])
        self.assertEqual(self._decide(c), CQ.INSUFFICIENT_EVIDENCE)

    def test_mirror_urls_same_domain_not_independent(self):
        c = CQ.build_candidate("Samsung", "Galaxy N3 5G",
                               [{"source_tier": CQ.T2, "source_url": "https://gsmdb.com/a", "content_hash": "h1"},
                                {"source_tier": CQ.T2, "source_url": "https://www.gsmdb.com/b", "content_hash": "h2"}])
        self.assertEqual(self._decide(c), CQ.INSUFFICIENT_EVIDENCE)

    def test_duplicate_content_not_independent(self):
        c = CQ.build_candidate("Samsung", "Galaxy N4 5G", [self._ev("gsmdb", "hX"), self._ev("phonedb", "hX")])
        self.assertEqual(self._decide(c), CQ.INSUFFICIENT_EVIDENCE)

    def test_network_conflict_reviews(self):
        c = CQ.build_candidate("Samsung", "Galaxy N5 5G",
                               [self._ev("gsmdb", "h1", network_variant="5G"), self._ev("phonedb", "h2", network_variant="4G", commercial_model="Galaxy N5 4G")])
        self.assertEqual(self._decide(c), CQ.REVIEW_REQUIRED)

    def test_model_code_conflict_reviews(self):
        c = CQ.build_candidate("Samsung", "Galaxy N6 5G",
                               [self._ev("gsmdb", "h1", model_codes=["SM-X1"]), self._ev("phonedb", "h2", model_codes=["SM-X2"])])
        self.assertEqual(self._decide(c), CQ.REVIEW_REQUIRED)

    def test_missing_codes_may_still_agree(self):
        c = CQ.build_candidate("Samsung", "Galaxy N7 5G", [self._ev("gsmdb", "h1"), self._ev("phonedb", "h2")])
        self.assertEqual(CQ.tier2_consensus(c, c["evidence"])["result"], CQ.AGREED)


# ---------- Blocker 3: deterministic workshop IDs ----------
class TestWorkshopDeterministicId(unittest.TestCase):
    ROW = {"branch_id": "BR1", "technician_id": "T1", "tested_at": "2026-07-29", "device_id": "d1", "part_id": "p1", "result": "FULL_SUCCESS"}

    def test_stable_same_input(self):
        self.assertEqual(WS.deterministic_verification_id(self.ROW), WS.deterministic_verification_id(dict(self.ROW)))

    def test_differs_on_any_field(self):
        base = WS.deterministic_verification_id(self.ROW)
        for k in ("part_id", "device_id", "tested_at", "result", "branch_id", "technician_id"):
            r = dict(self.ROW); r[k] = r[k] + "X"
            self.assertNotEqual(WS.deterministic_verification_id(r), base)

    def test_no_secret_in_id_material(self):
        r = dict(self.ROW); r["technician_password"] = "secret"
        self.assertEqual(WS.deterministic_verification_id(r), WS.deterministic_verification_id(self.ROW))  # password ignored
        rec = WS.normalize(r)
        self.assertFalse(any("password" in k.lower() for k in rec))

    def test_caller_id_only_if_valid_format(self):
        good = WS.deterministic_verification_id(self.ROW)
        self.assertEqual(WS.normalize({**self.ROW, "verification_id": good})["verification_id"], good)
        # invalid caller id -> recomputed
        self.assertEqual(WS.normalize({**self.ROW, "verification_id": "hax; DROP"})["verification_id"], good)

    def test_two_separate_processes_identical(self):
        code = ("import sys,json;sys.path.insert(0,r'%s');sys.path.insert(0,r'%s');from scale import workshop as W;"
                "print(W.deterministic_verification_id(json.loads(sys.argv[1])))" % (MC, GC))
        args = json.dumps(self.ROW)
        a = subprocess.run([sys.executable, "-c", code, args], capture_output=True, text=True, timeout=60).stdout.strip()
        b = subprocess.run([sys.executable, "-c", code, args], capture_output=True, text=True, timeout=60).stdout.strip()
        self.assertTrue(a.startswith("wsv:") and a == b)   # identical across independent processes


# ---------- Blocker 4: evidence instance preservation ----------
class TestEvidencePreservation(unittest.TestCase):
    def _r(self, url):
        return {"raw_title": "A", "raw_text": "x", "raw_fields": {"m": 1}, "source_url": url,
                "collected_at": "2026-07-29T00:00:00Z", "record_type": "DEVICE_SPECIFICATION", "parse_status": "OK"}

    def test_same_url_dedup(self):
        d = tempfile.mkdtemp()
        s = RL.write_records("s", CQ.T2, [self._r("https://o/a"), self._r("https://o/a")], "v", "r", root=d)
        self.assertEqual((s["written"], s["duplicate_evidence_instance_count"], s["unique_evidence_instance_count"]), (1, 1, 1))

    def test_different_url_preserved(self):
        d = tempfile.mkdtemp()
        RL.write_records("s", CQ.T2, [self._r("https://o/a")], "v", "r1", root=d)
        s = RL.write_records("s", CQ.T2, [self._r("https://o/b")], "v", "r2", root=d)   # same content, diff URL
        self.assertEqual(s["written"], 1)
        self.assertEqual(s["duplicate_content_count"], 1)                # content is a duplicate
        self.assertEqual(s["unique_evidence_instance_count"], 2)         # but the instance is preserved

    def test_evidence_instance_id_deterministic(self):
        a = RL.evidence_instance_id("s", "https://o/a", "", "T", "2026", "chash")
        b = RL.evidence_instance_id("s", "https://o/a", "", "T", "2026", "chash")
        c = RL.evidence_instance_id("s", "https://o/b", "", "T", "2026", "chash")
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)

    def test_migration_rebuilds_index(self):
        d = tempfile.mkdtemp()
        RL.write_records("s", CQ.T2, [self._r("https://o/a")], "v", "r1", root=d)
        os.remove(RL._einst_index_path("s", d))                         # simulate a pre-dual-id lake
        seen = RL.load_seen_evidence_instances("s", d)                  # must rebuild from records
        self.assertEqual(len(seen), 1)
        s = RL.write_records("s", CQ.T2, [self._r("https://o/a")], "v", "r2", root=d)  # now deduped via rebuilt index
        self.assertEqual(s["written"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
