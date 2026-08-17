"""Workstream F+G — indexed compatibility graph + decision matrix.

Nodes: DEVICE, DEVICE_VARIANT, PART, SUPPLIER_SKU, OEM_PART_NUMBER, MODEL_CODE, TEMPLATE, WORKSHOP_TEST.
Edges: CLAIMED_FIT, VERIFIED_FIT, NOT_COMPATIBLE, PARTIAL_FIT, SAME_TEMPLATE, SAME_BODY_GEOMETRY, SAME_FRONT_GLASS,
SAME_DISPLAY_MODULE, SAME_FLEX, SAME_CONNECTOR, ALIAS_OF, MODEL_CODE_OF, REPLACED_BY.

The compatibility decision itself reuses the V7.0 fail-closed engines (display/case/protector) — never weakened:
supplier title / model-code-only / missing connector -> UNKNOWN; flex/pinout mismatch -> NOT_COMPATIBLE; VERIFIED
only with technical match + trusted evidence or workshop success. Deterministic edge IDs; identical claims deduped.
"""
from __future__ import annotations

import hashlib

NODE_TYPES = ("DEVICE", "DEVICE_VARIANT", "PART", "SUPPLIER_SKU", "OEM_PART_NUMBER", "MODEL_CODE", "TEMPLATE", "WORKSHOP_TEST")
EDGE_TYPES = ("CLAIMED_FIT", "VERIFIED_FIT", "NOT_COMPATIBLE", "PARTIAL_FIT", "SAME_TEMPLATE", "SAME_BODY_GEOMETRY",
              "SAME_FRONT_GLASS", "SAME_DISPLAY_MODULE", "SAME_FLEX", "SAME_CONNECTOR", "ALIAS_OF", "MODEL_CODE_OF",
              "REPLACED_BY")

# V7.0 compatibility_level -> scale edge type
_LEVEL_TO_EDGE = {
    "VERIFIED_EXACT": "VERIFIED_FIT", "VERIFIED_COMPATIBLE": "VERIFIED_FIT", "LIKELY_COMPATIBLE": "CLAIMED_FIT",
    "PARTIAL_FIT": "PARTIAL_FIT", "MODIFICATION_REQUIRED": "PARTIAL_FIT", "NOT_COMPATIBLE": "NOT_COMPATIBLE",
    "UNKNOWN": "CLAIMED_FIT", "VISUALLY_SIMILAR_ONLY": "CLAIMED_FIT",
}


def node_id(node_type: str, key: str) -> str:
    return f"{node_type.lower()}:" + hashlib.sha1(f"{node_type}|{key}".encode()).hexdigest()[:16]


def edge_id(edge_type: str, src: str, dst: str) -> str:
    return "gedge:" + hashlib.sha1(f"{edge_type}|{src}|{dst}".encode()).hexdigest()[:16]


def _dev_node(d):
    return {"node_id": node_id("DEVICE", d["catalog_row_id"]), "node_type": "DEVICE", "brand": d["brand"],
            "commercial_model": d["commercial_model"], "variant": d.get("variant", "base"), "ref": d["catalog_row_id"]}


def build_graph(devices: list, parts: list, v70_edges: list, run_ts: str) -> dict:
    """Assemble nodes + typed edges. Structural edges (MODEL_CODE_OF, ALIAS_OF) from canonical; compatibility edges
    from the V7.0 engine output. Deterministic IDs; identical (type, src, dst) deduped."""
    nodes, edges, seen = {}, {}, set()
    dev_by_id = {}

    def add_node(n):
        nodes.setdefault(n["node_id"], n); return n["node_id"]

    def add_edge(etype, src, dst, **attrs):
        eid = edge_id(etype, src, dst)
        if eid in seen:                       # dedup identical claims (keep strongest first-seen)
            return eid
        seen.add(eid)
        edges[eid] = {"edge_id": eid, "edge_type": etype, "source": src, "target": dst,
                      "created_at": run_ts, "updated_at": run_ts, "supersedes_edge_id": None,
                      "human_review_required": attrs.pop("human_review_required", False), **attrs}
        return eid

    for d in devices:
        n = _dev_node(d); dev_by_id[d["catalog_row_id"]] = n["node_id"]; add_node(n)
        for code in (d.get("model_codes") or []):
            cn = add_node({"node_id": node_id("MODEL_CODE", str(code).upper()), "node_type": "MODEL_CODE", "ref": str(code).upper()})
            add_edge("MODEL_CODE_OF", cn, n["node_id"], source_tier=d.get("strongest_tier"), confidence="high")
        for alias in (d.get("aliases") or []):
            an = add_node({"node_id": node_id("DEVICE_VARIANT", d["brand"] + "|" + alias), "node_type": "DEVICE_VARIANT", "ref": alias})
            add_edge("ALIAS_OF", an, n["node_id"], source_tier=d.get("strongest_tier"), confidence="high")

    for p in parts:
        pn = add_node({"node_id": node_id("PART", p["part_id"]), "node_type": "PART", "part_type": p.get("part_type"), "ref": p["part_id"]})

    for e in v70_edges:
        dn = dev_by_id.get(e["target_device_id"]) or add_node({"node_id": node_id("DEVICE", e["target_device_id"]), "node_type": "DEVICE", "ref": e["target_device_id"]})
        pn = add_node({"node_id": node_id("PART", e["part_id"]), "node_type": "PART", "ref": e["part_id"]})
        etype = _LEVEL_TO_EDGE.get(e["compatibility_level"], "CLAIMED_FIT")
        add_edge(etype, pn, dn, compatibility_type=e["compatibility_type"], compatibility_level=e["compatibility_level"],
                 source_tier=e.get("strongest_evidence_tier"), confidence=e.get("confidence"),
                 evidence_level=e.get("display_evidence_level"), verification_status=e.get("verification_status"),
                 blockers=[b.get("constraint") for b in e.get("hard_constraint_failures", [])],
                 human_review_required=(e["compatibility_level"] in ("UNKNOWN", "NOT_COMPATIBLE")))
    return {"nodes": list(nodes.values()), "edges": list(edges.values())}


def graph_stats(graph: dict) -> dict:
    from collections import Counter
    return {"nodes": len(graph["nodes"]), "edges": len(graph["edges"]),
            "node_types": dict(Counter(n["node_type"] for n in graph["nodes"])),
            "edge_types": dict(Counter(e["edge_type"] for e in graph["edges"]))}
