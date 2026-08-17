"""GMC Global Collector V5.1 HOTFIX 1 — failure persistence, diagnostics & non-destructive finalization (offline).

20 regressions proving a failed supervised attempt is never lost: it always writes a session row + a structured
failure row BEFORE finalization; finalization only rebuilds snapshot files atomically and never truncates the
append-only attempt history; retry preserves prior attempts; two-stage completion persists a captured configuration
even when media fails."""
import contextlib
import io
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

import apple_supervised as A
from apple_supervised import (process_capture, PartNumberIndex, append_jsonl, read_jsonl, atomic_write_text,
                              write_snapshot_jsonl, pending_by_stage, save_checkpoint, session_row, failure_row,
                              NO_CONFIGURATION_RESPONSE_FOUND, NO_EXACT_PRIMARY_IMAGE, UNEXPECTED_EXCEPTION,
                              CONFIG_CAPTURED, MEDIA_NOT_CAPTURED)
import run_apple_supervised_v51 as R


def _res_failed(model="iPhone 17", run_id="run-1"):
    return process_capture(model, "https://www.apple.com/iphone-17/", "https://www.apple.com/shop/buy-iphone/iphone-17",
                           "us", "black", "256GB", {"network_response_count": 3, "image_urls": []}, PartNumberIndex(), run_id, "ISO")


def _res_config_no_media(model="iPhone 17", run_id="run-2"):
    cap = {"network_response_count": 5, "configuration_candidate_count": 1, "canonical_url": "u",
           "config_ambiguous": False, "dom_selection": {"finish": "black", "storage": "256GB"},
           "selected_finish": "black", "selected_storage": "256GB", "image_urls": [], "_media_candidates": [],
           "accepted_config": {"part_number": "MW5G3", "config_id": "", "model": model, "finish": "Black",
                               "storage": "256GB", "candidate_id": "cfg:x", "source_url": "u", "path": "p",
                               "score": 6, "evidence": "e"}}
    return process_capture(model, "u", "s", "us", "black", "256GB", cap, PartNumberIndex(), run_id, "ISO", downloader=lambda u: (None, None))


class TestFailurePersistence(unittest.TestCase):
    def test_01_failed_attempt_writes_one_failed_row(self):
        with tempfile.TemporaryDirectory() as t:
            res = _res_failed(); res.update({"_started_iso": "ISO", "_browser_opened": True, "_enter_received": True})
            with contextlib.redirect_stdout(io.StringIO()):
                R.persist_attempt(t, res, False)
            self.assertEqual(len(read_jsonl(os.path.join(t, R.FAILED))), 1)

    def test_02_failed_attempt_writes_one_session_row(self):
        with tempfile.TemporaryDirectory() as t:
            res = _res_failed(); res.update({"_started_iso": "ISO", "_browser_opened": True, "_enter_received": True})
            with contextlib.redirect_stdout(io.StringIO()):
                R.persist_attempt(t, res, False)
            sess = read_jsonl(os.path.join(t, R.SESSIONS))
            self.assertEqual(len(sess), 1)
            self.assertEqual(sess[0]["status"], "CAPTURE_FAILED")

    def test_03_exception_message_retained(self):
        res = process_capture("iPhone 17", "u", "s", "us", "", "", None, PartNumberIndex(), "r", "ISO",
                              raised=ValueError("boom-xyz"))
        self.assertEqual(res["failure_code"], UNEXPECTED_EXCEPTION)
        self.assertIn("boom-xyz", res["error_message"])
        self.assertEqual(res["error_type"], "ValueError")

    def test_04_traceback_tail_retained(self):
        res = process_capture("iPhone 17", "u", "s", "us", "", "", None, PartNumberIndex(), "r", "ISO",
                              raised=ValueError("x"), traceback_tail="File a\nFile b\nValueError: x")
        self.assertIn("ValueError: x", res["traceback_tail"])

    def test_05_finalize_does_not_erase_failure_rows(self):
        with tempfile.TemporaryDirectory() as t:
            append_jsonl(os.path.join(t, R.FAILED), {"commercial_model": "iPhone 17", "error_code": "X"})
            R._finalize(t, [], PartNumberIndex(), "us", ["iPhone 17"])
            self.assertEqual(len(read_jsonl(os.path.join(t, R.FAILED))), 1)

    def test_06_finalize_does_not_erase_session_rows(self):
        with tempfile.TemporaryDirectory() as t:
            append_jsonl(os.path.join(t, R.SESSIONS), {"commercial_model": "iPhone 17", "status": "CAPTURE_FAILED"})
            R._finalize(t, [], PartNumberIndex(), "us", ["iPhone 17"])
            self.assertEqual(len(read_jsonl(os.path.join(t, R.SESSIONS))), 1)

    def test_07_retry_preserves_prior_attempt_history(self):
        with tempfile.TemporaryDirectory() as t:
            for rid in ("run-1", "run-2"):
                res = _res_failed(run_id=rid); res.update({"_started_iso": "ISO", "_browser_opened": True, "_enter_received": True})
                with contextlib.redirect_stdout(io.StringIO()):
                    R.persist_attempt(t, res, False)
            self.assertEqual(len(read_jsonl(os.path.join(t, R.FAILED))), 2)

    def test_08_retry_adds_new_run_id(self):
        with tempfile.TemporaryDirectory() as t:
            for rid in ("run-1", "run-2"):
                res = _res_failed(run_id=rid); res.update({"_started_iso": "ISO", "_browser_opened": True, "_enter_received": True})
                with contextlib.redirect_stdout(io.StringIO()):
                    R.persist_attempt(t, res, False)
            rids = {r["run_id"] for r in read_jsonl(os.path.join(t, R.ATTEMPTS))}
            self.assertEqual(rids, {"run-1", "run-2"})

    def test_09_empty_snapshot_cannot_overwrite_nonempty_history(self):
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, "selected_configurations.jsonl")
            write_snapshot_jsonl(p, [{"commercial_model": "iPhone 17"}])
            write_snapshot_jsonl(p, [], protect_nonempty=True)   # empty rebuild must NOT truncate
            self.assertEqual(len(read_jsonl(p)), 1)

    def test_10_baseline_merge_cannot_truncate_v51_evidence(self):
        with tempfile.TemporaryDirectory() as t:
            # non-empty selected_configurations exists but there are ZERO checkpoints -> finalize must not wipe it
            p = os.path.join(t, "selected_configurations.jsonl")
            write_snapshot_jsonl(p, [{"commercial_model": "iPhone 17"}])
            R._finalize(t, [{"canonical_name": "iPhone 17", "variant": "base", "generation": "17", "region": "us",
                             "canonical_url": "https://www.apple.com/iphone-17/", "status": "APPLE_IDENTITY_AMBIGUOUS"}],
                        PartNumberIndex(), "us", ["iPhone 17"])
            self.assertEqual(len(read_jsonl(p)), 1)


class TestTwoStageCompletion(unittest.TestCase):
    def test_11_config_success_persists_even_if_media_fails(self):
        res = _res_config_no_media()
        self.assertEqual(res["config_status"], CONFIG_CAPTURED)
        self.assertIsNotNone(res["selection"])
        self.assertEqual(res["media_status"], MEDIA_NOT_CAPTURED)

    def test_12_config_captured_media_missing_status(self):
        res = _res_config_no_media()
        self.assertEqual(res["status"], "config_captured_media_missing")
        self.assertEqual(res["failure_code"], NO_EXACT_PRIMARY_IMAGE)

    def test_13_pending_distinguishes_config_vs_media(self):
        with tempfile.TemporaryDirectory() as t:
            save_checkpoint(t, "iPhone 17", {"commercial_model": "iPhone 17", "config_status": "CONFIG_CAPTURED",
                                             "media_status": "MEDIA_NOT_CAPTURED", "selection": {"x": 1}})
            stages = pending_by_stage(t, ["iPhone 17", "iPhone 17 Pro"])
            self.assertIn("iPhone 17", stages["media_pending"])
            self.assertIn("iPhone 17 Pro", stages["config_pending"])
            self.assertNotIn("iPhone 17", stages["config_pending"])

    def test_14_atomic_writer_preserves_previous_on_replace_failure(self):
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, "f.jsonl")
            atomic_write_text(p, "original\n")
            orig_replace = os.replace
            os.replace = lambda a, b: (_ for _ in ()).throw(OSError("disk full"))
            try:
                with self.assertRaises(OSError):
                    atomic_write_text(p, "new-content\n")
            finally:
                os.replace = orig_replace
            self.assertEqual(open(p, encoding="utf-8").read(), "original\n")   # untouched


class TestDiagnosticsAndGovernance(unittest.TestCase):
    def test_15_terminal_failure_output_includes_model_stage_code(self):
        with tempfile.TemporaryDirectory() as t:
            res = _res_failed(); res.update({"_started_iso": "ISO", "_browser_opened": True, "_enter_received": True})
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                R.persist_attempt(t, res, False)
            out = buf.getvalue()
            self.assertIn("[supervised][FAILED]", out)
            self.assertIn("model=iPhone 17", out)
            self.assertIn("stage=", out)
            self.assertIn("error_code=NO_CONFIGURATION_RESPONSE_FOUND", out)

    def test_16_debug_exposes_stages_without_secrets(self):
        code = open(os.path.join(ROOT, "run_apple_supervised_v51.py"), encoding="utf-8").read()
        self.assertIn("[debug] stage=", code)
        low = code.lower()
        for secret in ("document.cookie", "authorization", "set-cookie", "headers[\"cookie\"]"):
            self.assertNotIn(secret, low)

    def test_17_no_cookies_or_auth_persisted(self):
        # the persisted row builders must not carry cookies / auth headers
        s = session_row(_res_failed(), "a", "b", "c", True, True, "cp")
        f = failure_row(_res_failed(), "iso")
        blob = (json.dumps(s) + json.dumps(f)).lower()
        for secret in ("cookie", "authorization", "set-cookie", "token", "password"):
            self.assertNotIn(secret, blob)

    def _code_only(self, path):
        s = open(path, encoding="utf-8").read()
        for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
            s = re.sub(pat, " ", s)
        return s.lower()

    def test_18_no_cart_purchase_login_automation(self):
        code = self._code_only(os.path.join(ROOT, "run_apple_supervised_v51.py"))
        for banned in ("add_to_cart", "addtocart", "submit_purchase", "place_order", "auto_login", "checkout("):
            self.assertNotIn(banned, code)

    def test_19_no_db_or_business_writes(self):
        for mod in ("run_apple_supervised_v51.py", "apple_supervised.py"):
            code = self._code_only(os.path.join(ROOT, mod))
            for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
                self.assertNotIn(banned, code)

    def test_20_failed_run_leaves_at_least_one_session_and_failure_row(self):
        with tempfile.TemporaryDirectory() as t:
            for res in (_res_failed(), _res_config_no_media()):
                res.update({"_started_iso": "ISO", "_browser_opened": True, "_enter_received": True})
                with contextlib.redirect_stdout(io.StringIO()):
                    R.persist_attempt(t, res, False)
            self.assertGreaterEqual(len(read_jsonl(os.path.join(t, R.SESSIONS))), 1)
            self.assertGreaterEqual(len(read_jsonl(os.path.join(t, R.FAILED))), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
