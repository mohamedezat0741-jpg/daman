// MKI-16I: Unified Knowledge Conflict Center — aggregation/grouping/filter/pagination/preview-routing tests.
// Proves conflicts from the existing read sources map correctly, ambiguous numeric rows are preserved as distinct
// children (never merged into one fact), invalidated rows are historical (not active), conflictId is deterministic,
// executionEligible is always false, previews route to the ORIGINAL services, and NOTHING is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeConflictCenterService, CONFLICT_FAMILIES, CONFLICT_SEVERITIES } from '../mobile-knowledge-conflict-center.service.js';
import { MobileKnowledgeEvidenceRequestService } from '../mobile-knowledge-evidence-request.service.js';
import { freshDb, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const svc = (db: DatabaseSync) => new MobileKnowledgeConflictCenterService({ db: db as unknown as SqliteHandle });

function seedProfile(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'S', 's', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'M', 'm', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function seedRow(db: DatabaseSync, profileId: string, o: { value: string; accessoryType?: string; status?: string }): string {
  const id = crypto.randomUUID(); const numeric = /^[-+]?\d+(\.\d+)?$/.test(o.value.trim()) ? Number(o.value.trim()) : null;
  const lifecycle = o.status ?? 'active'; const ret = lifecycle === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u', reason: 'incorrect_legacy_value' };
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at, lifecycle_status, lifecycle_version, retired_at, retired_by, retirement_reason) VALUES (?, ?, ?, 'min_wattage', ?, ?, 'numeric_gte', 1, 'verified', 0.7, 'supplier', 'file:x.csv', ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, o.accessoryType ?? 'other', o.value, numeric, iso, iso, lifecycle, lifecycle === 'active' ? 1 : 2, ret.at, ret.by, ret.reason);
  return id;
}
// mirror the live proof device: 5 active (25 charger, 20 power_bank, 25/20/60 other) + 1 invalidated -20
function seedLegacyScene(db: DatabaseSync): string {
  const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  seedRow(db, profileId, { value: '20', accessoryType: 'power_bank' });
  seedRow(db, profileId, { value: '25', accessoryType: 'other' });
  seedRow(db, profileId, { value: '20', accessoryType: 'other' });
  seedRow(db, profileId, { value: '60', accessoryType: 'other' });
  seedRow(db, profileId, { value: '-20', accessoryType: 'other', status: 'invalidated' });
  return profileId;
}

test('16I-01 closed vocabularies', () => {
  assert.equal(CONFLICT_FAMILIES.length, 8); assert.equal(CONFLICT_SEVERITIES.length, 4);
});
test('16I-02 semantic ambiguity aggregates a parent + 3 distinct children (never merged)', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const list = svc(db).listUnifiedConflicts({ profileId, sort: 'severity' });
  const parent = list.conflicts.find((c) => c.conflictType === 'semantic_group_conflict');
  const children = list.conflicts.filter((c) => c.conflictType === 'numeric_value_conflict');
  assert.ok(parent); assert.equal(parent!.childConflictIds.length, 3);
  assert.equal(children.length, 3);
  assert.ok(children.every((c) => c.parentConflictId === parent!.conflictId));
  assert.deepEqual(children.map((c) => c.competingValues[0]).sort(), ['20', '25', '60']);   // 3 unknown rows preserved
});
test('16I-03 invalidated -20 is historical informational (NOT an active conflict)', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const inv = svc(db).listUnifiedConflicts({ profileId }).conflicts.find((c) => c.conflictType === 'invalid_numeric_legacy');
  assert.ok(inv); assert.equal(inv!.status, 'historical'); assert.equal(inv!.severity, 'informational'); assert.equal(inv!.conflictFamily, 'lifecycle');
});
test('16I-04 no governed current fact => blocked assistant_visibility conflict', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const c = svc(db).listUnifiedConflicts({ profileId }).conflicts.find((x) => x.conflictType === 'no_governed_current_fact');
  assert.ok(c); assert.equal(c!.severity, 'blocked'); assert.equal(c!.conflictFamily, 'assistant_visibility');
});
test('16I-05 open evidence requests map to evidence_request_open with the right decisions', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const rowId = (db.prepare(`SELECT id FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id=? AND requirement_value='25' AND accessory_type='charger'`).get(profileId) as { id: string }).id;
  new MobileKnowledgeEvidenceRequestService({ db: db as unknown as SqliteHandle }).createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [rowId], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T0', confirm: true, actorId: 'op' });
  const c = svc(db).listUnifiedConflicts({ profileId }).conflicts.find((x) => x.conflictType === 'evidence_request_open');
  assert.ok(c); assert.equal(c!.conflictFamily, 'evidence'); assert.deepEqual(c!.allowedDecisions, ['attach_source', 'attach_document', 'defer', 'cancel_request']);
});
test('16I-06 every conflict is executionEligible=false and requires human approval', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  for (const c of svc(db).listUnifiedConflicts({ profileId }).conflicts) { assert.equal(c.executionEligible, false); assert.equal(c.requiresHumanApproval, true); }
});
test('16I-07 conflictId is deterministic across calls', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const a = svc(db).listUnifiedConflicts({ profileId }).conflicts.map((c) => c.conflictId);
  const b = svc(db).listUnifiedConflicts({ profileId }).conflicts.map((c) => c.conflictId);
  assert.deepEqual(a, b); assert.equal(new Set(a).size, a.length);   // unique + stable
});
test('16I-08 filters: family, severity, status', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db); const s = svc(db);
  assert.ok(s.listUnifiedConflicts({ profileId, conflictFamily: 'numeric' }).conflicts.every((c) => c.conflictFamily === 'numeric'));
  assert.ok(s.listUnifiedConflicts({ profileId, severity: 'informational' }).conflicts.every((c) => c.severity === 'informational'));
  assert.ok(s.listUnifiedConflicts({ profileId, status: 'historical' }).conflicts.every((c) => c.status === 'historical'));
});
test('16I-09 pagination is bounded and stable', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db); const s = svc(db);
  const p1 = s.listUnifiedConflicts({ profileId, limit: 2, offset: 0, sort: 'conflictType' });
  const p2 = s.listUnifiedConflicts({ profileId, limit: 2, offset: 2, sort: 'conflictType' });
  assert.equal(p1.conflicts.length, 2); assert.ok(p1.total >= 4);
  assert.notDeepEqual(p1.conflicts.map((c) => c.conflictId), p2.conflicts.map((c) => c.conflictId));
});
test('16I-10 invalid sort is rejected (no generic orderBy)', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  assert.throws(() => svc(db).listUnifiedConflicts({ profileId, sort: 'evil; DROP TABLE' }));
});
test('16I-11 preview routing goes to the ORIGINAL read services; execution never eligible', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db); const s = svc(db);
  const sem = s.listUnifiedConflicts({ profileId }).conflicts.find((c) => c.conflictType === 'semantic_group_conflict')!;
  const r = s.getConflictPreviewRoute({ conflictId: sem.conflictId, profileId });
  assert.equal(r.previewRoute, 'mobileKnowledge:getNumericSemanticClassification');
  assert.equal(r.executionEligible, false);
  const inv = s.listUnifiedConflicts({ profileId }).conflicts.find((c) => c.conflictType === 'invalid_numeric_legacy')!;
  assert.equal(s.getConflictPreviewRoute({ conflictId: inv.conflictId, profileId }).previewRoute, 'mobileKnowledge:getNumericLegacyFieldPreview');
});
test('16I-12 summary + counts are computed (not invented) and consistent with the list', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db); const s = svc(db);
  const list = s.listUnifiedConflicts({ profileId, limit: 200 });
  const sum = s.getConflictSummary({ profileId });
  assert.equal(sum.total, list.total);
  assert.equal(sum.informational, list.conflicts.filter((c) => c.severity === 'informational').length);
  const counts = s.getConflictCounts({ profileId });
  assert.equal(Object.values(counts.byFamily).reduce((a, b) => a + b, 0), list.total);
});
test('16I-13 aggregation writes NOTHING', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const snap = () => ({ acc: (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n, prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, audit: (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n, ev: (db.prepare('SELECT COUNT(*) n FROM mk_evidence_requests').get() as { n: number }).n });
  const before = snap(); const s = svc(db);
  s.listUnifiedConflicts({ profileId }); s.getConflictSummary({ profileId }); s.getConflictCounts({ profileId }); s.getConflictTimeline({ profileId });
  assert.deepEqual(snap(), before);
});
test('16I-14 charger and power_bank are NOT emitted as numeric_value_conflict children', () => {
  const db = freshDb(); const profileId = seedLegacyScene(db);
  const children = svc(db).listUnifiedConflicts({ profileId }).conflicts.filter((c) => c.conflictType === 'numeric_value_conflict');
  // only the 3 unknown rows (25/20/60) are children — clear-group rows (charger/power_bank) are not
  assert.equal(children.length, 3);
});
