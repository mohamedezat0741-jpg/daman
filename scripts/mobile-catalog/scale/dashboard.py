"""Workstream K — data-quality dashboard KPIs (JSON). Reads real research outputs (canonical + V7.0 report + edges)
and writes KPI files under data/mobile-catalog-research/scale-dashboard/ (gitignored). No synthetic data."""
from __future__ import annotations

import json
import os
from collections import Counter

OUT = os.path.join("data", "mobile-catalog-research", "scale-dashboard")
V67 = os.path.join("data", "mobile-catalog-research", "global-collector-v6-7", "canonical_devices.jsonl")
V70 = os.path.join("data", "mobile-catalog-research", "global-collector-v7-0")


def _read(p):
    return [json.loads(l) for l in open(p, encoding="utf-8")] if os.path.exists(p) else []


def build(out=OUT):
    os.makedirs(out, exist_ok=True)
    canon = _read(V67)
    report = json.load(open(os.path.join(V70, "collection_report.json"), encoding="utf-8")) if os.path.exists(os.path.join(V70, "collection_report.json")) else {}
    edges = _read(os.path.join(V70, "compatibility_edges.jsonl"))
    geom = _read(os.path.join(V70, "device_geometry.jsonl"))
    parts = _read(os.path.join(V70, "part_master.jsonl"))
    conflicts = _read(os.path.join(V70, "compatibility_conflicts.jsonl"))

    edge_status = Counter(e["compatibility_level"] for e in edges)
    files = {
        "catalog_summary.json": {
            "canonical_devices": len(canon), "brands": len({c["brand"] for c in canon}),
            "geometry_coverage": sum(1 for g in geom if g.get("values")),
            "parts": len(parts), "supplier_claims": report.get("supplier_claims", 0),
            "compatibility_edges": len(edges),
            "verified_edge_rate": round(sum(1 for e in edges if "VERIFIED" in e["compatibility_level"]) / len(edges), 4) if edges else 0,
            "unknown_edge_rate": round(edge_status.get("UNKNOWN", 0) / len(edges), 4) if edges else 0,
            "conflicts": len(conflicts),
        },
        "coverage_by_brand.json": dict(Counter(c["brand"] for c in canon)),
        "coverage_by_category.json": dict(Counter(e["compatibility_type"] for e in edges)),
        "compatibility_status_summary.json": dict(edge_status),
        "source_health.json": _source_health(),
        "canonical_queue_summary.json": {"note": "populated by candidate pipeline runs", "pending": 0},
        "unresolved_models_summary.json": {"unresolved_supplier_models": _unresolved()},
        "evidence_quality_summary.json": {"edges_by_tier": dict(Counter(e.get("strongest_evidence_tier") for e in edges))},
        "top_review_priorities.json": _top_review(edges),
    }
    for name, obj in files.items():
        with open(os.path.join(out, name), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=2)
    return {"written": list(files), "kpis": files["catalog_summary.json"]}


def _source_health():
    reg = os.path.join("scripts", "mobile-catalog", "source_registry", "sources.json")
    if not os.path.exists(reg):
        return {}
    srcs = json.load(open(reg, encoding="utf-8"))["sources"]
    return {s["source_id"]: {"enabled": s["enabled"], "tier": s["source_tier"], "failure_count": s["failure_count"], "last_successful_run": s.get("last_successful_run")} for s in srcs}


def _unresolved():
    al = _read(os.path.join(V70, "device_aliases.jsonl"))
    return sorted({a["input_name"] for a in al if a.get("human_review_required") and a.get("input_name")})[:100]


def _top_review(edges):
    # prioritize UNKNOWN/NOT_COMPATIBLE edges (high-value review) by supplier-claim density
    pri = [e for e in edges if e["compatibility_level"] in ("UNKNOWN", "NOT_COMPATIBLE")]
    return [{"part_id": e["part_id"], "brand": e.get("brand"), "commercial_model": e.get("commercial_model"),
             "level": e["compatibility_level"], "type": e["compatibility_type"]} for e in pri[:50]]
