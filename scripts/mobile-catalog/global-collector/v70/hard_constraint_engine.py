"""V7.0 hard-constraint engine — fail-closed blockers that OVERRIDE any weighted score. A single unresolved hard
blocker forces NOT_COMPATIBLE (or UNKNOWN when the data to evaluate it is missing).
"""
from __future__ import annotations

from v70 import measurement_units as U


def _num(d: dict, k):
    v = d.get(k)
    return v if isinstance(v, (int, float)) else None


# ---------- CASE hard blockers ----------
def case_blockers(device: dict, part: dict, th: dict) -> list:
    """Return list of hard-blocker dicts. Empty list == no blocker. Uses device geometry + part geometry."""
    t = th["case"]
    fails = []
    factor = t.get("body_oversize_factor", 3.0)
    # body dimensions are a HARD blocker only when they exceed tolerance by the oversize factor (case won't close);
    # smaller deviations decay through the weighted score instead
    for dev_f, part_f, tol_k in (("body_height_mm", "part_height_mm", "height_mm"),
                                 ("body_width_mm", "part_width_mm", "width_mm"),
                                 ("body_thickness_mm", "part_thickness_mm", "thickness_mm")):
        dv, pv = _num(device, dev_f), _num(part, part_f)
        if dv is not None and pv is not None and abs(dv - pv) > t[tol_k] * factor:
            fails.append({"constraint": f"{dev_f}_exceeds_case_tolerance", "device": dv, "part": pv, "max": t[tol_k] * factor})
    # camera cutout must expose all lenses/flash
    if part.get("camera_cutout_geometry") and device.get("camera_island_position"):
        if str(part["camera_cutout_geometry"]).strip().lower() not in ("all", "full", "open") and \
           str(part["camera_cutout_geometry"]).strip().lower() != str(device["camera_island_position"]).strip().lower():
            fails.append({"constraint": "camera_cutout_does_not_expose_all_lenses"})
    # power/volume buttons materially misaligned
    for f in ("power_button_position", "volume_button_position"):
        dvv, pvv = device.get(f), part.get("button_geometry")
        if dvv and pvv and _misaligned(dvv, pvv):
            fails.append({"constraint": f"{f}_materially_misaligned"})
    # charging port blocked
    if device.get("charging_port_position") and part.get("port_cutout_geometry"):
        if str(part["port_cutout_geometry"]).strip().lower() in ("blocked", "closed", "none"):
            fails.append({"constraint": "charging_port_blocked"})
    # foldable / non-foldable + material commercial variant mismatch
    if _foldable(device) != _foldable_part(part):
        fails.append({"constraint": "foldable_nonfoldable_mismatch"})
    if part.get("commercial_variant") and device.get("variant") and \
       str(part["commercial_variant"]).strip().lower() != str(device["variant"]).strip().lower():
        fails.append({"constraint": "material_commercial_variant_mismatch"})
    return fails


# ---------- PROTECTOR hard blockers ----------
def protector_blockers(device: dict, part: dict, th: dict) -> list:
    t = th["protector"]
    fails = []
    # protector exceeds front-glass dimensions
    for dev_f, part_f, tol_k in (("front_glass_height_mm", "part_height_mm", "glass_height_mm"),
                                 ("front_glass_width_mm", "part_width_mm", "glass_width_mm")):
        dv, pv = _num(device, dev_f), _num(part, part_f)
        if dv is not None and pv is not None and pv - dv > t[tol_k]:
            fails.append({"constraint": f"protector_exceeds_{dev_f}", "device": dv, "part": pv})
    # cutout blocks camera or earpiece
    cut = str(part.get("cutout_geometry", "")).strip().lower()
    if cut in ("blocks_camera", "blocks_earpiece", "no_cutout") and (device.get("notch_type") or device.get("punch_hole_type")):
        fails.append({"constraint": "cutout_blocks_camera_or_earpiece"})
    # incompatible notch / dynamic-island / punch-hole geometry
    if device.get("notch_type") and part.get("notch_compatibility") and \
       str(part["notch_compatibility"]).strip().lower() != str(device["notch_type"]).strip().lower() and \
       str(part["notch_compatibility"]).strip().lower() not in ("universal", "any"):
        fails.append({"constraint": "incompatible_notch_or_island_geometry"})
    # curved protector on flat layout (and vice versa)
    dev_curv = str(device.get("screen_curvature", "")).strip().lower()
    part_curv = str(part.get("shape", "")).strip().lower()
    if dev_curv and part_curv in ("curved", "flat", "2.5d") and _curvature_mismatch(dev_curv, part_curv):
        fails.append({"constraint": "curved_flat_layout_mismatch"})
    # fingerprint sensor interference
    if str(part.get("fingerprint_support", "")).strip().lower() in ("no", "false", "blocks") and \
       str(device.get("fingerprint_sensor_type", "")).strip().lower() in ("under_display", "optical", "ultrasonic"):
        fails.append({"constraint": "fingerprint_sensor_interference"})
    return fails


# ---------- DISPLAY hard blockers (fail-closed; missing critical data -> UNKNOWN, handled by engine) ----------
DISPLAY_CRITICAL = ("connector_type", "connector_pin_count", "pinout_id", "flex_code")


def display_blockers(device: dict, part: dict, th: dict) -> dict:
    """Return {blockers:[...], unknown_fields:[...]}. Any mismatch on a present critical field is a blocker; a
    missing critical field on either side is 'unknown' (never assumed compatible)."""
    t = th["display"]
    blockers, unknown = [], []

    def both(f):
        return device.get(f) not in (None, ""), part.get(f) not in (None, "")

    # connector_type exact/interchangeable
    dv, pv = both("connector_type")
    if dv and pv:
        if not _connector_ok(device["connector_type"], part["connector_type"]):
            blockers.append({"constraint": "connector_type_mismatch", "device": device["connector_type"], "part": part["connector_type"]})
    else:
        unknown.append("connector_type")
    # pin count exact
    dv, pv = both("connector_pin_count")
    if dv and pv:
        if str(device["connector_pin_count"]) != str(part["connector_pin_count"]):
            blockers.append({"constraint": "connector_pin_count_mismatch", "device": device["connector_pin_count"], "part": part["connector_pin_count"]})
    else:
        unknown.append("connector_pin_count")
    # pinout exact/verified equivalent
    dv, pv = both("pinout_id")
    if dv and pv:
        if str(device["pinout_id"]).strip().lower() != str(part["pinout_id"]).strip().lower():
            blockers.append({"constraint": "pinout_id_mismatch", "device": device["pinout_id"], "part": part["pinout_id"]})
    else:
        unknown.append("pinout_id")
    # flex code exact/verified equivalent
    dv, pv = both("flex_code")
    if dv and pv:
        if str(device["flex_code"]).strip().lower() != str(part["flex_code"]).strip().lower():
            blockers.append({"constraint": "flex_code_mismatch", "device": device["flex_code"], "part": part["flex_code"]})
    else:
        unknown.append("flex_code")
    # connector pitch compatible (only when both present)
    dpitch, ppitch = _num(device, "connector_pitch_mm"), _num(part, "connector_pitch_mm")
    if dpitch is not None and ppitch is not None and abs(dpitch - ppitch) > t["connector_pitch_mm"]:
        blockers.append({"constraint": "connector_pitch_incompatible"})
    # soft-but-critical mismatches (when present): voltage/timing/resolution/controllers/frame rules
    for f, name in (("voltage_profile", "voltage_profile"), ("timing_profile", "timing_profile"),
                    ("resolution", "resolution"), ("touch_controller", "touch_controller"),
                    ("display_controller", "display_controller")):
        dv, pv = both(f)
        if dv and pv and str(device[f]).strip().lower() != str(part[f]).strip().lower():
            blockers.append({"constraint": f"{name}_mismatch"})
    # with-frame / without-frame installation rule
    if device.get("frame_included") not in (None, "") and part.get("frame_included") not in (None, ""):
        if _to_bool(device["frame_included"]) != _to_bool(part["frame_included"]) and part.get("part_type") in ("DISPLAY_WITH_FRAME", "DISPLAY_WITHOUT_FRAME"):
            blockers.append({"constraint": "frame_inclusion_rule_mismatch"})
    return {"blockers": blockers, "unknown_fields": unknown}


# ---------- helpers ----------
def _misaligned(a, b):
    return str(a).strip().lower() != str(b).strip().lower() and str(b).strip().lower() not in ("open", "cutout", "all")


def _foldable(device):
    return "fold" in str(device.get("variant", "")).lower() or "flip" in str(device.get("variant", "")).lower() or str(device.get("frame_shape", "")).lower() == "foldable"


def _foldable_part(part):
    return str(part.get("form_factor", "")).lower() == "foldable" or str(part.get("shape", "")).lower() == "foldable"


def _curvature_mismatch(dev_curv, part_curv):
    dev_curved = dev_curv in ("curved", "edge", "3d")
    part_curved = part_curv in ("curved", "3d")
    return dev_curved != part_curved


def _connector_ok(a, b):
    a, b = str(a).strip().lower(), str(b).strip().lower()
    return a == b


def _to_bool(v):
    return str(v).strip().lower() in ("true", "yes", "1", "with_frame", "included")
