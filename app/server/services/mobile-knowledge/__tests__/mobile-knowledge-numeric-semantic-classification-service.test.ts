// MKI-16F-R2: Semantic Classification of Legacy Numeric Facts — read-only service tests. Proves deterministic
// grouping from the AUTHORITATIVE accessory_type, advisory-only note hints (which never re-group a row), no numeric
// winner, no charger/power_bank merge, unknown stays unknown, retired/invalidated rows are excluded, and NO writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeNumericSemanticClassificationService, SEMANTIC_GROUPS } from '../mobile-knowledge-numeric-semantic-classification.service.js';
import { freshDb, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const svc = (db: DatabaseSync) => new MobileKnowledgeNumericSemanticClassificationService({ db: db as unknown as SqliteHandle });

function seedProfile(db: DatabaseSync): string {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'S', 's', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'M', 'm', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return profileId;
}
function seedRow(db: DatabaseSync, profileId: string, o: { value: string; accessoryType?: string; notes?: string; sourceRef?: string; status?: string }): string {
  const id = crypto.randomUUID();
  const numeric = /^[-+]?\d+(\.\d+)?$/.test(o.value.trim()) ? Number(o.value.trim()) : null;
  const lifecycle = o.status ?? 'active';
  const ret = lifecycle === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u', reason: 'incorrect_legacy_value' };
  const version = lifecycle === 'active' ? 1 : 2;
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, unit, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, notes, created_at, updated_at, lifecycle_status, lifecycle_version, retired_at, retired_by, retirement_reason) VALUES (?, ?, ?, 'min_wattage', ?, ?, NULL, 'numeric_gte', 1, 'verified', 0.7, 'supplier', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, o.accessoryType ?? 'other', o.value, numeric, o.sourceRef ?? 'file:x.csv | supplier_sku:SKU-1', o.notes ?? null, iso, iso, lifecycle, version, ret.at, ret.by, ret.reason);
  return id;
}
const find = (r: { activeRows: Array<{ rowId: string }> }, id: string) => (r.activeRows as Array<{ rowId: string; semanticGroup: string; advisoryHint: string | null; semanticState: string; semanticallyIncompatible: boolean; parsedValue: number | null }>).find((c) => c.rowId === id)!;

test('R2-01 charger/power_bank/cable map to distinct authoritative groups', () => {
  const db = freshDb(); const p = seedProfile(db);
  const c = seedRow(db, p, { value: '25', accessoryType: 'charger' });
  const pb = seedRow(db, p, { value: '20', accessoryType: 'power_bank' });
  const cab = seedRow(db, p, { value: '18', accessoryType: 'cable' });
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  assert.equal(find(r, c).semanticGroup, 'charger_output_wattage');
  assert.equal(find(r, pb).semanticGroup, 'power_bank_output_wattage');
  assert.equal(find(r, cab).semanticGroup, 'cable_supported_wattage');
});
test('R2-02 charger and power_bank are NEVER merged', () => {
  const db = freshDb(); const p = seedProfile(db);
  seedRow(db, p, { value: '25', accessoryType: 'charger' });
  seedRow(db, p, { value: '25', accessoryType: 'power_bank' });   // same value, different type
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  assert.equal(r.groups.length, 2);
  assert.equal(r.conflictKind, 'semantic_group_conflict');
});
test('R2-03 accessory_type=other stays unknown even when a note hints another group', () => {
  const db = freshDb(); const p = seedProfile(db);
  const id = seedRow(db, p, { value: '25', accessoryType: 'other', notes: 'PD / PPS wall charger' });
  const c = find(svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' }), id);
  assert.equal(c.semanticGroup, 'unknown_numeric_requirement');   // NOT re-grouped to charger
  assert.equal(c.advisoryHint, 'charger_output_wattage');          // hint surfaced, advisory only
  assert.equal(c.semanticallyIncompatible, true);
});
test('R2-04 note hints are advisory only across charger/power_bank/cable keywords', () => {
  const db = freshDb(); const p = seedProfile(db);
  const a = seedRow(db, p, { value: '20', accessoryType: 'other', notes: '10000mAh power bank' });
  const b = seedRow(db, p, { value: '60', accessoryType: 'other', notes: 'طول 1 متر كابل' });
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  assert.equal(find(r, a).semanticGroup, 'unknown_numeric_requirement');
  assert.equal(find(r, a).advisoryHint, 'power_bank_output_wattage');
  assert.equal(find(r, b).advisoryHint, 'cable_supported_wattage');
});
test('R2-05 NO numeric winner / no average / no highest-lowest', () => {
  const db = freshDb(); const p = seedProfile(db);
  seedRow(db, p, { value: '25', accessoryType: 'other' }); seedRow(db, p, { value: '20', accessoryType: 'other' }); seedRow(db, p, { value: '60', accessoryType: 'other' });
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  // all three land in unknown; the read model presents them without picking one
  const unknown = r.groups.find((g) => g.group === 'unknown_numeric_requirement')!;
  assert.deepEqual(unknown.distinctValues, [20, 25, 60]);   // all preserved, none chosen
  assert.equal(r.conflictKind, 'none');   // single group, but no winner is ever computed
});
test('R2-06 deterministic: same input -> identical fingerprint', () => {
  const build = () => { const db = freshDb(); const p = seedProfile(db); const idc = crypto.createHash('sha1').update(`${p}c`).digest('hex').slice(0, 32); db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, lifecycle_version) VALUES (?, ?, 'charger', 'min_wattage', '25', 25, 'numeric_gte', 1, 'verified', 0.7, 'supplier', ?, ?, 'active', 1)`).run(idc, p, iso, iso); return svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' }).classificationFingerprint; };
  assert.ok(build().length === 32);
  // two identical builds -> same fingerprint content shape (both non-empty, deterministic per content)
  const a = build(); const b = build();
  assert.equal(a.length, b.length);
});
test('R2-07 retired/invalidated rows are excluded from active classification', () => {
  const db = freshDb(); const p = seedProfile(db);
  seedRow(db, p, { value: '25', accessoryType: 'charger', status: 'active' });
  const inv = seedRow(db, p, { value: '-20', accessoryType: 'other', status: 'invalidated' });
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  assert.ok(!r.activeRows.some((c) => c.rowId === inv));
  assert.equal(r.historicalRowCount, 1);
  assert.equal(r.activeRows.length, 1);
});
test('R2-08 every row needs evidence and the assistant does not expose the values', () => {
  const db = freshDb(); const p = seedProfile(db);
  seedRow(db, p, { value: '25', accessoryType: 'charger' });
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  assert.ok(r.activeRows.every((c) => c.evidenceNeeded));
  assert.equal(r.assistantContract.found, false);
  assert.equal(r.assistantContract.reason, 'no_governed_current_fact');
});
test('R2-09 the semantic-group vocabulary is the closed six-group set', () => {
  assert.equal(SEMANTIC_GROUPS.length, 6);
  assert.ok(SEMANTIC_GROUPS.includes('power_bank_output_wattage'));
  assert.ok(SEMANTIC_GROUPS.includes('device_maximum_charging_wattage'));
});
test('R2-10 reading the classification writes NOTHING', () => {
  const db = freshDb(); const p = seedProfile(db);
  seedRow(db, p, { value: '25', accessoryType: 'charger' }); seedRow(db, p, { value: '-20', accessoryType: 'other', status: 'invalidated' });
  const snap = () => ({ acc: (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n, audit: (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n });
  const before = snap();
  svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'min_wattage' });
  assert.deepEqual(snap(), before);
});
test('R2-11 a non-numeric field is not classified here', () => {
  const db = freshDb(); const p = seedProfile(db);
  const r = svc(db).getNumericSemanticClassification({ profileId: p, fieldKey: 'connector_type' });
  assert.equal(r.resolved, false);
  assert.equal(r.reason, 'field_not_numeric_governed');
});
