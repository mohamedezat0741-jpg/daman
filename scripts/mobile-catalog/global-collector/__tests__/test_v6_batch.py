"""GMC Global Collector V6 — pragmatic batch pipeline (offline fixtures).

Proves the V6 principles: model-level canonical identity (Pro != Pro Max); colours + storage are OPTION LISTS not
canonical devices; media binds to model (+colour) WITHOUT storage/part-number; missing part numbers never block
CATALOG_READY; storage never affects image acceptance; a validated image -> CATALOG_READY; official-evidence image ->
CATALOG_READY_WITH_OPTIONAL_GAPS; no image -> REVIEW_REQUIRED; Pro Max surfaces as AUTO_DISCOVERED_CANONICAL_CANDIDATE
(not inserted into canonical); import is preview-only; batch pipeline uses no browser."""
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
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "brands"))

from v6_batch_pipeline import (run_apple_v6_batch, canonical_key_v6, CATALOG_READY, CATALOG_READY_WITH_OPTIONAL_GAPS,
                               REVIEW_REQUIRED, AUTO_DISCOVERED_CANONICAL_CANDIDATE)


def _png():
    from PIL import Image
    b = io.BytesIO(); Image.new("RGB", (800, 800), (0, 0, 0)).save(b, "JPEG"); return b.getvalue()


def _fixture(t):
    """Build a minimal V5 + V5.1 evidence tree: iPhone 17 (validated image), iPhone 17 Pro (official-evidence media),
    iPhone 14 (no media), + a Pro Max scope-gap candidate. Returns (v5, v51, out)."""
    v5 = os.path.join(t, "v5"); v51 = os.path.join(t, "v51"); out = os.path.join(t, "v6")
    os.makedirs(v5); os.makedirs(v51); os.makedirs(os.path.join(v51, "official_images", "original"))
    with open(os.path.join(v5, "canonical_devices.jsonl"), "w", encoding="utf-8") as f:
        for m in ("iPhone 17", "iPhone 17 Pro", "iPhone 14"):
            f.write(json.dumps({"canonical_name": m, "variant": m.split()[-1], "region": "us",
                                "canonical_url": f"https://www.apple.com/{m.lower().replace(' ', '-')}/"}) + "\n")
    # validated image for iPhone 17
    data = _png(); sha = hashlib.sha256(data).hexdigest()
    p = os.path.join(v51, "official_images", "original", sha + ".jpg")
    open(p, "wb").write(data)
    with open(os.path.join(v51, "primary_images.jsonl"), "w", encoding="utf-8") as f:
        f.write(json.dumps({"commercial_model": "iPhone 17", "image_sha256": sha, "dimensions": "800x800",
                            "candidate_class": "GALLERY_RENDER", "original_path": p, "match_strength": "EXACT_APPLE_CANONICAL_MODEL_ASSET"}) + "\n")
    # official-evidence media for iPhone 17 Pro (no bytes) + config candidates (colours/storage/parts)
    with open(os.path.join(v51, "media_candidate_inventory.jsonl"), "w", encoding="utf-8") as f:
        f.write(json.dumps({"commercial_model": "iPhone 17 Pro", "asset_url": "https://store.storeimages.cdn-apple.com/iphone-17-pro-deep-blue_AV1?wid=5120"}) + "\n")
    with open(os.path.join(v51, "configuration_candidates.jsonl"), "w", encoding="utf-8") as f:
        for m, fin, sto, pn in [("iPhone 17", "Black", "256GB", "MA1"), ("iPhone 17", "White", "512GB", "MA2"),
                                ("iPhone 17 Pro", "Deep Blue", "1TB", "MP1"),
                                ("iPhone 17 Pro Max", "Deep Blue", "2TB", "MFXU4LL/A")]:
            f.write(json.dumps({"candidate_model": m, "candidate_finish": fin, "candidate_storage": sto, "candidate_part_number": pn}) + "\n")
    with open(os.path.join(v51, "scope_gap.jsonl"), "w", encoding="utf-8") as f:
        f.write(json.dumps({"discovered_variant": "iPhone 17 Pro Max", "part_number": "MFXU4LL/A", "evidence_sources": ["DOM_SELECTED_SIZE"]}) + "\n")
    return v5, v51, out


class TestV6Batch(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp()
        self.v5, self.v51, self.out = _fixture(self.t)
        self.rep = run_apple_v6_batch(self.v5, self.v51, self.out)
        self.canon = {json.loads(l)["commercial_model"]: json.loads(l) for l in open(os.path.join(self.out, "canonical_devices.jsonl"), encoding="utf-8")}

    def test_01_model_level_identity_pro_not_pro_max(self):
        self.assertNotEqual(canonical_key_v6("Apple", "iPhone 17 Pro", "us"), canonical_key_v6("Apple", "iPhone 17 Pro Max", "us"))

    def test_02_validated_image_is_catalog_ready(self):
        self.assertEqual(self.canon["iPhone 17"]["catalog_status"], CATALOG_READY)
        self.assertEqual(self.canon["iPhone 17"]["image_status"], "MODEL_IMAGE_VALIDATED")

    def test_03_official_evidence_image_is_ready_with_gaps(self):
        self.assertEqual(self.canon["iPhone 17 Pro"]["catalog_status"], CATALOG_READY_WITH_OPTIONAL_GAPS)

    def test_04_no_image_is_review_required(self):
        self.assertEqual(self.canon["iPhone 14"]["catalog_status"], REVIEW_REQUIRED)
        self.assertEqual(self.canon["iPhone 14"]["image_status"], "MODEL_IMAGE_MISSING")

    def test_05_colors_storage_are_options_not_canonical(self):
        # iPhone 17 has 2 colours + 2 storage but appears ONCE as a canonical device
        self.assertEqual(sum(1 for m in self.canon if m == "iPhone 17"), 1)
        self.assertEqual(self.canon["iPhone 17"]["color_option_count"], 2)
        self.assertEqual(self.canon["iPhone 17"]["storage_option_count"], 2)

    def test_06_missing_part_number_never_blocks(self):
        # every REVIEW_REQUIRED model is blocked by a missing IMAGE, never a missing part number
        review = [json.loads(l) for l in open(os.path.join(self.out, "review_required.jsonl"), encoding="utf-8")]
        self.assertTrue(all("part" not in r["reason"].lower() for r in review))

    def test_07_storage_does_not_affect_image_acceptance(self):
        # iPhone 17 image accepted regardless of its storage option count
        self.assertEqual(self.canon["iPhone 17"]["image_status"], "MODEL_IMAGE_VALIDATED")
        inv = json.load(open(os.path.join(self.out, "aggregate_invariant_report.json"), encoding="utf-8"))
        i6 = next(i for i in inv["invariants"] if i["invariant"].startswith("I6"))
        self.assertTrue(i6["passed"])

    def test_08_pro_max_auto_discovered_not_in_canonical(self):
        auto = [json.loads(l) for l in open(os.path.join(self.out, "auto_discovered_candidates.jsonl"), encoding="utf-8")]
        self.assertEqual(auto[0]["commercial_model"], "iPhone 17 Pro Max")
        self.assertEqual(auto[0]["status"], AUTO_DISCOVERED_CANONICAL_CANDIDATE)
        self.assertFalse(auto[0]["production_db_approved"])
        self.assertNotIn("iPhone 17 Pro Max", self.canon)     # NOT inserted into canonical

    def test_09_all_invariants_pass(self):
        self.assertTrue(self.rep["invariants_all_passed"])

    def test_10_optional_part_numbers_recorded_as_enrichment(self):
        parts = [json.loads(l) for l in open(os.path.join(self.out, "optional_part_numbers.jsonl"), encoding="utf-8")]
        self.assertTrue(all(p["binding"] == "OPTIONAL_ENRICHMENT" for p in parts))

    def test_11_media_binds_model_not_storage_or_sku(self):
        prim = [json.loads(l) for l in open(os.path.join(self.out, "primary_images.jsonl"), encoding="utf-8")]
        i17 = next(p for p in prim if p["commercial_model"] == "iPhone 17")
        self.assertNotIn("storage", i17)          # image row carries no storage/part-number binding
        self.assertNotIn("part_number", i17)

    def test_12_import_is_preview_only(self):
        preview = json.load(open(os.path.join(self.out, "import_preview.json"), encoding="utf-8"))
        self.assertTrue(preview["preview_only"])
        self.assertEqual(preview["would_import"], [])
        self.assertFalse(preview["production_db_approved"])

    def test_13_saved_image_hash_equals_evidence(self):
        prim = [json.loads(l) for l in open(os.path.join(self.out, "primary_images.jsonl"), encoding="utf-8")]
        v = next(p for p in prim if p.get("validation") == "MODEL_IMAGE_VALIDATED")
        self.assertEqual(hashlib.sha256(open(v["original_path"], "rb").read()).hexdigest(), v["image_sha256"])

    def test_14_batch_pipeline_uses_no_browser(self):
        s = open(os.path.join(ROOT, "v6_batch_pipeline.py"), encoding="utf-8").read()
        for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
            s = re.sub(pat, " ", s)
        low = s.lower()
        for banned in ("browsersession", "playwright", "page.goto", "input()", "add_to_cart"):
            self.assertNotIn(banned, low)

    def test_15_no_db_or_business_writes(self):
        s = open(os.path.join(ROOT, "v6_batch_pipeline.py"), encoding="utf-8").read()
        for pat in (r'"""[\s\S]*?"""', r"'''[\s\S]*?'''", r'"[^"\n]*"', r"'[^'\n]*'", r"#[^\n]*"):
            s = re.sub(pat, " ", s)
        for banned in ("insert into", "sqlite3.connect", "update device_models", "delete from"):
            self.assertNotIn(banned, s.lower())


if __name__ == "__main__":
    unittest.main(verbosity=2)
