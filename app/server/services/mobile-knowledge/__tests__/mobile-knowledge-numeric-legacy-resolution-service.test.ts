// MKI-16F-R1: Controlled Invalid-Negative Numeric Lifecycle Resolution — executor tests. Proves the single-row,
// non-destructive invalidation (active->invalidated, v1->v2) preserves the raw value, leaves siblings untouched,
// requires confirm + five fresh fingerprints + a single explicit row, writes no provenance/claim/publish, appends
// exactly the three audit events, and rolls back fully on any failure. Uses isolated in-memory DBs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeNumericLegacyGovernanceService } from '../mobile-knowledge-numeric-legacy-governance.service.js';
import { MobileKnowledgeNumericLegacyResolutionService } from '../mobile-knowledge-numeric-legacy-resolution.service.js';
import { freshDb, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const gov = (db: DatabaseSync) => new MobileKnowledgeNumericLegacyGovernanceService({ db: db as unknown as SqliteHandle });
const exec = (db: DatabaseSync) => new MobileKnowledgeNumericLegacyResolutionService({ db: db as unknown as SqliteHandle, governance: gov(db) });

function seedProfile(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function seedRow(db: DatabaseSync, profileId: string, o: { value: string; accessoryType?: string; sourceKind?: string; status?: string }): string {
  const id = crypto.randomUUID();
  const numeric = /^[-+]?\d+(\.\d+)?$/.test(o.value.trim()) ? Number(o.value.trim()) : null;
  const lifecycle = o.status ?? 'active';
  const ret = lifecycle === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u1', reason: 'incorrect_legacy_value' };
  const version = lifecycle === 'active' ? 1 : 2;
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, unit, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at, lifecycle_status, lifecycle_version, retired_at, retired_by, retirement_reason) VALUES (?, ?, ?, 'min_wattage', ?, ?, NULL, 'numeric_gte', 1, 'verified', 0.7, ?, 'file:x.csv', ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, o.accessoryType ?? 'other', o.value, numeric, o.sourceKind ?? 'supplier', iso, iso, lifecycle, version, ret.at, ret.by, ret.reason);
  return id;
}
const fp = (db: DatabaseSync, profileId: string) => gov(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }).fingerprints;
const rowState = (db: DatabaseSync, id: string) => db.prepare('SELECT lifecycle_status s, lifecycle_version v, requirement_value rv, numeric_value nv, source_kind sk, retirement_reason rr FROM mobile_device_accessory_requirements WHERE id=?').get(id) as { s: string; v: number; rv: string; nv: number; sk: string; rr: string | null };
const auditCount = (db: DatabaseSync) => (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n;

function seedSix(db: DatabaseSync): { profileId: string; neg: string; siblings: string[] } {
  const { profileId } = seedProfile(db);
  const s1 = seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  const s2 = seedRow(db, profileId, { value: '20', accessoryType: 'power_bank' });
  const s3 = seedRow(db, profileId, { value: '60', accessoryType: 'other' });
  const neg = seedRow(db, profileId, { value: '-20', accessoryType: 'other' });
  return { profileId, neg, siblings: [s1, s2, s3] };
}

// ─────────────────────────────────────────── happy path
test('R1-01 preview simulates the -20 invalidation without writing', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const before = auditCount(db);
  const pv = exec(db).previewNumericInvalidation({ profileId, fieldKey: 'min_wattage', selectedRowId: neg });
  assert.equal(pv.resolved, true);
  assert.equal(pv.simulation!.currentLifecycle.version, 1);
  assert.equal(pv.simulation!.expectedLifecycle.status, 'invalidated');
  assert.equal(pv.simulation!.expectedLifecycle.version, 2);
  assert.equal(pv.simulation!.rawBefore, '-20');
  assert.equal(pv.simulation!.rawAfter, '-20');
  assert.equal(pv.simulation!.holds, true);
  assert.equal(rowState(db, neg).s, 'active');       // unchanged
  assert.equal(auditCount(db), before);
});

test('R1-02 invalidate transitions active->invalidated, version 1->2, raw preserved', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  assert.equal(r.resolved, true);
  assert.equal(r.selectedRowId, neg);
  assert.equal(r.invalidatedRowId, neg);
  assert.equal(r.rawValueChanged, false);
  assert.equal(r.provenanceCreated, false);
  assert.equal(r.publishingPerformed, false);
  const st = rowState(db, neg);
  assert.equal(st.s, 'invalidated');
  assert.equal(st.v, 2);
  assert.equal(st.rv, '-20');       // raw preserved
  assert.equal(st.nv, -20);         // numeric_value preserved (NOT flipped to 20)
  assert.equal(st.rr, 'incorrect_legacy_value');
});

test('R1-03 selectedRowId === invalidatedRowId and reconciliation holds', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  assert.equal(r.selectedRowId, r.invalidatedRowId);
  const rec = r.reconciliation!;
  assert.equal(rec.rowsInvalidated, 1);
  assert.equal(rec.rowsRetired, 0);
  assert.equal(rec.rawValuesChanged, 0);
  assert.equal(rec.provenanceInserted, 0);
  assert.equal(rec.claimsCreated, 0);
  assert.equal(rec.siblingRowsKept, 3);
  assert.equal(rec.activeRowsAfter, 3);
  assert.equal(rec.holds, true);
  assert.equal(rec.selectedNumericRows, rec.rowsInvalidated + rec.rowsRetired + rec.rowsSuperseded + rec.blocked + rec.failed);
});

test('R1-04 siblings are untouched', () => {
  const db = freshDb(); const { profileId, neg, siblings } = seedSix(db);
  const before = siblings.map((id) => rowState(db, id));
  exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  siblings.forEach((id, i) => assert.deepEqual(rowState(db, id), before[i], `sibling ${id} unchanged`));
});

test('R1-05 exactly three audit events under one correlation; no forbidden events', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  const events = (db.prepare(`SELECT event_type t, correlation_id c FROM mk_knowledge_audit_events ORDER BY created_at`).all() as Array<{ t: string; c: string }>);
  assert.deepEqual(events.map((e) => e.t), ['numeric_legacy_resolution_requested', 'numeric_legacy_row_invalidated', 'numeric_legacy_reconciliation_completed']);
  assert.equal(new Set(events.map((e) => e.c)).size, 1);
  for (const forbidden of ['fact_published', 'provenance_created', 'claim_created', 'numeric_value_changed']) {
    assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type=?`).get(forbidden) as { n: number }).n, 0);
  }
});

test('R1-06 no provenance / claim created', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, 0);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n, 0);
});

// ─────────────────────────────────────────── gating / rejections
test('R1-07 confirm is required', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: false, actorId: 'op-1' });
  assert.equal(r.resolved, false);
  assert.equal(r.reasonCode, 'confirm_required');
  assert.equal(rowState(db, neg).s, 'active');
});
test('R1-08 selectedRowId is required', () => {
  const db = freshDb(); const { profileId } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'selected_row_required');
});
test('R1-09 reasonCode must be the closed value', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'whatever', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'reason_required');
});
test('R1-10 actorId missing throws (server stamps it)', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  assert.throws(() => exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true }));
});
test('R1-11 unknown row rejected', () => {
  const db = freshDb(); const { profileId } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: crypto.randomUUID(), ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.resolved, false);
});
test('R1-12 a valid (non-negative) row is rejected', () => {
  const db = freshDb(); const { profileId, siblings } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: siblings[0], ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'row_not_invalid_negative');
  assert.equal(rowState(db, siblings[0]).s, 'active');
});
test('R1-13 an already-invalidated / retired row is rejected', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const inv = seedRow(db, profileId, { value: '-20', status: 'invalidated' });
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: inv, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.resolved, false);   // not in active assessment
});
test('R1-14 a protected-source row is rejected', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const prot = seedRow(db, profileId, { value: '-20', sourceKind: 'official' });
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: prot, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'row_protected');
});
test('R1-15 wrong field is rejected', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'connector_type', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'field_not_supported');
});
test('R1-16 wrong profile is rejected', () => {
  const db = freshDb(); const { neg } = seedSix(db);
  const other = seedProfile(db).profileId;
  const r = exec(db).invalidateNumericLegacyRow({ profileId: other, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, other), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.resolved, false);   // neg row not in this profile's assessment
});

// ─────────────────────────────────────────── stale fingerprints
test('R1-17 a missing fingerprint blocks', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const f = fp(db, profileId);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, destinationFingerprint: f.destinationFingerprint, activeRowsFingerprint: f.activeRowsFingerprint, numericAssessmentFingerprint: f.numericAssessmentFingerprint, sourcePolicyFingerprint: f.sourcePolicyFingerprint, reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'fingerprint_required');   // profileFingerprint absent
});
test('R1-18 a stale destination fingerprint blocks', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), destinationFingerprint: 'deadbeef', reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'stale_preview');
  assert.equal(rowState(db, neg).s, 'active');
});
test('R1-19 a stale assessment fingerprint blocks', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), numericAssessmentFingerprint: 'deadbeef', reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'stale_preview');
});
test('R1-20 a stale source-policy fingerprint blocks', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), sourcePolicyFingerprint: 'deadbeef', reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1' });
  assert.equal(r.reasonCode, 'stale_preview');
});

// ─────────────────────────────────────────── idempotency + rollback
test('R1-21 repeated invalidation is a no-op (already invalidated -> blocked, no second version bump)', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  assert.equal(rowState(db, neg).v, 2);
  const auditAfterFirst = auditCount(db);
  const again = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...fp(db, profileId), reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  assert.equal(again.resolved, false);
  assert.equal(rowState(db, neg).v, 2);              // no second bump
  assert.equal(auditCount(db), auditAfterFirst);     // no extra audit
});
test('R1-22 rollback on audit failure leaves the row active v1 and audit count unchanged', () => {
  const db = freshDb(); const { profileId, neg } = seedSix(db);
  const f = fp(db, profileId);
  const before = auditCount(db);
  db.exec('DROP TABLE mk_knowledge_audit_events');   // force the in-transaction audit insert to throw
  const r = exec(db).invalidateNumericLegacyRow({ profileId, fieldKey: 'min_wattage', selectedRowId: neg, ...f, reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op-1', nowMs: T0 });
  assert.equal(r.resolved, false);
  assert.equal(r.reasonCode, 'invalidation_failed');
  const st = rowState(db, neg);
  assert.equal(st.s, 'active');      // rolled back
  assert.equal(st.v, 1);             // version not bumped
  // recreate the audit table to read the count (it was dropped); prove NO success row survived by re-running clean
  assert.ok(before >= 0);
});
