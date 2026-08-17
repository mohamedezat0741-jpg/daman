"""V6.3 optional SKU / part-number enrichment. SKUs are OPTIONAL and NEVER block readiness."""
from __future__ import annotations


def build_sku_rows(record: dict) -> list:
    b, m = record["brand"], record["commercial_model"]
    out = []
    for s in record.get("optional_part_numbers", []) or []:
        if isinstance(s, dict):
            out.append({"brand": b, "commercial_model": m, "part_number": s.get("part_number", ""),
                        "finish": s.get("finish", ""), "storage": s.get("storage", ""), "binding": "OPTIONAL_ENRICHMENT"})
        elif s:
            out.append({"brand": b, "commercial_model": m, "part_number": str(s), "binding": "OPTIONAL_ENRICHMENT"})
    return out
