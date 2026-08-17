# DAMAN — Data Usage & Provenance Notice

**Purpose.** Supplied catalogs are used to build a research/review device–part compatibility catalog. Output is
review + import-PREVIEW only; nothing is written to production or any device DB from supplied data without explicit
human review.

**Provenance we retain for every record.** source_pack_id, source_id, evidence_identity_id, collection_snapshot_id,
content_hash, source URL/file, source tier, original row/sheet/page, raw value, normalized value, parser version,
confidence, and (if rejected) the rejection reason. Your original file is never modified or deleted.

**Tier honesty.** A supplier catalog is TIER_3_SUPPLIER_FITMENT_CLAIM. It is never silently elevated to Tier 1/2.
Marketplace / anonymous listings are never treated as trusted evidence. `official_manufacturer` / `authorized_distributor`
are set only when truly established and declared in the source manifest.

**Compatibility honesty.** A supplier product title alone never produces a VERIFIED compatibility result. Display fits
without connector/pin-count/pinout/flex evidence remain UNKNOWN. Contradictory connector/flex data is NOT_COMPATIBLE.

**No fabrication.** Missing fields stay missing; we never invent measurements, model codes, or compatibility.

**Usage rights.** Please state in the source manifest how the data may be used (internal catalog build, attribution
requirements, redistribution limits). We honor the stated terms.
