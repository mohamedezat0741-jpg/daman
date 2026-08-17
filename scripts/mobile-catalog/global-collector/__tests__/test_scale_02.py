"""SCALE-02 tests: inbox registration + state model, source-pack validation (no marketplace-as-Tier1/2), encoding-
robust bulk parsers, safe model expansion, and the real-data gate evaluation (BLOCKED when insufficient; never
fabricates / never synthetic in outputs)."""
import io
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

from inbox import inbox as IB, bulk_parsers as BP, model_expansion as ME, run_acquisition as RA


def _write(path, data: bytes):
    with open(path, "wb") as f:
        f.write(data)
    return path


class TestInbox(unittest.TestCase):
    def test_register_file_hash_and_state(self):
        d = tempfile.mkdtemp(); p = _write(os.path.join(d, "a.csv"), b"brand,commercial_model\nSamsung,Galaxy A12\n")
        pack = {"source_pack_id": "sp1", "organization": "Samsung", "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "record_types": ["DEVICE_SPECIFICATION"]}
        e = IB.register_file(p, "official-device-evidence", pack, "2026-07-30T00:00:00Z", root=d)
        self.assertEqual(len(e["sha256"]), 64)
        self.assertEqual(e["detected_format"], "CSV")
        self.assertEqual(e["processing_state"], "SOURCE_IDENTIFIED")

    def test_unknown_source_goes_to_review(self):
        d = tempfile.mkdtemp(); p = _write(os.path.join(d, "a.csv"), b"x\n1\n")
        e = IB.register_file(p, "saved-html", {"source_tier": "UNKNOWN"}, "t", root=d)
        self.assertEqual(e["processing_state"], "REVIEW_REQUIRED")

    def test_source_pack_validation(self):
        self.assertEqual(IB.validate_source_pack({"source_pack_id": "s", "organization": "Samsung", "source_tier": "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "record_types": ["X"]}), [])
        self.assertIn("unknown_or_invalid_tier", IB.validate_source_pack({"source_pack_id": "s", "organization": "o", "source_tier": "UNKNOWN", "record_types": ["X"]}))
        self.assertIn("marketplace_cannot_be_tier1_or_tier2", IB.validate_source_pack({"source_pack_id": "s", "organization": "AliExpress marketplace", "source_tier": "TIER_2_TRUSTED_REPAIR_REFERENCE", "record_types": ["X"]}))
        self.assertIn("official_manufacturer_flag_requires_tier1", IB.validate_source_pack({"source_pack_id": "s", "organization": "o", "source_tier": "TIER_3_SUPPLIER_FITMENT_CLAIM", "record_types": ["X"], "official_manufacturer": True}))


class TestBulkParsers(unittest.TestCase):
    def test_encoding_utf8_bom_and_cp1256(self):
        self.assertEqual(BP.detect_text("مرحبا".encode("utf-8-sig")), "مرحبا")
        self.assertEqual(BP.detect_text("موبايل".encode("cp1256")), "موبايل")

    def test_csv_delimiter_sniff_and_blank_rows(self):
        d = tempfile.mkdtemp(); p = _write(os.path.join(d, "a.csv"), "brand;model\nSamsung;A12\n\nfooter\n".encode("utf-8"))
        out = BP.parse_file(p)
        self.assertEqual(len(out["rows"]), 2)          # 'Samsung;A12' + 'footer' (single-col); blank skipped
        self.assertEqual(out["rows"][0]["brand"], "Samsung")

    def test_jsonl_row_quarantine(self):
        d = tempfile.mkdtemp(); p = _write(os.path.join(d, "a.jsonl"), b'{"a":1}\nNOTJSON\n{"a":2}\n')
        out = BP.parse_file(p)
        self.assertEqual(len(out["rows"]), 2)
        self.assertEqual(len(out["errors"]), 1)        # bad line quarantined, others processed

    def test_pdf_routes_to_review_not_fabricated(self):
        d = tempfile.mkdtemp(); p = _write(os.path.join(d, "a.pdf"), b"%PDF-1.4")
        out = BP.parse_file(p)
        self.assertTrue(out["skipped"]); self.assertIn("REVIEW", out["reason"])
        self.assertEqual(out["rows"], [])

    def test_html_specs_extraction(self):
        d = tempfile.mkdtemp()
        html = "<title>Test</title><div>الأبعاد 160.1x76.8x8.4 ملم الوزن 200 جرام المقاس 6.5 بوصة</div>"
        p = _write(os.path.join(d, "a.html"), html.encode("utf-8"))
        out = BP.parse_file(p)
        self.assertEqual(len(out["rows"]), 1)
        self.assertEqual(out["rows"][0]["body_height_mm"], 160.1)


class TestModelExpansion(unittest.TestCase):
    def test_expansions_no_wrong_splits(self):
        self.assertEqual(ME.expand_claim("Galaxy A12/A12 Nacho/A13 5G")["expanded_models"], ["Galaxy A12", "Galaxy A12 Nacho", "Galaxy A13 5G"])
        self.assertEqual(ME.expand_claim("iPhone 12 / 12 Pro")["expanded_models"], ["iPhone 12", "iPhone 12 Pro"])
        self.assertEqual(ME.expand_claim("Redmi Note 11 4G/5G")["expanded_models"], ["Redmi Note 11 4G", "Redmi Note 11 5G"])
        self.assertEqual(ME.expand_claim("realme 12 Pro+ / 12 Pro")["expanded_models"], ["realme 12 Pro+", "realme 12 Pro"])   # Pro+ not split

    def test_codes_and_storage_and_year_not_models(self):
        r = ME.expand_claim("Galaxy A14 4G (A145F/A145M); Galaxy A14 5G (A146B)")
        self.assertEqual(r["expanded_models"], ["Galaxy A14 4G", "Galaxy A14 5G"])
        self.assertEqual(r["model_codes"], ["A145F", "A145M", "A146B"])
        self.assertEqual(ME.expand_claim("Galaxy S23 Ultra 256GB/512GB")["expanded_models"], ["Galaxy S23 Ultra 256GB/512GB"])
        self.assertEqual(ME.expand_claim("A145F; A145M")["expanded_models"], [])


class TestGates(unittest.TestCase):
    def test_insufficient_real_data_blocks(self):
        measured = {"source_packs": 6, "files_processed": 47, "evidence_identities": 67, "normalized_records": 113,
                    "device_identity_candidates": 103, "resolved_model_claims": 16, "parts": 3,
                    "supplier_fitment_claims": 10, "compatibility_edges": 16}
        ev = RA.evaluate_gates(measured)
        self.assertFalse(ev["all_real_data_gates_pass"])
        self.assertEqual(ev["status"], "GMC_SCALE_02_BLOCKED_INSUFFICIENT_REAL_SOURCE_FILES")
        self.assertEqual(ev["missing_quantities"]["compatibility_edges"], 5000 - 16)
        self.assertEqual(ev["missing_quantities"]["supplier_fitment_claims"], 10000 - 10)
        self.assertNotIn("files_processed", ev["missing_quantities"])   # this gate is met

    def test_all_gates_met_completes(self):
        met = {k: v for k, v in RA.GATES.items()}
        ev = RA.evaluate_gates(met)
        self.assertTrue(ev["all_real_data_gates_pass"])
        self.assertEqual(ev["status"], "GMC_SCALE_02_REAL_MASS_DATA_COMPLETE")


if __name__ == "__main__":
    unittest.main(verbosity=2)
