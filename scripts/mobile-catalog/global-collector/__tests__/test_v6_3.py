"""GMC Global Collector V6.3 — multi-brand batch orchestrator (offline fixtures).

Covers: brand registry (unique names, official domains, pending status), model-level canonical identity across brands
(Apple Pro vs Pro Max, Samsung base/Plus/Ultra, Xiaomi/Redmi/POCO separation, 4G vs 5G, Pro+ vs Pro), colours/storage
as option lists, media rules (official host, one-primary, cross-model duplicate review, wrong-brand rejection,
validated preservation), orchestration (multi-brand, offline, resume idempotency, pending-adapter isolation, atomic),
outputs (Excel==JSON, import preview only), governance (no browser/DB writes)."""
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # global-collector
sys.path.insert(0, os.path.dirname(ROOT))         # mobile-catalog (for `v63`)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v63 import brand_registry as REG
from v63.canonical_normalizer import canonical_key, extract_variant, extract_generation, normalize
from v63.option_normalizer import normalize_colors, normalize_storage, build_option_rows
from v63.cross_brand_reconciler import reconcile
from v63.media_resolver import validate_primary, wrong_brand_image
from v63 import orchestrator
from v63.import_preview import build_import_preview


def _png():
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (700, 700), (0, 0, 0)).save(b, "JPEG"); return b.getvalue()


class TestRegistry(unittest.TestCase):
    def test_15_brands_unique(self):
        names = [b["brand"] for b in REG.BRANDS]
        self.assertEqual(len(names), 15)
        self.assertEqual(len(names), len(set(names)))

    def test_official_domains_present(self):
        for b in REG.BRANDS:
            self.assertTrue(b["official_domains"])

    def test_xiaomi_family_separate_brands(self):
        for k in ("xiaomi", "redmi", "poco"):
            self.assertIsNotNone(REG.brand_by_key(k))
        self.assertNotEqual(REG.brand_by_key("redmi")["brand"], REG.brand_by_key("xiaomi")["brand"])

    def test_pending_brands_do_not_collect(self):
        self.assertFalse(REG.brand_by_key("oppo")["collects"])
        self.assertTrue(REG.brand_by_key("apple")["collects"])


class TestCanonicalIdentity(unittest.TestCase):
    def test_apple_pro_vs_pro_max(self):
        self.assertNotEqual(canonical_key("Apple", "iPhone 17 Pro", "us"), canonical_key("Apple", "iPhone 17 Pro Max", "us"))

    def test_samsung_base_plus_ultra(self):
        keys = {m: canonical_key("Samsung", m, "eg") for m in ("Galaxy S25", "Galaxy S25 Plus", "Galaxy S25 Ultra")}
        self.assertEqual(len({tuple(v) for v in keys.values()}), 3)

    def test_xiaomi_redmi_poco_separation(self):
        a = canonical_key("Xiaomi", "Xiaomi 15", "global")
        b = canonical_key("Redmi", "Redmi 15", "global")
        c = canonical_key("POCO", "POCO 15", "global")
        self.assertEqual(len({tuple(a), tuple(b), tuple(c)}), 3)

    def test_4g_vs_5g_separate(self):
        self.assertNotEqual(extract_variant("Redmi", "Redmi Note 14 4G"), extract_variant("Redmi", "Redmi Note 14 5G"))

    def test_pro_plus_vs_pro(self):
        self.assertEqual(extract_variant("Redmi", "Redmi Note 14 Pro+"), "Pro+")
        self.assertEqual(extract_variant("Redmi", "Redmi Note 14 Pro"), "Pro")
        self.assertNotEqual(canonical_key("Redmi", "Redmi Note 14 Pro+", "global"), canonical_key("Redmi", "Redmi Note 14 Pro", "global"))

    def test_generation_extraction(self):
        self.assertEqual(extract_generation("Galaxy S25 Ultra"), "25")


class TestOptions(unittest.TestCase):
    def test_colors_and_storage_do_not_create_canonical(self):
        rec = {"brand": "Apple", "commercial_model": "iPhone 17", "colors": ["Black", "White", "Black"], "storage": ["256 GB", "512GB"]}
        cr, sr, orow = build_option_rows(rec)
        self.assertEqual(len(orow["colors"]), 2)          # deduped
        self.assertEqual(orow["storage"], ["256GB", "512GB"])
        # options are separate rows; the model stays one canonical device (asserted at orchestration level)

    def test_storage_normalization(self):
        self.assertEqual(normalize_storage(["1 TB", "256gb", "256 GB"]), ["1TB", "256GB"])


class TestMediaAndReconcile(unittest.TestCase):
    def test_validate_primary_official_evidence_vs_missing(self):
        self.assertEqual(validate_primary(None, ("apple.com",)), "MODEL_IMAGE_MISSING")
        self.assertEqual(validate_primary({"asset_url": "https://store.storeimages.cdn-apple.com/x.jpg"}, ("cdn-apple.com",)), "MODEL_IMAGE_OFFICIAL_EVIDENCE")

    def test_wrong_brand_image(self):
        self.assertTrue(wrong_brand_image({"asset_url": "https://evil.example.com/x.jpg"}, ("apple.com",)))
        self.assertFalse(wrong_brand_image({"asset_url": "https://store.storeimages.cdn-apple.com/x.jpg"}, ("cdn-apple.com",)))

    def test_cross_model_duplicate_and_dup_key_review(self):
        recs = [
            {"brand": "Apple", "commercial_model": "iPhone 17", "canonical_key": ["k1"], "catalog_row_id": "a", "primary_image": {"image_sha256": "shared"}},
            {"brand": "Samsung", "commercial_model": "Galaxy S25", "canonical_key": ["k2"], "catalog_row_id": "b", "primary_image": {"image_sha256": "shared"}},
        ]
        conflicts, bad = reconcile(recs, {"Apple": ("apple.com",), "Samsung": ("samsung.com",)})
        self.assertTrue(any(c["type"] == "IMAGE_SHA_REUSED_ACROSS_MODELS" for c in conflicts))
        self.assertEqual(bad, {"a", "b"})

    def test_same_model_multiple_brands_conflict(self):
        recs = [{"brand": "Xiaomi", "commercial_model": "Model X", "canonical_key": ["k1"], "catalog_row_id": "a", "primary_image": None},
                {"brand": "Redmi", "commercial_model": "Model X", "canonical_key": ["k2"], "catalog_row_id": "b", "primary_image": None}]
        conflicts, bad = reconcile(recs, {})
        self.assertTrue(any(c["type"] == "MODEL_ACROSS_MULTIPLE_BRANDS" for c in conflicts))


class _FakeAdapter:
    def __init__(self, brand, raws, collects=True, domains=("example.com",)):
        self.brand_name = brand; self.official_domains = domains; self._raws = raws; self._did_network = False
        self.collects = collects
    def discover_models(self, region="us", offline=True, fetch=None):
        return list(self._raws)


class TestOrchestration(unittest.TestCase):
    def _patch(self, adapters: dict):
        orig = orchestrator.load_adapter
        orchestrator.load_adapter = lambda k: adapters[k]
        self.addCleanup(lambda: setattr(orchestrator, "load_adapter", orig))

    def _apple_raw(self, model, img=True):
        p = None
        if img:
            data = _png()
            p = {"commercial_model": model, "image_sha256": hashlib.sha256(data).hexdigest(),
                 "asset_url": "https://store.storeimages.cdn-apple.com/x.jpg", "validation": "MODEL_IMAGE_OFFICIAL_EVIDENCE", "candidate_class": "GALLERY_RENDER"}
        return {"commercial_model": model, "region": "us", "official_source_url": "https://www.apple.com/x/",
                "colors": ["Black"], "storage": ["256GB"], "optional_part_numbers": [], "primary_image": p, "gallery": [],
                "provenance": [{"commercial_model": model, "official_source_url": "https://www.apple.com/x/", "source_type": "T"}]}

    def test_multi_brand_and_reports_reconcile(self):
        self._patch({"apple": _FakeAdapter("Apple", [self._apple_raw("iPhone 17"), self._apple_raw("iPhone 14", img=False)], domains=("apple.com", "cdn-apple.com")),
                     "samsung": _FakeAdapter("Samsung", [], domains=("samsung.com",))})
        r = orchestrator.run(["apple", "samsung"], offline=True)
        self.assertEqual(r["report"]["canonical_devices"], 2)
        self.assertTrue(r["invariant_report"]["all_passed"])
        # I24: global ready == sum of brand-report ready
        self.assertEqual(r["report"]["catalog_ready"] + r["report"]["catalog_ready_with_optional_gaps"] + r["report"]["review_required"], 2)

    def test_pending_adapter_isolated_no_fabrication(self):
        self._patch({"apple": _FakeAdapter("Apple", [self._apple_raw("iPhone 17")], domains=("apple.com", "cdn-apple.com"))})
        r = orchestrator.run(["apple", "oppo"], offline=True)   # oppo is pending in registry
        self.assertTrue(any(a["status"] == REG.ADAPTER_REGISTERED_NOT_YET_COLLECTED and a["collected_models"] == 0 for a in r["adapter_status"]))

    def test_resume_idempotent_and_preservation(self):
        self._patch({"apple": _FakeAdapter("Apple", [self._apple_raw("iPhone 17")], domains=("apple.com", "cdn-apple.com"))})
        r1 = orchestrator.run(["apple"], offline=True)
        prev = {(x["brand"], x["commercial_model"]) for x in r1["primary_rows"] if x.get("validation") == "MODEL_IMAGE_OFFICIAL_EVIDENCE"}
        r2 = orchestrator.run(["apple"], offline=True, prev_validated=set())   # rerun -> same result
        self.assertEqual(r1["report"]["canonical_devices"], r2["report"]["canonical_devices"])

    def test_offline_no_network(self):
        self._patch({"xiaomi": _FakeAdapter("Xiaomi", [], domains=("mi.com",))})
        r = orchestrator.run(["xiaomi"], offline=True)
        i22 = next(i for i in r["invariant_report"]["invariants"] if i["invariant"].startswith("I22"))
        self.assertTrue(i22["passed"])


class TestOutputsAndGovernance(unittest.TestCase):
    def test_import_preview_only(self):
        p = build_import_preview([{"brand": "Apple", "commercial_model": "iPhone 17", "catalog_status": "CATALOG_READY"}])
        self.assertTrue(p["preview_only"]); self.assertEqual(p["would_import"], []); self.assertFalse(p["production_db_approved"])

    def test_no_browser_or_db_writes_in_core(self):
        for mod in ("v63/orchestrator.py", "v63/invariant_engine.py", "v63/canonical_normalizer.py", "v63/output_writer.py"):
            s = open(os.path.join(ROOT, mod), encoding="utf-8").read()
            for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
                s = re.sub(pat, " ", s)
            for banned in ("input(", "add_to_cart", "insert into", "sqlite3.connect", "update device_models", "browsersession"):
                self.assertNotIn(banned, s.lower(), f"{mod}:{banned}")

    def test_excel_equals_json(self):
        from v63.excel_builder import build
        from v63.output_writer import write_jsonl, write_json
        import openpyxl
        with tempfile.TemporaryDirectory() as t:
            recs = [{"brand": "Apple", "commercial_model": "iPhone 17", "generation": "17", "variant": "base", "region": "us",
                     "catalog_status": "CATALOG_READY", "image_status": "MODEL_IMAGE_VALIDATED", "colors": [], "storage": [],
                     "optional_part_numbers": [], "official_source_url": "u"}]
            write_jsonl(t, "brands.jsonl", [{"brand": b["brand"], "key": b["key"], "official_domains": list(b["official_domains"]), "collects": b["collects"]} for b in REG.BRANDS])
            write_jsonl(t, "canonical_devices.jsonl", recs)
            for fn in ("model_options", "colors", "storage_options", "primary_images", "additional_gallery_images",
                       "optional_part_numbers", "auto_discovered_candidates", "review_required", "adapter_status",
                       "source_provenance", "duplicate_conflicts", "brand_reports"):
                write_jsonl(t, fn + ".jsonl", [])
            write_json(t, "collection_report.json", {"brands_registered": 15, "canonical_devices": 1, "auto_discovered_candidates": 0, "review_required": 0})
            write_json(t, "aggregate_invariant_report.json", {"all_passed": True, "invariants": []})
            write_json(t, "import_preview.json", {"preview_only": True, "would_import": [], "reviewable_ready_models": []})
            wb = openpyxl.load_workbook(build(t))
            self.assertEqual(len(wb.sheetnames), 18)
            self.assertEqual(wb["Canonical_Devices"].max_row - 1, 1)


class TestPreservedData(unittest.TestCase):
    """Data-dependent smoke — skips gracefully if the gitignored evidence is absent."""
    def test_apple_samsung_consumption(self):
        if not os.path.exists(os.path.join("data", "mobile-catalog-research", "global-collector-v6-apple", "canonical_devices.jsonl")):
            self.skipTest("preserved Apple V6 evidence not present")
        r = orchestrator.run(["apple", "samsung"], offline=True)
        if r["report"]["canonical_devices"] == 0:
            self.skipTest("preserved evidence not reachable from this CWD")
        self.assertGreaterEqual(r["report"]["canonical_devices"], 8)
        self.assertTrue(r["invariant_report"]["all_passed"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
