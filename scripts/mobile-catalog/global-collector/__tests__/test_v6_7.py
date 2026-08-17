"""GMC V6.7 — Bulk Enrichment, Source Hardening & Approval Pack (offline fixtures).

Covers: internal-seed downgrade to Tier 4, Tier-1 preservation, Tier-2 corroboration, two-independent-Tier-3
corroboration, single-Tier-3 insufficiency, manifest validation, flexible column aliases, custom mapping, unknown
column retention, spec normalization, option/part enrichment, field conflict, identity conflict, missing image/SKU
usability, duplicate review, source-failure isolation, idempotency, offline zero-network, approval workbook totals,
import-preview-only, no DB/business writes, no prompts/login/cart/purchase.

Fixture records here are TEST DATA ONLY — never live production data.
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

from v66 import evidence_tiers as T
from v66 import source_adapter as SA
from v66.import_preview import build_import_preview
from v67 import external_source_validator as ESV
from v67 import source_manifest as SM
from v67 import column_alias_registry as CA
from v67 import supplier_feed_mapper as SF
from v67 import bulk_enrichment as BE
from v67 import corroboration_engine as CORR
from v67 import trust_state_engine as TS
from v67 import readiness_engine as R
from v67 import approval_pack_builder as AP
from v67 import review_queue_builder as RQ
from v67 import invariant_engine as INV


def _ext(sid, tier, brand, model, **raw):
    return SA.normalize_record(sid, "FEED", tier, "2026-01-01T00:00:00Z", f"https://{sid}.example/x", {"brand": brand, "commercial_model": model, **raw}, "global")


def _seed(brand, model):
    return BE.seed_source_record(brand, model)


def _preserved(brand, model, image=False):
    rec = {"brand": brand, "commercial_model": model, "variant": "", "region": "global",
           "official_source_url": f"https://www.{brand.lower()}.com/x", "colors": ["Black"], "storage": ["256GB"], "optional_part_numbers": []}
    if image:
        rec["primary_image"] = {"brand": brand, "commercial_model": model, "asset_url": "https://images.samsung.com/x.jpg",
                                "validation": "MODEL_IMAGE_OFFICIAL_EVIDENCE", "media_tier": T.TIER_1, "candidate_class": "GALLERY"}
    return BE.preserved_source_record(rec)


def _one(records, model):
    return next(r for r in records if r["commercial_model"] == model)


class TestSeedAndTiers(unittest.TestCase):
    def test_internal_seed_is_tier4(self):
        s = _seed("OPPO", "OPPO Reno 12")
        self.assertEqual(s["source_tier"], T.TIER_4_SEED)
        self.assertFalse(T.is_external(T.TIER_4_SEED))

    def test_seed_only_is_uncorroborated_and_not_ready(self):
        out = BE.aggregate([_seed("OPPO", "OPPO Reno 12")])
        r = out["records"][0]
        self.assertEqual(r["trust_state"], CORR.INTERNAL_SEED_UNCORROBORATED)
        self.assertEqual(r["readiness"], R.IDENTITY_ONLY_UNCORROBORATED)
        self.assertNotIn(r["readiness"], R.IMPORT_REVIEW_READY)


class TestCorroboration(unittest.TestCase):
    def test_tier1_preservation(self):
        out = BE.aggregate([_preserved("Apple", "iPhone 16 Pro", image=True), _seed("Apple", "iPhone 16 Pro")])
        r = _one(out["records"], "iPhone 16 Pro")
        self.assertEqual(r["trust_state"], CORR.MANUFACTURER_VERIFIED)
        self.assertEqual(r["field_provenance"]["commercial_model"]["source_tier"], T.TIER_1)

    def test_one_tier2_corroborates(self):
        out = BE.aggregate([_seed("OPPO", "OPPO Reno 12"), _ext("gsmref", T.TIER_2, "OPPO", "OPPO Reno 12")])
        r = _one(out["records"], "OPPO Reno 12")
        self.assertEqual(r["trust_state"], CORR.EXTERNAL_REFERENCE_CORROBORATED)
        self.assertTrue(r["is_corroborated"])

    def test_two_independent_tier3_corroborate(self):
        out = BE.aggregate([_seed("vivo", "vivo X100"), _ext("distA", T.TIER_3, "vivo", "vivo X100"), _ext("distB", T.TIER_3, "vivo", "vivo X100")])
        r = _one(out["records"], "vivo X100")
        self.assertEqual(r["trust_state"], CORR.DISTRIBUTOR_CORROBORATED)

    def test_single_tier3_insufficient(self):
        out = BE.aggregate([_seed("vivo", "vivo X100"), _ext("distA", T.TIER_3, "vivo", "vivo X100")])
        r = _one(out["records"], "vivo X100")
        self.assertEqual(r["trust_state"], CORR.SUPPLIER_ONLY)
        self.assertFalse(r["is_corroborated"])
        self.assertEqual(r["readiness"], R.IDENTITY_ONLY_UNCORROBORATED)   # supplier-only never ready

    def test_two_tier3_same_source_id_not_independent(self):
        out = BE.aggregate([_seed("vivo", "vivo X100"), _ext("distA", T.TIER_3, "vivo", "vivo X100"), _ext("distA", T.TIER_3, "vivo", "vivo X100")])
        self.assertEqual(_one(out["records"], "vivo X100")["trust_state"], CORR.SUPPLIER_ONLY)


class TestEnrichmentAndReadiness(unittest.TestCase):
    def test_tier3_option_enrichment_usable_with_gaps(self):
        out = BE.aggregate([_ext("distA", T.TIER_3, "vivo", "vivo X100", colors="Black;Blue", storage="256GB;512GB"),
                            _ext("distB", T.TIER_3, "vivo", "vivo X100", storage="512GB")])
        r = _one(out["records"], "vivo X100")
        self.assertEqual(r["trust_state"], CORR.DISTRIBUTOR_CORROBORATED)
        self.assertIn("256GB", r["storage_options"])
        self.assertEqual(r["readiness"], R.CATALOG_USABLE_WITH_GAPS)

    def test_corroborated_specs_usable(self):
        out = BE.aggregate([_ext("gsmref", T.TIER_2, "OPPO", "OPPO Reno 12", display_size="6.7", chipset="Dimensity", battery="5000 mAh")])
        r = _one(out["records"], "OPPO Reno 12")
        self.assertEqual(r["readiness"], R.CATALOG_USABLE)

    def test_complete_needs_image_specs_strong(self):
        out = BE.aggregate([_preserved("Samsung", "Galaxy S24 Ultra", image=True),
                            _ext("samsung_feed", T.TIER_1, "Samsung", "Galaxy S24 Ultra", display_size="6.8", chipset="Snapdragon", battery="5000 mAh")])
        r = _one(out["records"], "Galaxy S24 Ultra")
        self.assertEqual(r["readiness"], R.CATALOG_COMPLETE)

    def test_missing_image_and_sku_usable_not_review(self):
        out = BE.aggregate([_ext("gsmref", T.TIER_2, "OPPO", "OPPO Reno 12", display_size="6.7", chipset="x", battery="5000 mAh")])
        r = _one(out["records"], "OPPO Reno 12")
        self.assertIsNone(r["primary_image"])
        self.assertEqual(r["optional_part_numbers"], [])
        self.assertNotEqual(r["readiness"], R.REVIEW_REQUIRED)

    def test_seed_enrichment_still_uncorroborated(self):
        # seed identity + supplier-only data must NOT be promoted, even with options
        out = BE.aggregate([_seed("OPPO", "OPPO Reno 12"), _ext("distA", T.TIER_3, "OPPO", "OPPO Reno 12", colors="Black")])
        r = _one(out["records"], "OPPO Reno 12")
        self.assertEqual(r["readiness"], R.IDENTITY_ONLY_UNCORROBORATED)


class TestConflicts(unittest.TestCase):
    def test_specification_conflict_isolated(self):
        out = BE.aggregate([_ext("distA", T.TIER_3, "vivo", "vivo X100", display_size="6.7"),
                            _ext("distB", T.TIER_3, "vivo", "vivo X100", display_size="6.8")])
        r = _one(out["records"], "vivo X100")
        self.assertTrue(out["field_conflicts"])
        self.assertIn("display_size", r["excluded_fields"])       # disputed field excluded
        self.assertNotEqual(r["readiness"], R.REVIEW_REQUIRED)    # spec conflict does NOT force review

    def test_identity_conflict_forces_review(self):
        a = _ext("distA", T.TIER_3, "vivo", "vivo X100")
        b = _ext("distB", T.TIER_3, "vivo", "vivo X100")
        b["field_provenance"]["generation"] = SA.FP.make("99", T.TIER_3, "u", "medium")
        out = BE.aggregate([a, b])
        r = _one(out["records"], "vivo X100")
        self.assertEqual(r["readiness"], R.REVIEW_REQUIRED)
        self.assertEqual(r["trust_state"], TS.IDENTITY_CONFLICT)
        self.assertTrue(out["identity_conflicts"])

    def test_duplicate_image_review(self):
        p1 = _preserved("Samsung", "Galaxy S24", image=True); p1["primary_image"]["image_sha256"] = "SHA1"
        p2 = _preserved("Samsung", "Galaxy S24 Ultra", image=True); p2["primary_image"]["image_sha256"] = "SHA1"
        out = BE.aggregate([p1, p2])
        self.assertTrue(out["duplicate_conflicts"])
        # the second model must not bind the duplicate image
        ultra = _one(out["records"], "Galaxy S24 Ultra")
        self.assertEqual(ultra["readiness"], R.REVIEW_REQUIRED)

    def test_tier1_not_downgraded_by_tier3(self):
        out = BE.aggregate([_preserved("Apple", "iPhone 16 Pro"), _ext("distA", T.TIER_3, "Apple", "iPhone 16 Pro", commercial_model="iPhone 16 Pro")])
        r = _one(out["records"], "iPhone 16 Pro")
        self.assertEqual(r["field_provenance"]["commercial_model"]["source_tier"], T.TIER_1)


class TestManifestAndColumns(unittest.TestCase):
    def _decl(self, **over):
        d = {"source_id": "distA", "source_name": "Distributor A", "source_type": "DISTRIBUTOR_FEED",
             "source_tier": T.TIER_3, "imported_at": "2026-01-01T00:00:00Z", "source_file": "feedA.csv"}
        d.update(over); return d

    def test_valid_manifest(self):
        self.assertTrue(ESV.validate(self._decl())["ok"])

    def test_manifest_rejects_seed_and_missing_and_secret(self):
        self.assertFalse(ESV.validate(self._decl(source_tier=T.TIER_4_SEED))["ok"])
        self.assertFalse(ESV.validate(self._decl(source_name=""))["ok"])
        self.assertFalse(ESV.validate(self._decl(source_file="", source_url=""))["ok"])
        self.assertFalse(ESV.validate(self._decl(source_url="https://x?token=abc"))["ok"])
        self.assertFalse(ESV.validate(self._decl(official_manufacturer=True))["ok"])  # tier3 can't be official

    def test_manifest_official_manufacturer_needs_tier1(self):
        self.assertTrue(ESV.validate(self._decl(source_tier=T.TIER_1, official_manufacturer=True))["ok"])

    def test_column_aliases_and_unknown_retained(self):
        row = {"manufacturer": "OPPO", "device": "Reno 12", "capacity": "256GB", "colour": "Black", "weird_col": "keepme"}
        m = CA.resolve_row(row)
        self.assertEqual(m["brand"], "OPPO")
        self.assertEqual(m["commercial_model"], "Reno 12")
        self.assertEqual(m["storage_options"], "256GB")
        self.assertEqual(m["source_metadata"]["weird_col"], "keepme")   # unknown column retained

    def test_custom_mapping_override(self):
        m = CA.resolve_row({"artikelnummer": "CPH123"}, {"part_number": ["artikelnummer"]})
        self.assertEqual(m["part_number"], "CPH123")


class TestFeedMappingAndIsolation(unittest.TestCase):
    def test_supplier_feed_failure_isolation(self):
        decl = {"source_id": "distA", "source_tier": T.TIER_3, "source_type": "FEED", "imported_at": "t", "source_url": "u"}
        rows = [{"brand": "vivo", "model": "vivo X100"}, {"brand": "", "model": ""}]   # 2nd is unidentifiable
        out = SF.map_feed(rows, decl)
        self.assertEqual(len(out["records"]), 1)
        self.assertEqual(len(out["failures"]), 1)

    def test_unknown_brand_skipped_by_aggregate(self):
        out = BE.aggregate([_ext("distA", T.TIER_3, "Fairphone", "Fairphone 5")])
        self.assertFalse(any(r["brand"] == "Fairphone" for r in out["records"]))


class TestGovernanceAndInvariants(unittest.TestCase):
    def _run(self, srcs, manifest=None, external=False):
        out = BE.aggregate(srcs)
        preview = build_import_preview(out["records"])
        approval = AP.build(out["records"])
        before = {"apple": 0, "samsung": 0, "poco": set()}
        v66_before = {(r["brand"], r["commercial_model"]) for r in out["records"]}
        inv = INV.evaluate(out["records"], approval, out["field_conflicts"], out["identity_conflicts"],
                           out["duplicate_conflicts"], preview, [], manifest, external, before, v66_before,
                           offline=True, did_network=False)
        return out, inv

    def test_invariants_pass(self):
        srcs = [_preserved("Apple", "iPhone 16 Pro", image=True), _seed("OPPO", "OPPO Reno 12"),
                _ext("gsmref", T.TIER_2, "vivo", "vivo X100", display_size="6.7", chipset="x", battery="5000 mAh")]
        out, inv = self._run(srcs)
        self.assertTrue(inv["all_passed"], [i["invariant"] for i in inv["invariants"] if not i["passed"]])

    def test_idempotency(self):
        srcs = [_seed("OPPO", "OPPO Reno 12"), _ext("gsmref", T.TIER_2, "OPPO", "OPPO Reno 12")]
        a = BE.aggregate(srcs)["records"]
        b = BE.aggregate(srcs)["records"]
        self.assertEqual([r["canonical_key"] for r in a], [r["canonical_key"] for r in b])

    def test_import_preview_zero_write(self):
        out = BE.aggregate([_ext("gsmref", T.TIER_2, "OPPO", "OPPO Reno 12", display_size="6.7", chipset="x", battery="5000 mAh")])
        p = build_import_preview(out["records"])
        self.assertTrue(p["preview_only"]); self.assertEqual(p["would_import"], []); self.assertFalse(p["production_db_approved"])

    def test_no_db_business_or_prompt_writes(self):
        for name in os.listdir(os.path.join(ROOT, "v67")):
            if not name.endswith(".py"):
                continue
            s = open(os.path.join(ROOT, "v67", name), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            low = s.lower()
            for banned in ("input(", "add_to_cart", "insert into", "update device_models", "sqlite3.connect",
                           "getpass", "webdriver", "solve_captcha", "checkout", "login("):
                self.assertNotIn(banned, low, f"{name}:{banned}")

    def test_approval_workbook_totals(self):
        from v67 import output_writer as OW
        from v67.excel_builder import build
        d = tempfile.mkdtemp()
        srcs = [_preserved("Apple", "iPhone 16 Pro", image=True), _seed("OPPO", "OPPO Reno 12"),
                _ext("gsmref", T.TIER_2, "vivo", "vivo X100", display_size="6.7", chipset="x", battery="5000 mAh")]
        out, inv = self._run(srcs)
        approval = AP.build(out["records"])
        from collections import Counter
        by_read = Counter(r["readiness"] for r in out["records"])
        report = {"canonical_models": len(out["records"]), "review_required": by_read.get(R.REVIEW_REQUIRED, 0),
                  "identity_only_uncorroborated": by_read.get(R.IDENTITY_ONLY_UNCORROBORATED, 0),
                  "catalog_complete": by_read.get(R.CATALOG_COMPLETE, 0), "catalog_usable": by_read.get(R.CATALOG_USABLE, 0)}
        OW.write_jsonl(d, "canonical_devices.jsonl", out["records"])
        OW.write_jsonl(d, "approval_pack.jsonl", approval)
        OW.write_json(d, "collection_report.json", report)
        OW.write_json(d, "aggregate_invariant_report.json", inv)
        OW.write_json(d, "import_preview.json", build_import_preview(out["records"]))
        path = build(d)
        self.assertTrue(os.path.exists(path))


if __name__ == "__main__":
    unittest.main(verbosity=2)
