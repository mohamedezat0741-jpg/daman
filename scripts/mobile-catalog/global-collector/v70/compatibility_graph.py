"""V7.0 compatibility graph — build independent compatibility edges from parts + resolved device targets, running the
right engine per part category, attaching evidence + confidence, and never fabricating a relation.

Each edge is one (part -> target_device) relation with full score breakdown, hard-constraint results, evidence, and
confidence. Ambiguous device matches never create edges.
"""
from __future__ import annotations

import hashlib

from v70 import device_geometry as DG
from v70 import device_matcher as DM
from v70 import case_compatibility_engine as CASE
from v70 import protector_compatibility_engine as PROT
from v70 import display_module_compatibility_engine as DISP
from v70 import confidence_engine as CONF
from v70 import evidence_engine as EV
from v70 import physical_schema as PS
from v70 import workshop_verification as WS


def edge_id(part_id: str, device_id: str, ctype: str) -> str:
    return "edge:" + hashlib.sha1(f"{part_id}|{device_id}|{ctype}".encode("utf-8")).hexdigest()[:16]


def _pn_match(part: dict, device: dict) -> bool:
    pn = str(part.get("manufacturer_part_number", "")).strip().lower()
    if not pn:
        return False
    dev_pns = {str(x).strip().lower() for x in (device.get("manufacturer_part_numbers") or []) + (device.get("model_codes") or [])}
    return pn in dev_pns


def _evidence_for(part: dict, device: dict, workshops: list) -> tuple:
    """Return (evidence_list, flags) for a (part, device) pair."""
    ev = []
    if part.get("source_tier"):
        # a supplier/repair/manufacturer feed asserting this claim
        ev.append({"tier": part["source_tier"], "source_id": part.get("source_id", part.get("supplier_id", "")), "kind": "fitment_claim"})
    ws_success = False
    for w in workshops:
        ev.append({"tier": EV.TIER_4, "source_id": w.get("workshop_id", ""), "kind": "workshop", "status": w.get("status")})
        if WS.is_success(w.get("status", "")):
            ws_success = True
    flags = {
        "part_number_match": _pn_match(part, device),
        "service_manual_equiv": part.get("source_tier") == EV.TIER_1,
        "supplier_cross_ref": len({e["source_id"] for e in ev if e["tier"] == EV.TIER_3}) >= 2,
        "workshop_success": ws_success,
    }
    return ev, flags


def build_edges(parts: list, device_index: dict, geometry: dict, workshop_by_pair: dict, th: dict,
                created_at: str) -> dict:
    """Returns {edges, resolutions, ambiguous, unmatched}. `geometry` maps device_id -> {values...}."""
    edges, resolutions, ambiguous, unmatched = [], [], [], []
    dev_by_id = {DG.device_id(d): d for d in device_index["by_key"].values()}

    for part in parts:
        cat = part.get("part_category", "OTHER")
        # claimed model strings self-identify the phone brand (e.g. "Galaxy A15"); the PART manufacturer is NOT the
        # phone brand (esp. aftermarket parts), so it must never be forced as the resolution hint.
        match = DM.match_claims(part.get("claimed_compatible_models", []), device_index, "")
        resolutions += [{**r, "part_id": part["part_id"]} for r in match["resolutions"]]
        ambiguous += [{**a, "part_id": part["part_id"]} for a in match["ambiguous"]]
        unmatched += [{**u, "part_id": part["part_id"]} for u in match["unmatched"]]

        for device in match["matched"]:
            did = DG.device_id(device)
            geo = geometry.get(did, {}).get("values", {})
            geo = {**device, **geo}                     # identity + measured geometry
            workshops = workshop_by_pair.get((part["part_id"], did), [])
            pgeo = {**part, **part.get("geometry", {})}

            if cat == "CASE":
                res = CASE.evaluate(geo, pgeo, th)
            elif cat == "PROTECTOR":
                res = PROT.evaluate(geo, pgeo, th)
            elif cat == "DISPLAY":
                ev_list, flags = _evidence_for(part, device, workshops)
                flags["technically_probable"] = False
                res = DISP.evaluate(geo, pgeo, flags, th)
                # technically-probable only when all critical present + matched (no unknowns/blockers) w/o strong evidence
                if res["compatibility_level"] == "UNKNOWN" and not res["unknown_critical_fields"] and not res["hard_constraint_failures"]:
                    flags["technically_probable"] = True
                    res = DISP.evaluate(geo, pgeo, flags, th)
            else:
                continue

            ev_list, flags = _evidence_for(part, device, workshops)
            geom_match = bool(res.get("physical_fit_score") and res["physical_fit_score"] >= th["score"]["likely_min"]) or flags["part_number_match"]
            missing_critical = bool(res.get("unknown_critical_fields"))
            visual_only = (cat in ("CASE", "PROTECTOR") and not ev_list and (res.get("cosmetic_fit_score") or 0) < 0.5)
            confidence = CONF.assess(evidence=ev_list, level=res["compatibility_level"], geometry_match=geom_match,
                                     missing_critical=missing_critical, visual_only=visual_only)
            ws_status = workshops[-1]["status"] if workshops else ""

            edges.append({
                "compatibility_edge_id": edge_id(part["part_id"], did, res["compatibility_type"]),
                "part_id": part["part_id"], "part_type": part.get("part_type"),
                "source_device_id": "", "target_device_id": did,
                "brand": device["brand"], "commercial_model": device["commercial_model"],
                "compatibility_type": res["compatibility_type"], "compatibility_level": res["compatibility_level"],
                "protector_class": res.get("protector_class"), "display_evidence_level": res.get("display_evidence_level"),
                "physical_fit_score": res["physical_fit_score"], "functional_fit_score": res["functional_fit_score"],
                "cosmetic_fit_score": res["cosmetic_fit_score"], "overall_fit_score": res["overall_fit_score"],
                "hard_constraints_passed": res["hard_constraints_passed"],
                "hard_constraint_failures": res["hard_constraint_failures"],
                "unknown_critical_fields": res.get("unknown_critical_fields", []),
                "required_modification": res["required_modification"], "known_limitations": res["known_limitations"],
                "evidence_sources": ev_list, "strongest_evidence_tier": EV.strongest_tier([e["tier"] for e in ev_list]),
                "confidence": confidence, "supplier_claimed": bool(part.get("source_tier") == EV.TIER_3),
                "verification_status": ws_status or "UNVERIFIED", "verified_by": (workshops[-1].get("workshop_id") if workshops else ""),
                "verified_at": (workshops[-1].get("verification_date") if workshops else ""),
                "created_at": created_at, "updated_at": created_at,
            })

    return {"edges": edges, "resolutions": resolutions, "ambiguous": ambiguous, "unmatched": unmatched}
