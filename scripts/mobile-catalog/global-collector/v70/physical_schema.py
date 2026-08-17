"""V7.0 physical schema — the canonical field vocabularies for device geometry, parts/accessories, compatibility
edges, and enums. Every physical field is OPTIONAL; nothing here fabricates a value.
"""
from __future__ import annotations

# ---- device geometry field groups (all optional) ----
DEVICE_IDENTITY = ("brand", "commercial_model", "family", "generation", "material_variant", "network_variant",
                   "region", "model_codes", "manufacturer_part_numbers", "aliases")

BODY_GEOMETRY = ("body_height_mm", "body_width_mm", "body_thickness_mm", "body_weight_g", "corner_radius_mm",
                 "edge_shape", "frame_shape", "back_shape")

FRONT_GEOMETRY = ("front_glass_height_mm", "front_glass_width_mm", "front_glass_thickness_mm", "display_size_inch",
                  "display_active_height_mm", "display_active_width_mm", "bezel_top_mm", "bezel_bottom_mm",
                  "bezel_left_mm", "bezel_right_mm", "screen_curvature", "edge_curvature_radius_mm", "notch_type",
                  "notch_width_mm", "notch_height_mm", "punch_hole_type", "punch_hole_position",
                  "punch_hole_diameter_mm", "earpiece_position", "earpiece_width_mm", "front_camera_position",
                  "proximity_sensor_position", "ambient_sensor_position", "fingerprint_sensor_type",
                  "fingerprint_sensor_position")

EXTERNAL_LAYOUT = ("power_button_position", "volume_button_position", "mute_button_position",
                   "action_button_position", "charging_port_type", "charging_port_position",
                   "speaker_opening_positions", "microphone_positions", "sim_tray_position",
                   "antenna_cutout_positions")

REAR_GEOMETRY = ("camera_island_shape", "camera_island_height_mm", "camera_island_width_mm", "camera_island_position",
                 "camera_bump_height_mm", "camera_lens_count", "camera_lens_positions", "flash_position",
                 "rear_sensor_positions")

DISPLAY_TECHNICAL = ("panel_type", "panel_manufacturer", "display_resolution", "refresh_rate_hz", "touch_controller",
                     "display_controller", "connector_type", "connector_pin_count", "connector_pitch_mm", "flex_code",
                     "flex_shape", "flex_length_mm", "flex_exit_position", "pinout_id", "voltage_profile",
                     "timing_profile", "frame_included", "fingerprint_support", "calibration_required")

GEOMETRY_FIELDS = BODY_GEOMETRY + FRONT_GEOMETRY + EXTERNAL_LAYOUT + REAR_GEOMETRY + DISPLAY_TECHNICAL

# numeric (mm) fields — normalized through measurement_units.parse_length_mm
LENGTH_MM_FIELDS = tuple(f for f in GEOMETRY_FIELDS if f.endswith("_mm"))

# ---- part / accessory ----
PART_TYPES = ("CASE", "SCREEN_PROTECTOR", "TEMPERED_GLASS", "HYDROGEL_FILM", "PRIVACY_GLASS",
              "CAMERA_LENS_PROTECTOR", "DISPLAY_ASSEMBLY", "LCD_MODULE", "OLED_MODULE", "TOUCH_DIGITIZER",
              "DISPLAY_WITH_FRAME", "DISPLAY_WITHOUT_FRAME", "BATTERY", "CHARGING_PORT_BOARD", "FLEX_CABLE",
              "BACK_COVER", "CAMERA_MODULE", "SPEAKER", "EARPIECE", "OTHER_PHONE_PART")

CASE_TYPES = ("CASE", "BACK_COVER")
PROTECTOR_TYPES = ("SCREEN_PROTECTOR", "TEMPERED_GLASS", "HYDROGEL_FILM", "PRIVACY_GLASS")
DISPLAY_TYPES = ("DISPLAY_ASSEMBLY", "LCD_MODULE", "OLED_MODULE", "TOUCH_DIGITIZER", "DISPLAY_WITH_FRAME",
                 "DISPLAY_WITHOUT_FRAME")

PART_IDENTITY = ("part_id", "part_type", "manufacturer", "supplier_id", "supplier_part_number",
                 "manufacturer_part_number", "barcode", "source_id", "source_tier", "source_url", "region",
                 "condition", "quality_grade", "original_or_aftermarket", "claimed_compatible_models", "notes")

PART_GEOMETRY = ("part_height_mm", "part_width_mm", "part_thickness_mm", "corner_radius_mm", "material", "shape",
                 "color", "cutout_geometry", "button_geometry", "camera_cutout_geometry", "port_cutout_geometry",
                 "speaker_cutout_geometry")

PART_DISPLAY = ("panel_type", "resolution", "connector_type", "connector_pin_count", "connector_pitch_mm",
                "flex_code", "flex_shape", "flex_length_mm", "pinout_id", "voltage_profile", "timing_profile",
                "touch_controller", "display_controller", "frame_included", "fingerprint_support",
                "calibration_required")

PART_LENGTH_MM_FIELDS = tuple(f for f in (PART_GEOMETRY + PART_DISPLAY) if f.endswith("_mm"))

# ---- enums ----
COMPATIBILITY_TYPES = ("CASE_FIT", "SCREEN_PROTECTOR_FIT", "CAMERA_PROTECTOR_FIT", "DISPLAY_MODULE_FIT",
                       "BATTERY_FIT", "CHARGING_PORT_FIT", "INTERNAL_PART_FIT")

COMPATIBILITY_LEVELS = ("VERIFIED_EXACT", "VERIFIED_COMPATIBLE", "LIKELY_COMPATIBLE", "PARTIAL_FIT",
                        "MODIFICATION_REQUIRED", "VISUALLY_SIMILAR_ONLY", "NOT_COMPATIBLE", "UNKNOWN")

PROTECTOR_RESULT_CLASSES = ("EXACT_FULL_COVERAGE", "EXACT_CASE_FRIENDLY", "COMPATIBLE_WITH_MINOR_MARGIN",
                            "UNIVERSAL_CUT_FIT", "PARTIAL_COVERAGE", "CUTOUT_MISMATCH", "CURVATURE_MISMATCH",
                            "NOT_COMPATIBLE", "UNKNOWN")

CONFIDENCE_LEVELS = ("VERY_HIGH", "HIGH", "MEDIUM", "LOW", "UNVERIFIED")

CONFLICT_STATUSES = ("IDENTITY_CONFLICT", "GEOMETRY_CONFLICT", "SUPPLIER_CLAIM_CONFLICT", "WORKSHOP_CONTRADICTION",
                     "PART_NUMBER_CONFLICT", "IMAGE_OR_DOCUMENT_CONFLICT", "UNRESOLVED")

WORKSHOP_STATUSES = ("VERIFIED_INSTALL_SUCCESS", "VERIFIED_PHYSICAL_FIT", "VERIFIED_FUNCTIONAL_SUCCESS",
                     "VERIFIED_PARTIAL_FUNCTION", "VERIFIED_INSTALL_FAILURE", "NEEDS_REPEAT_TEST", "UNREVIEWED")


def part_category(part_type: str) -> str:
    if part_type in CASE_TYPES:
        return "CASE"
    if part_type in PROTECTOR_TYPES:
        return "PROTECTOR"
    if part_type in DISPLAY_TYPES:
        return "DISPLAY"
    return "OTHER"
