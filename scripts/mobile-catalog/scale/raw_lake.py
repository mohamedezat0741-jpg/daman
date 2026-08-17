"""Workstream B — append-only raw evidence lake with THREE deterministic identifiers (SCALE-01B).

content_hash            : normalized VISIBLE CONTENT only (raw_title / raw_text / raw_fields). Excludes source URL,
                          collection timestamp, HTTP headers, run id.
evidence_identity_id    : the PERSISTENT identity of the source document/page/row (source_id + canonicalized
                          source_url or source_file + record_type + row identity). Excludes collected_at,
                          content_hash, transient HTTP metadata, collection_run_id.
collection_snapshot_id  : ONE observed collection state (evidence_identity_id + content_hash + normalized HTTP meta:
                          ETag / Last-Modified / status). Collection timestamp is included ONLY when snapshot-history
                          retention is explicitly enabled.

Default append dedup is by collection_snapshot_id, so recollecting the SAME identity with UNCHANGED content on a
different date is an UNCHANGED RECOLLECTION (not a new persisted instance). Changed content -> new snapshot. Different
identities may share one content_hash. Partitioned, resumable, quarantine, streaming. Never writes Dev DB.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from urllib.parse import urlsplit, urlunsplit

RAW_ROOT = os.path.join("data", "mobile-catalog-raw")
_CHASH_INDEX = "_content_hash_index.txt"
_EID_INDEX = "_evidence_identity_index.txt"
_SNAP_INDEX = "_collection_snapshot_index.txt"
_LATEST = "_latest_content_by_identity.json"          # evidence_identity_id -> latest content_hash
_OWNERS = "_content_owners.json"                      # content_hash -> [evidence_identity_id] (for shared-content metric)
_QUARANTINE = "_quarantine"


# ---------------- identifiers ----------------
def content_hash(raw_title: str, raw_text: str, raw_fields) -> str:
    blob = json.dumps({"t": raw_title or "", "x": raw_text or "", "f": raw_fields or {}}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def canonicalize_url(url: str) -> str:
    s = urlsplit((url or "").strip())
    if not s.scheme:
        return (url or "").strip()
    return urlunsplit((s.scheme.lower(), s.netloc.lower(), (s.path.rstrip("/") or "/"), s.query, ""))  # drop fragment


def _natural_row_key(raw_fields: dict) -> str:
    """A content-independent row key for spreadsheet/file rows, used only when the caller supplies no row_identity."""
    f = raw_fields or {}
    for k in ("part_id", "supplier_part_number", "model_code", "row_id"):
        if f.get(k):
            return str(f[k])
    b, m = f.get("brand"), (f.get("commercial_model") or f.get("model"))
    return f"{b}|{m}" if (b or m) else ""


def _identity_base(source_url: str, source_file: str, raw_fields: dict, row_identity: str) -> str:
    url = (source_url or "").strip()
    if url and re.match(r"^https?://", url, re.I):
        base, row = canonicalize_url(url), (row_identity or "")     # a web page's identity is its URL
    else:
        base = "file://" + (source_file or url or "")
        row = row_identity or _natural_row_key(raw_fields)          # a file row's identity needs a row key
    return base + (("#row=" + str(row)) if row else "")


def evidence_identity_id(source_id: str, source_url: str, source_file: str, record_type: str,
                         row_identity: str = "", raw_fields: dict = None) -> str:
    base = _identity_base(source_url, source_file, raw_fields or {}, row_identity)
    blob = json.dumps({"source_id": source_id or "", "identity": base, "record_type": record_type or ""},
                      sort_keys=True, ensure_ascii=False)
    return "eid:" + hashlib.sha256(blob.encode("utf-8")).hexdigest()[:24]


def collection_snapshot_id(eid: str, chash: str, http_meta: dict = None, collected_at: str = None,
                           snapshot_history: bool = False) -> str:
    m = http_meta or {}
    meta = {"etag": str(m.get("etag", "")), "last_modified": str(m.get("last_modified", "")), "status": str(m.get("status", ""))}
    parts = {"eid": eid, "content_hash": chash, "http": meta}
    if snapshot_history and collected_at:
        parts["collected_at"] = collected_at
    return "snap:" + hashlib.sha256(json.dumps(parts, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()[:24]


def raw_record_id(snapshot_id: str) -> str:
    return "raw:" + hashlib.sha1(snapshot_id.encode()).hexdigest()[:20]


# ---------------- back-compat (SCALE-01A) ----------------
def evidence_instance_id(source_id, source_url, source_file, record_type, collected_at, chash):
    """DEPRECATED (SCALE-01A). Retained for backward-compat determinism tests; superseded by the identity/snapshot
    split. Includes collected_at (its known flaw)."""
    blob = json.dumps({"source_id": source_id or "", "source_identity": (source_url or source_file or ""),
                       "record_type": record_type or "", "collected_at": collected_at or "", "content_hash": chash},
                      sort_keys=True, ensure_ascii=False)
    return "evi:" + hashlib.sha256(blob.encode("utf-8")).hexdigest()[:24]


# ---------------- index paths + loaders ----------------
def _p(source_id, name, root):
    return os.path.join(root, source_id, name)


def _chash_index_path(source_id, root=RAW_ROOT):
    return _p(source_id, _CHASH_INDEX, root)


def _eid_index_path(source_id, root=RAW_ROOT):
    return _p(source_id, _EID_INDEX, root)


def _snap_index_path(source_id, root=RAW_ROOT):
    return _p(source_id, _SNAP_INDEX, root)


def _einst_index_path(source_id, root=RAW_ROOT):        # back-compat alias -> snapshot index
    return _snap_index_path(source_id, root)


def _load_set(path):
    if not os.path.exists(path):
        return set()
    with open(path, encoding="utf-8") as f:
        return {l.strip() for l in f if l.strip()}


def _load_json(path, default):
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return default
    return default


def load_seen_content_hashes(source_id, root=RAW_ROOT):
    return _load_set(_chash_index_path(source_id, root))


def load_seen_snapshots(source_id, root=RAW_ROOT):
    """Snapshot dedup index; rebuilt from records if absent (migration compat for a pre-01B lake)."""
    p = _snap_index_path(source_id, root)
    if os.path.exists(p):
        return _load_set(p)
    return {r["collection_snapshot_id"] for r in _rebuild(source_id, root)["records"]}


# back-compat names
def load_seen_hashes(source_id, root=RAW_ROOT):
    return load_seen_content_hashes(source_id, root)


def load_seen_evidence_instances(source_id, root=RAW_ROOT):
    return load_seen_snapshots(source_id, root)


# ---------------- write ----------------
def _partition(source_id, collected_at, record_type, root):
    y, m, d = (collected_at[:4] or "0000"), (collected_at[5:7] or "00"), (collected_at[8:10] or "00")
    return os.path.join(root, source_id, y, m, d, record_type)


def write_records(source_id, source_tier, records, parser_version, run_id, root=RAW_ROOT, snapshot_history=False):
    """Append raw snapshots (deduped by collection_snapshot_id). Returns the SCALE-01B metric set (+ back-compat keys)."""
    seen_content = load_seen_content_hashes(source_id, root)
    seen_eid = _load_set(_eid_index_path(source_id, root))
    seen_snap = load_seen_snapshots(source_id, root)
    latest = _load_json(_p(source_id, _LATEST, root), {})
    owners = _load_json(_p(source_id, _OWNERS, root), {})
    written = quarantined = dup_snapshot = dup_content = unchanged_recol = changed_recol = 0
    new_content, new_eid, new_snap = [], [], []
    buckets = {}
    for r in records:
        chash = content_hash(r.get("raw_title"), r.get("raw_text"), r.get("raw_fields"))
        url, sfile, rtype = r.get("source_url", ""), r.get("source_file", ""), r.get("record_type", "UNKNOWN")
        collected_at = r.get("collected_at", "")
        eid = evidence_identity_id(source_id, url, sfile, rtype, r.get("row_identity", ""), r.get("raw_fields"))
        snap = collection_snapshot_id(eid, chash, r.get("http_meta"), collected_at, snapshot_history)
        if eid in seen_eid and eid in latest:            # recollection of a known identity
            if latest[eid] == chash:
                unchanged_recol += 1
            else:
                changed_recol += 1
        if snap in seen_snap:                            # exact same observed snapshot -> dedup
            dup_snapshot += 1
            continue
        seen_snap.add(snap); new_snap.append(snap)
        if chash in seen_content:
            dup_content += 1
        else:
            seen_content.add(chash); new_content.append(chash)
        if eid not in seen_eid:
            seen_eid.add(eid); new_eid.append(eid)
        latest[eid] = chash
        owners.setdefault(chash, [])
        if eid not in owners[chash]:
            owners[chash].append(eid)
        rec = {
            "raw_record_id": raw_record_id(snap), "content_hash": chash, "evidence_identity_id": eid,
            "collection_snapshot_id": snap, "evidence_instance_id": snap,   # back-compat field == snapshot
            "source_id": source_id, "source_url": url, "source_file": sfile, "source_tier": source_tier,
            "collected_at": collected_at, "row_identity": str(r.get("row_identity", "")),
            "raw_title": r.get("raw_title", ""), "raw_text": (r.get("raw_text", "") or "")[:20000],
            "raw_fields": r.get("raw_fields", {}), "parser_version": parser_version, "collection_run_id": run_id,
            "http_meta": r.get("http_meta", {}), "parse_status": r.get("parse_status", "OK"),
            "parse_errors": r.get("parse_errors", []), "record_type": rtype,
        }
        if rec["parse_status"] != "OK":
            part = os.path.join(root, source_id, _QUARANTINE, rtype); quarantined += 1
        else:
            part = _partition(source_id, collected_at, rtype, root); written += 1
        buckets.setdefault(part, []).append(json.dumps(rec, ensure_ascii=False))
    for part, lines in buckets.items():
        os.makedirs(part, exist_ok=True)
        with open(os.path.join(part, "records.jsonl"), "a", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
    os.makedirs(os.path.join(root, source_id), exist_ok=True)
    for lst, path in ((new_content, _chash_index_path(source_id, root)), (new_eid, _eid_index_path(source_id, root)),
                      (new_snap, _snap_index_path(source_id, root))):
        if lst:
            with open(path, "a", encoding="utf-8") as f:
                f.write("".join(x + "\n" for x in lst))
    if new_snap:
        with open(_p(source_id, _LATEST, root), "w", encoding="utf-8") as f:
            json.dump(latest, f, ensure_ascii=False)
        with open(_p(source_id, _OWNERS, root), "w", encoding="utf-8") as f:
            json.dump(owners, f, ensure_ascii=False)
    shared = sum(1 for v in owners.values() if len(v) > 1)
    return {
        "source_id": source_id, "written": written, "quarantined": quarantined,
        "unique_content_count": len(seen_content), "unique_evidence_identity_count": len(seen_eid),
        "unique_snapshot_count": len(seen_snap), "duplicate_snapshot_count": dup_snapshot,
        "unchanged_recollection_count": unchanged_recol, "changed_content_recollection_count": changed_recol,
        "distinct_sources_sharing_content_count": shared,
        # back-compat (SCALE-01A)
        "deduped": dup_snapshot, "duplicate_content_count": dup_content,
        "duplicate_evidence_instance_count": dup_snapshot, "unique_evidence_instance_count": len(seen_snap),
    }


# ---------------- streaming + counts ----------------
def stream_records(root=RAW_ROOT, source_id=None, record_type=None):
    base = os.path.join(root, source_id) if source_id else root
    if not os.path.isdir(base):
        return
    for dirpath, _dirs, files in os.walk(base):
        if _QUARANTINE in dirpath:
            continue
        for fn in files:
            if fn != "records.jsonl":
                continue
            for line in open(os.path.join(dirpath, fn), encoding="utf-8"):
                if not line.strip():
                    continue
                rec = json.loads(line)
                if record_type and rec.get("record_type") != record_type:
                    continue
                yield rec


def counts(root=RAW_ROOT):
    total, by_type = 0, {}
    for rec in stream_records(root):
        total += 1
        by_type[rec.get("record_type", "UNKNOWN")] = by_type.get(rec.get("record_type", "UNKNOWN"), 0) + 1
    return {"total": total, "by_record_type": by_type}


# ---------------- verify (corruption -> nonzero) + migration ----------------
def _rebuild(source_id, root):
    """Recompute the three IDs from existing records and detect timestamp-only duplicate snapshots. Pure (no writes)."""
    content, eids, snaps, owners, latest = set(), set(), {}, {}, {}
    timestamp_dupe_groups, redundant = {}, []
    recs = []
    for rec in stream_records(root, source_id):
        chash = rec.get("content_hash") or content_hash(rec.get("raw_title"), rec.get("raw_text"), rec.get("raw_fields"))
        eid = evidence_identity_id(source_id, rec.get("source_url", ""), rec.get("source_file", ""),
                                   rec.get("record_type", "UNKNOWN"), rec.get("row_identity", ""), rec.get("raw_fields"))
        snap = collection_snapshot_id(eid, chash, rec.get("http_meta"), rec.get("collected_at"), snapshot_history=False)
        content.add(chash); eids.add(eid)
        gkey = (eid, chash, json.dumps(rec.get("http_meta") or {}, sort_keys=True))
        timestamp_dupe_groups.setdefault(gkey, []).append({"raw_record_id": rec.get("raw_record_id"), "collected_at": rec.get("collected_at")})
        if snap in snaps:
            redundant.append({"raw_record_id": rec.get("raw_record_id"), "collection_snapshot_id": snap,
                              "reason": "timestamp_only_duplicate" if snap in snaps else "duplicate"})
        else:
            snaps[snap] = rec.get("raw_record_id")
        owners.setdefault(chash, set()).add(eid)
        latest[eid] = chash
        recs.append({**rec, "content_hash": chash, "evidence_identity_id": eid, "collection_snapshot_id": snap})
    ts_dupes = {"|".join(k) if isinstance(k, tuple) else k: v for k, v in timestamp_dupe_groups.items() if len({x["collected_at"] for x in v}) > 1}
    return {"records": recs, "content": content, "eids": eids, "snaps": set(snaps), "owners": owners,
            "latest": latest, "redundant": redundant, "timestamp_dupe_groups": ts_dupes}


def verify_indexes(source_id, root=RAW_ROOT) -> list:
    """Return a list of corruption problems (empty == healthy). Callers must exit nonzero if non-empty."""
    problems = []
    content = load_seen_content_hashes(source_id, root)
    eids = _load_set(_eid_index_path(source_id, root))
    snaps = _load_set(_snap_index_path(source_id, root))
    latest = _load_json(_p(source_id, _LATEST, root), {})
    if os.path.exists(_snap_index_path(source_id, root)):
        for identity, chash in latest.items():
            if chash not in content:
                problems.append(f"latest_content_not_in_content_index:{identity}")
            if identity not in eids:
                problems.append(f"latest_identity_not_in_identity_index:{identity}")
        if snaps and not (content and eids):
            problems.append("snapshots_without_base_indexes")
    return problems


def migrate(source_id, root=RAW_ROOT) -> dict:
    """Deterministically rebuild the four indexes from existing records; mark (never delete) redundant historical
    timestamp-only instances; produce a migration report. Idempotent."""
    rb = _rebuild(source_id, root)
    base = os.path.join(root, source_id)
    os.makedirs(base, exist_ok=True)
    with open(_chash_index_path(source_id, root), "w", encoding="utf-8") as f:
        f.write("".join(h + "\n" for h in sorted(rb["content"])))
    with open(_eid_index_path(source_id, root), "w", encoding="utf-8") as f:
        f.write("".join(e + "\n" for e in sorted(rb["eids"])))
    with open(_snap_index_path(source_id, root), "w", encoding="utf-8") as f:
        f.write("".join(s + "\n" for s in sorted(rb["snaps"])))
    with open(_p(source_id, _LATEST, root), "w", encoding="utf-8") as f:
        json.dump(rb["latest"], f, ensure_ascii=False, sort_keys=True)
    with open(_p(source_id, _OWNERS, root), "w", encoding="utf-8") as f:
        json.dump({k: sorted(v) for k, v in rb["owners"].items()}, f, ensure_ascii=False, sort_keys=True)
    report = {
        "source_id": source_id, "records_scanned": len(rb["records"]),
        "unique_content_count": len(rb["content"]), "unique_evidence_identity_count": len(rb["eids"]),
        "unique_snapshot_count": len(rb["snaps"]),
        "timestamp_only_duplicate_groups": len(rb["timestamp_dupe_groups"]),
        "redundant_historical_instances": rb["redundant"], "distinct_urls_merged": 0,
        "distinct_sources_sharing_content_count": sum(1 for v in rb["owners"].values() if len(v) > 1),
    }
    return report
