"""V7.0 accessory master — a thin view over part_master for accessory (non-internal) parts: cases, protectors,
camera lens protectors, back covers. Internal repair parts live in part_master's DISPLAY/OTHER categories.
"""
from __future__ import annotations

from v70 import physical_schema as PS

ACCESSORY_TYPES = set(PS.CASE_TYPES) | set(PS.PROTECTOR_TYPES) | {"CAMERA_LENS_PROTECTOR"}


def is_accessory(part: dict) -> bool:
    return part.get("part_type") in ACCESSORY_TYPES


def accessory_view(parts: list) -> list:
    return [p for p in parts if is_accessory(p)]


def repair_part_view(parts: list) -> list:
    return [p for p in parts if not is_accessory(p)]
