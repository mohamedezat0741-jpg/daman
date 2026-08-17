"""Tests for the read-only Mobizil Tier-2 adapter: unique per-page source_id (Pro vs Pro+ must NOT collide),
identity-safe candidate URLs, and visible-field-only parsing (no inference)."""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)                      # global-collector
MC = os.path.dirname(ROOT)                        # mobile-catalog
sys.path.insert(0, MC)
sys.path.insert(0, ROOT)

from adapters import mobizil_adapter as MZ


class TestMobizilAdapter(unittest.TestCase):
    def test_source_id_distinguishes_pro_and_pro_plus(self):
        a = MZ.source_id_from_url("https://mobizil.com/realme-11-pro-specs/")
        b = MZ.source_id_from_url("https://mobizil.com/realme-11-pro-plus-specs/")
        self.assertNotEqual(a, b)                 # regression: Pro vs Pro+ must not collapse to one source_id
        self.assertTrue(a.endswith("_mobizil") and b.endswith("_mobizil"))

    def test_candidate_urls_keep_variants_separate(self):
        self.assertNotEqual(MZ.candidate_urls("realme", "realme 12 Pro")[0], MZ.candidate_urls("realme", "realme 12 Pro+")[0])
        self.assertIn("pro-plus", MZ.candidate_urls("realme", "realme 12 Pro+")[0])
        # network variant encoded in slug -> 4G/5G stay separate
        self.assertNotEqual(MZ.candidate_urls("Redmi", "Redmi Note 14")[0], MZ.candidate_urls("Redmi", "Redmi Note 14 5G")[0])

    def test_redmi_poco_prefix_fallback(self):
        self.assertIn("https://mobizil.com/xiaomi-redmi-13-specs/", MZ.candidate_urls("Redmi", "Redmi 13"))

    def test_parse_specs_visible_fields_only(self):
        # a minimal Arabic spec fragment: only visible fields extracted; no connector/front-glass invented
        html = ("<div>الأبعاد 161.4x74.1x7.6 ملم الوزن 177 جرام البطارية : 5000 مللي أمبير "
                "المقاس 6.7 بوصة بها ثقب صغير الدقة 1080x2412 بكسل</div>")
        s = MZ.parse_specs(html)
        self.assertEqual(s["body_height_mm"]["value"], 161.4)
        self.assertEqual(s["body_weight_g"]["value"], 177.0)
        self.assertEqual(s["battery_mah"]["value"], 5000.0)
        self.assertEqual(s["display_size_inch"]["value"], 6.7)
        self.assertEqual(s["punch_hole_type"]["value"], "punch_hole")
        for inferred in ("connector_type", "connector_pin_count", "pinout_id", "flex_code", "front_glass_height_mm", "camera_island_position"):
            self.assertNotIn(inferred, s)          # never inferred
        self.assertIn("raw", s["body_height_mm"])  # raw value kept alongside normalized


if __name__ == "__main__":
    unittest.main(verbosity=2)
