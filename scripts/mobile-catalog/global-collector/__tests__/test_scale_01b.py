"""SCALE-01B tests: three-identifier raw-evidence semantics (content_hash / evidence_identity_id /
collection_snapshot_id), index corruption -> nonzero, and idempotent migration."""
import csv
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
GC = os.path.dirname(HERE)
MC = os.path.dirname(GC)
sys.path.insert(0, MC)
sys.path.insert(0, GC)

from scale import raw_lake as RL, generic_importers as GI, run_migrate as RM


def _r(url="", collected="2026-07-29T00:00:00Z", text="x", fields=None, file="", row="", http=None):
    return {"raw_title": "A", "raw_text": text, "raw_fields": fields or {"m": 1}, "source_url": url, "source_file": file,
            "row_identity": row, "collected_at": collected, "record_type": "DEVICE_SPECIFICATION", "parse_status": "OK", "http_meta": http or {}}


class TestSnapshotSemantics(unittest.TestCase):
    def test_1_same_url_content_timestamp_duplicate_snapshot(self):
        d = tempfile.mkdtemp()
        s = RL.write_records("s", "T2", [_r("https://o/a"), _r("https://o/a")], "v", "r", root=d)
        self.assertEqual(s["written"], 1)
        self.assertEqual(s["duplicate_snapshot_count"], 1)
        self.assertEqual(s["unique_snapshot_count"], 1)

    def test_2_same_url_content_diff_timestamp_unchanged_recollection(self):
        d = tempfile.mkdtemp()
        RL.write_records("s", "T2", [_r("https://o/a", collected="2026-07-29T00:00:00Z")], "v", "r1", root=d)
        s = RL.write_records("s", "T2", [_r("https://o/a", collected="2026-09-01T00:00:00Z")], "v", "r2", root=d)
        self.assertEqual(s["written"], 0)                          # NOT a new persisted instance
        self.assertEqual(s["unchanged_recollection_count"], 1)
        self.assertEqual(s["unique_snapshot_count"], 1)

    def test_3_same_url_changed_content(self):
        d = tempfile.mkdtemp()
        RL.write_records("s", "T2", [_r("https://o/a", text="v1")], "v", "r1", root=d)
        s = RL.write_records("s", "T2", [_r("https://o/a", text="v2")], "v", "r2", root=d)
        self.assertEqual(s["written"], 1)
        self.assertEqual(s["changed_content_recollection_count"], 1)
        self.assertEqual(s["unique_content_count"], 2)
        self.assertEqual(s["unique_evidence_identity_count"], 1)     # same identity, new content version

    def test_4_diff_urls_same_content(self):
        d = tempfile.mkdtemp()
        RL.write_records("s", "T2", [_r("https://o/a")], "v", "r1", root=d)
        s = RL.write_records("s", "T2", [_r("https://o/b")], "v", "r2", root=d)   # same content, different URL
        self.assertEqual(s["written"], 1)
        self.assertEqual(s["unique_evidence_identity_count"], 2)
        self.assertEqual(s["distinct_sources_sharing_content_count"], 1)

    def test_url_canonicalization(self):
        a = RL.evidence_identity_id("s", "https://O.com/x/", "", "T")
        b = RL.evidence_identity_id("s", "https://o.com/x#frag", "", "T")
        self.assertEqual(a, b)                                       # host case, trailing slash, fragment ignored


class TestFileRowIdentity(unittest.TestCase):
    def test_5_same_file_same_row_identity(self):
        a = RL.evidence_identity_id("s", "", "/data/parts.csv", "PART", row_identity="SKU-1")
        b = RL.evidence_identity_id("s", "", "/data/parts.csv", "PART", row_identity="SKU-1")
        self.assertEqual(a, b)

    def test_6_different_rows_distinct_identity_even_if_content_identical(self):
        a = RL.evidence_identity_id("s", "", "/data/parts.csv", "PART", row_identity="row1")
        b = RL.evidence_identity_id("s", "", "/data/parts.csv", "PART", row_identity="row2")
        self.assertNotEqual(a, b)
        # and content-identical rows stay distinct instances end-to-end
        d = tempfile.mkdtemp()
        recs = [_r(file="/data/parts.csv", row="row1"), _r(file="/data/parts.csv", row="row2")]
        s = RL.write_records("s", "T2", recs, "v", "r", root=d)
        self.assertEqual(s["written"], 2)
        self.assertEqual(s["unique_evidence_identity_count"], 2)

    def test_importer_assigns_row_identity(self):
        d = tempfile.mkdtemp(); p = os.path.join(d, "a.csv")
        with open(p, "w", newline="") as f:
            w = csv.writer(f); w.writerow(["brand", "commercial_model"]); w.writerow(["Samsung", "Galaxy A12"]); w.writerow(["Samsung", "Galaxy A13"])
        recs = GI.import_file(p, "DEVICE_SPECIFICATION", "2026-07-29T00:00:00Z")["records"]
        self.assertTrue(all(r["source_file"] and r.get("row_identity") and not r["source_url"] for r in recs))
        self.assertNotEqual(recs[0]["row_identity"], recs[1]["row_identity"])


class TestMigrationAndCorruption(unittest.TestCase):
    def _seed(self):
        d = tempfile.mkdtemp()
        RL.write_records("s", "T2", [_r("https://o/a"), _r("https://o/b", text="y")], "v", "r", root=d)
        return d

    def test_7_migration_idempotent(self):
        d = self._seed()
        r1 = RM.RL.migrate("s", d)
        r2 = RM.RL.migrate("s", d)
        self.assertEqual(r1, r2)                                     # idempotent
        self.assertEqual(r1["unique_snapshot_count"], 2)
        self.assertFalse(RL.verify_indexes("s", d))                  # healthy after migration

    def test_migration_marks_timestamp_only_duplicates(self):
        d = tempfile.mkdtemp()
        # snapshot-history ON writes a per-timestamp instance; migration (default identity) sees them as timestamp dupes
        RL.write_records("s", "T2", [_r("https://o/a", collected="2026-07-29T00:00:00Z")], "v", "r1", root=d, snapshot_history=True)
        RL.write_records("s", "T2", [_r("https://o/a", collected="2026-08-01T00:00:00Z")], "v", "r2", root=d, snapshot_history=True)
        rep = RL.migrate("s", d)
        self.assertGreaterEqual(rep["timestamp_only_duplicate_groups"], 1)
        self.assertTrue(rep["redundant_historical_instances"])       # marked, not deleted
        self.assertEqual(len(list(RL.stream_records(d, "s"))), 2)     # records preserved (no deletion)

    def test_8_corrupt_indexes_fail_nonzero(self):
        d = self._seed()
        RM.RL.migrate("s", d)
        # corrupt: point latest-content index at a content hash that is not in the content index
        with open(RL._p("s", RL._LATEST, d), "w", encoding="utf-8") as f:
            json.dump({"eid:bogus": "deadbeef_not_in_content_index"}, f)
        self.assertTrue(RL.verify_indexes("s", d))                   # detected
        self.assertEqual(RM.main([d, "--verify-only"]), 8)           # verify-only runner exits nonzero (no self-heal)
        self.assertEqual(RM.main([d]), 0)                            # a full migrate deterministically self-heals

    def test_healthy_indexes_exit_zero(self):
        d = self._seed()
        self.assertEqual(RM.main([d]), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
