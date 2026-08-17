"""GMC V6.6 — Fast Coverage Aggregator (offline fixtures).

Covers: tier precedence, field-level provenance, identity-only acceptance, missing-image/SKU usability, model
identity separation across brands, source-failure isolation, bulk JSON/JSONL/CSV/XLSX ingestion, field + identity
conflicts, media tier marking, one-primary rule, cross-model duplicate review, preservation, idempotency, offline
zero-network, Excel==JSON, import-preview-only, no DB/business writes, no prompts/login/cart/purchase.
"""
import csv
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.dirname(ROOT))          # mobile-catalog
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v66 import evidence_tiers as T
from v66 import field_provenance as FP
from v66 import model_identity as MI
from v66 import bulk_ingestion as BULK
from v66 import source_adapter as SA
from v66 import media_normalizer as MN
from v66 import readiness_engine as R
from v66 import source_registry as SR
from v66.reconciliation_engine import reconcile, _merge_key
from v66.invariant_engine import evaluate
from v66.import_preview import build_import_preview


def _png(w=800, h=800):
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (w, h), (10, 20, 30)).save(b, "JPEG"); return b.getvalue()


def _pres(brand, model, image=False, region="global"):
    rec = {"brand": brand, "commercial_model": model, "generation": MI.extract_generation(model),
           "variant": MI.extract_variant(model), "region": region, "official_source_url": f"https://www.{brand.lower()}.com/x",
           "colors": [], "storage": [], "optional_part_numbers": []}
    if image:
        rec["primary_image"] = {"brand": brand, "commercial_model": model, "asset_url": "https://images.samsung.com/x.jpg",
                                "validation": "MODEL_IMAGE_OFFICIAL_EVIDENCE", "candidate_class": "GALLERY"}
    return rec


def _src(brand, model, tier=T.TIER_2, url="ref://x", **raw):
    return SA.normalize_record("s", "SEED", tier, "2026-01-01T00:00:00Z", url, {"brand": brand, "commercial_model": model, **raw}, "global")


class TestTiersAndProvenance(unittest.TestCase):
    def test_tier_precedence(self):
        self.assertTrue(T.beats(T.TIER_1, "medium", T.TIER_2, "high"))
        self.assertTrue(T.beats(T.TIER_2, "high", T.TIER_2, "medium"))
        self.assertFalse(T.beats(T.TIER_3, "high", T.TIER_2, "low"))

    def test_field_provenance_agreement_and_override(self):
        a = FP.make("Snapdragon 8 Gen 3", T.TIER_2, "u1", "medium")
        b = FP.make("snapdragon 8 gen 3", T.TIER_1, "u2", "high")
        winner, conflict = FP.merge_field("chipset", a, b)
        self.assertIsNone(conflict)                       # agree -> no conflict
        self.assertEqual(winner["source_tier"], T.TIER_1)  # stronger tier kept

    def test_field_conflict_creation(self):
        a = FP.make("6.7 inch", T.TIER_2, "u1", "medium")
        b = FP.make("6.8 inch", T.TIER_3, "u2", "medium")
        winner, conflict = FP.merge_field("display_size", a, b)
        self.assertEqual(winner["value"], "6.7 inch")     # tier 2 beats tier 3
        self.assertIsNotNone(conflict)
        self.assertFalse(conflict["is_identity"])


class TestIdentitySeparation(unittest.TestCase):
    def _v(self, brand, model):
        return MI.identity(brand, model)["variant"]

    def test_pro_vs_pro_plus_vs_max(self):
        self.assertNotEqual(self._v("Apple", "iPhone 15 Pro"), self._v("Apple", "iPhone 15 Pro Max"))
        self.assertNotEqual(MI.identity("Redmi", "Redmi Note 14 Pro+")["canonical_key"], MI.identity("Redmi", "Redmi Note 14 Pro")["canonical_key"])

    def test_samsung_plus_ultra_fe_fold_flip(self):
        keys = {MI.identity("Samsung", m)["canonical_key"][2] + MI.identity("Samsung", m)["variant"]
                for m in ("Galaxy S24", "Galaxy S24+", "Galaxy S24 Ultra", "Galaxy S24 FE")}
        self.assertEqual(len(keys), 4)
        self.assertNotEqual(MI.identity("Samsung", "Galaxy Z Fold6")["variant"], MI.identity("Samsung", "Galaxy Z Flip6")["variant"])

    def test_4g_vs_5g(self):
        self.assertNotEqual(MI.identity("Samsung", "Galaxy A25 5G")["variant"], MI.identity("Samsung", "Galaxy A25 4G")["variant"])

    def test_brand_separation(self):
        for b, m in (("Xiaomi", "Xiaomi 14"), ("Redmi", "Redmi Note 14"), ("POCO", "POCO F8")):
            self.assertEqual(MI.identity(b, m)["brand"], b)

    def test_non_phone_rejected(self):
        self.assertIsNone(MI.identity("Samsung", "Galaxy Watch 6"))
        self.assertIsNone(MI.identity("Apple", "iPad Pro"))


class TestReadiness(unittest.TestCase):
    def test_identity_only_acceptance(self):
        rec = {"brand": "OPPO", "commercial_model": "OPPO Reno 12", "variant": "base", "specifications": {}, "primary_image": None, "identity_tier": T.TIER_2}
        self.assertEqual(R.assess(rec)["readiness"], R.IDENTITY_ONLY)

    def test_missing_image_is_usable_not_review(self):
        # a fully-specced record with NO image is usable-with-gaps (never REVIEW just for a missing image)
        rec = {"brand": "OPPO", "commercial_model": "OPPO Reno 12", "variant": "base",
               "specifications": {"display_size": "6.7 inch", "chipset": "x", "battery": "5000 mAh"}, "primary_image": None, "identity_tier": T.TIER_2}
        self.assertEqual(R.assess(rec)["readiness"], R.CATALOG_USABLE_WITH_GAPS)
        self.assertNotEqual(R.assess(rec)["readiness"], R.REVIEW_REQUIRED)

    def test_missing_sku_is_usable(self):
        rec = {"brand": "OPPO", "commercial_model": "OPPO Reno 12", "variant": "base",
               "specifications": {"display_size": "6.7 inch"}, "optional_part_numbers": [], "primary_image": None, "identity_tier": T.TIER_2}
        self.assertEqual(R.assess(rec)["readiness"], R.CATALOG_USABLE_WITH_GAPS)

    def test_review_only_from_hard_blocker(self):
        rec = {"brand": "OPPO", "commercial_model": "OPPO Reno 12", "variant": "base", "specifications": {}, "primary_image": None,
               "identity_tier": T.TIER_2, "review_reasons": ["identity_collision:variant"]}
        self.assertEqual(R.assess(rec)["readiness"], R.REVIEW_REQUIRED)


class TestBulkIngestion(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.rows = [{"brand": "OPPO", "commercial_model": "OPPO Reno 12", "display_size": "6.7 inch"}]

    def test_json(self):
        p = os.path.join(self.d, "a.json"); json.dump({"records": self.rows}, open(p, "w"))
        self.assertEqual(BULK.load_file(p)[0]["brand"], "OPPO")

    def test_jsonl(self):
        p = os.path.join(self.d, "a.jsonl"); open(p, "w").write(json.dumps(self.rows[0]) + "\n")
        self.assertEqual(len(BULK.load_file(p)), 1)

    def test_csv(self):
        p = os.path.join(self.d, "a.csv")
        with open(p, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["brand", "commercial_model"]); w.writeheader(); w.writerow({"brand": "vivo", "commercial_model": "vivo X100"})
        self.assertEqual(BULK.load_file(p)[0]["brand"], "vivo")

    def test_xlsx(self):
        import openpyxl
        p = os.path.join(self.d, "a.xlsx"); wb = openpyxl.Workbook(); ws = wb.active
        ws.append(["brand", "commercial_model"]); ws.append(["Honor", "Honor 90"]); wb.save(p)
        self.assertEqual(BULK.load_file(p)[0]["commercial_model"], "Honor 90")

    def test_directory(self):
        json.dump(self.rows, open(os.path.join(self.d, "x.json"), "w"))
        self.assertTrue(BULK.load_directory(self.d))


class TestMedia(unittest.TestCase):
    CDN = "https://i01.appmifile.com/webfile/"

    def test_media_tier_marking(self):
        c_off = MN.candidate("POCO", "POCO F8", self.CDN + "poco-f8-front.png", T.TIER_2)
        self.assertEqual(c_off["media_tier"], T.TIER_1)       # manufacturer CDN => tier 1 regardless
        c_ref = MN.candidate("POCO", "POCO F8", "https://cdn.example.com/poco-f8-front.png", T.TIER_2)
        self.assertEqual(c_ref["media_tier"], T.TIER_2)       # non-official inherits source tier

    def test_one_primary_and_dup_review(self):
        data = _png(); sha = hashlib.sha256(data).hexdigest()
        cands = [MN.candidate("POCO", "POCO F8", self.CDN + "poco-f8-front.png", T.TIER_2),
                 MN.candidate("POCO", "POCO F8", self.CDN + "poco-f8-back.png", T.TIER_2)]
        res = MN.select_primary("POCO", "POCO F8", cands, downloader=lambda u: (data, "image/png"), seen_shas={})
        self.assertIsNotNone(res["primary"])
        self.assertEqual(res["primary"]["candidate_class"], "FRONT")   # one primary, front preferred
        res2 = MN.select_primary("POCO", "POCO F8 Pro", [MN.candidate("POCO", "POCO F8 Pro", self.CDN + "poco-f8-pro-front.png", T.TIER_2)],
                                 downloader=lambda u: (data, "image/png"), seen_shas={sha: ("POCO", "POCO F8")})
        self.assertIsNone(res2["primary"])                             # cross-model duplicate -> not bound
        self.assertTrue(any(f.get("code") == "CROSS_MODEL_DUPLICATE" for f in res2["failures"]))


class TestReconcileAndInvariants(unittest.TestCase):
    def _preserved(self):
        return [_pres("Apple", "iPhone 16 Pro", image=True), _pres("Samsung", "Galaxy S24 Ultra", image=True),
                _pres("POCO", "POCO F8", image=False)]

    def test_preservation_and_bulk_merge(self):
        pres = self._preserved()
        srcs = [_src("OPPO", "OPPO Reno 12"), _src("Apple", "iPhone 16 Pro", display_size="6.3 inch")]
        out = reconcile(pres, srcs)
        names = {(r["brand"], r["commercial_model"]) for r in out["records"]}
        self.assertIn(("Apple", "iPhone 16 Pro"), names)
        self.assertIn(("Samsung", "Galaxy S24 Ultra"), names)
        self.assertIn(("POCO", "POCO F8"), names)
        self.assertIn(("OPPO", "OPPO Reno 12"), names)
        # Apple identity stays Tier 1 despite the Tier-2 source contributing a spec
        apple = next(r for r in out["records"] if r["commercial_model"] == "iPhone 16 Pro")
        self.assertEqual(apple["field_provenance"]["commercial_model"]["source_tier"], T.TIER_1)
        self.assertEqual(apple["specifications"].get("display_size"), "6.3 inch")   # spec enrichment merged in

    def test_identity_conflict_forces_review(self):
        pres = [_pres("Samsung", "Galaxy S24", image=False)]
        # a source sharing the merge key but asserting a conflicting IDENTITY field (generation) via provenance
        bad = _src("Samsung", "Galaxy S24")
        bad["field_provenance"]["generation"] = FP.make("99", T.TIER_2, "u", "medium")
        out = reconcile(pres, [bad])
        s24 = next(r for r in out["records"] if r["commercial_model"] == "Galaxy S24")
        self.assertEqual(s24["readiness"], R.REVIEW_REQUIRED)
        self.assertTrue(any(c["is_identity"] for c in out["field_conflicts"]))

    def test_source_failure_isolation(self):
        # a malformed source row must not abort the batch
        good = _src("vivo", "vivo X100")
        self.assertIsNotNone(good)
        bad = SA.normalize_record("s", "SEED", T.TIER_2, "t", "u", {"brand": "", "commercial_model": ""}, "global")
        self.assertIsNone(bad)                     # rejected, not raised
        out = reconcile([], [good])
        self.assertEqual(len(out["records"]), 1)

    def test_idempotency(self):
        pres = self._preserved()
        srcs = [_src("OPPO", "OPPO Reno 12")]
        a = reconcile(pres, srcs)["records"]
        b = reconcile(pres, srcs)["records"]
        self.assertEqual([r["canonical_key"] for r in a], [r["canonical_key"] for r in b])

    def test_invariants_pass(self):
        pres = self._preserved()
        out = reconcile(pres, [_src("OPPO", "OPPO Reno 12"), _src("Google Pixel", "Google Pixel 9")])
        preview = build_import_preview(out["records"])
        before = {"models": {("Apple", "iPhone 16 Pro"), ("Samsung", "Galaxy S24 Ultra"), ("POCO", "POCO F8")},
                  "apple": 1, "samsung": 1, "poco": {"POCO F8"}}
        inv = evaluate(out["records"], out["brand_coverage"], out["field_conflicts"], out["duplicate_conflicts"],
                       preview, out["auto_discovered_brands"], before, offline=True, did_network=False, pending_untouched=True)
        self.assertTrue(inv["all_passed"], [i["invariant"] for i in inv["invariants"] if not i["passed"]])

    def test_auto_discovered_brand_candidate(self):
        out = reconcile([], [_src("Fairphone", "Fairphone 5")])
        # Fairphone is not in SUPPORTED_BRANDS -> auto-discovered brand candidate, not a canonical record
        self.assertTrue(any(a["brand"] == "Fairphone" and a["production_db_approved"] is False for a in out["auto_discovered_brands"]))
        self.assertFalse(any(r["brand"] == "Fairphone" for r in out["records"]))

    def test_import_preview_only(self):
        p = build_import_preview([{"brand": "Apple", "commercial_model": "iPhone 16 Pro", "readiness": R.CATALOG_USABLE}])
        self.assertTrue(p["preview_only"]) ; self.assertEqual(p["would_import"], []) ; self.assertFalse(p["production_db_approved"])


class TestExcelEqualsJson(unittest.TestCase):
    def test_build_and_totals(self):
        from v66 import output_writer as OW
        from v66.excel_builder import build
        d = tempfile.mkdtemp()
        pres = [_pres("Apple", "iPhone 16 Pro", image=True)]
        out = reconcile(pres, [_src("OPPO", "OPPO Reno 12")])
        preview = build_import_preview(out["records"])
        before = {"models": {("Apple", "iPhone 16 Pro")}, "apple": 1, "samsung": 0, "poco": set()}
        inv = evaluate(out["records"], out["brand_coverage"], out["field_conflicts"], out["duplicate_conflicts"], preview,
                       out["auto_discovered_brands"], before, True, False, True)
        report = {"total_brands": len({r["brand"] for r in out["records"]}), "canonical_models": len(out["records"]),
                  "review_required": sum(1 for r in out["records"] if r["readiness"] == R.REVIEW_REQUIRED),
                  "identity_only": sum(1 for r in out["records"] if r["readiness"] == R.IDENTITY_ONLY)}
        OW.write_jsonl(d, "canonical_devices.jsonl", out["records"])
        OW.write_jsonl(d, "brand_coverage.jsonl", out["brand_coverage"])
        OW.write_jsonl(d, "review_required.jsonl", out["review_rows"])
        OW.write_jsonl(d, "identity_only.jsonl", out["identity_only_rows"])
        OW.write_jsonl(d, "source_registry.jsonl", SR.registered_sources())
        OW.write_json(d, "collection_report.json", report)
        OW.write_json(d, "aggregate_invariant_report.json", inv)
        OW.write_json(d, "import_preview.json", preview)
        path = build(d)                       # asserts Excel==JSON internally; raises on mismatch
        self.assertTrue(os.path.exists(path))


class TestGovernance(unittest.TestCase):
    def test_no_db_or_business_or_prompt_writes(self):
        for name in os.listdir(os.path.join(ROOT, "v66")):
            if not name.endswith(".py"):
                continue
            s = open(os.path.join(ROOT, "v66", name), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            low = s.lower()
            for banned in ("input(", "add_to_cart", "insert into", "update device_models", "sqlite3.connect",
                           "getpass", "webdriver", "solve_captcha", "cart", "checkout", "login("):
                self.assertNotIn(banned, low, f"{name}:{banned}")

    def test_seed_is_tier2_not_manufacturer(self):
        for s in SR.registered_sources():
            if s["source_id"] == "structured_identity_seed":
                self.assertEqual(s["source_tier"], T.TIER_2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
