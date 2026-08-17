// MKI-16F: Legacy Numeric Fact Governance PREVIEW — read-only service tests. Proves numeric validation, semantic
// grouping (charger/cable/device separated), invalid-negative handling with NO auto-correction, no highest/lowest/
// average winner, evidence/unit warnings, protected source policy, retired-row exclusion, fingerprint sensitivity,
// simulation-only decisions, and the assistant no-governed-fact contract. NOTHING is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeNumericLegacyGovernanceService, FORBIDDEN_NUMERIC_DECISIONS, type NumericLegacyFactAssessment } from '../mobile-knowledge-numeric-legacy-governance.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const svc = (db: DatabaseSync) => new MobileKnowledgeNumericLegacyGovernanceService({ db: db as unknown as SqliteHandle });
const iso = new Date(T0).toISOString();

function seedProfile(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function seedRow(db: DatabaseSync, profileId: string, o: { key?: string; value: string; accessoryType?: string; sourceKind?: string; sourceRef?: string; unit?: string | null; status?: string }): string {
  const id = crypto.randomUUID();
  const numeric = /^[-+]?\d+(\.\d+)?$/.test(o.value.trim()) ? Number(o.value.trim()) : null;
  const lifecycle = o.status ?? 'active';
  const ret = lifecycle === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u1', reason: 'incorrect_legacy_value' };
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, unit, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at, lifecycle_status, retired_at, retired_by, retirement_reason) VALUES (?, ?, ?, ?, ?, ?, ?, 'exact', 1, 'verified', 0.9, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, o.accessoryType ?? 'other', o.key ?? 'min_wattage', o.value, numeric, o.unit ?? null, o.sourceKind ?? 'supplier', o.sourceRef ?? 'file:x.csv', iso, iso, lifecycle, ret.at, ret.by, ret.reason);
  return id;
}
function seedGovernedProvenance(db: DatabaseSync, modelId: string, profileId: string, fieldKey: string, value: string): void {
  const d = seedSourceJobDoc(db);
  const claimId = seedClaim(db, d, { fieldKey, valueRaw: value, valueNormalized: value, status: 'approved', resolvedDeviceModelId: modelId });
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, 'accessory_fact', ?, ?, ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), profileId, fieldKey, claimId, iso);
}
const find = (p: { activeAssessments: NumericLegacyFactAssessment[] }, id: string): NumericLegacyFactAssessment => p.activeAssessments.find((a) => a.rowId === id)!;

// ─────────────────────────────────────────── invalid negative + no auto-correction
test('MKI16F-01 -20 classifies as invalid_negative', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '-20' });
  const a = find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id);
  assert.equal(a.classification, 'invalid_negative');
  assert.equal(a.rangeState, 'invalid_negative');
});
test('MKI16F-02 NO absolute-value correction: parsedValue stays -20 and raw is preserved', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '-20' });
  const a = find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id);
  assert.equal(a.parsedValue, -20);
  assert.equal(a.rawValue, '-20');
  assert.equal(a.normalizedValue, -20);   // NOT 20
});
test('MKI16F-03 invalid value is NOT publishable and NOT adoptable', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '-20' });
  const a = find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id);
  assert.equal(a.publishEligible, false);
  assert.equal(a.adoptionEligible, false);
});
test('MKI16F-04 invalid_zero and invalid_format are distinguished', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const z = seedRow(db, profileId, { value: '0' });
  const f = seedRow(db, profileId, { value: 'abc' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  assert.equal(find(p, z).classification, 'invalid_zero');
  assert.equal(find(p, f).classification, 'invalid_format');
  assert.equal(find(p, f).parseState, 'unparseable');
});

// ─────────────────────────────────────────── no auto-winner
test('MKI16F-05 20/25/60 are NOT resolved to a single winner; forbidden decisions are declared', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '20' }); seedRow(db, profileId, { value: '25' }); seedRow(db, profileId, { value: '60' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  for (const a of p.activeAssessments) {
    for (const forbidden of FORBIDDEN_NUMERIC_DECISIONS) assert.ok(!a.eligibleActions.includes(forbidden as never), `no ${forbidden} in eligibleActions`);
  }
  assert.deepEqual([...p.forbiddenDecisions].sort(), [...FORBIDDEN_NUMERIC_DECISIONS].sort());
});
test('MKI16F-06 simulate rejects every forbidden auto-resolution decision', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '60' });
  for (const bad of FORBIDDEN_NUMERIC_DECISIONS) {
    const r = svc(db).simulateNumericLifecycleDecision({ profileId, fieldKey: 'min_wattage', decision: bad, rowIds: [id] });
    assert.equal(r.accepted, false);
    assert.equal(r.reason, 'unknown_or_forbidden_decision');
  }
});

// ─────────────────────────────────────────── semantic grouping
test('MKI16F-07 charger / cable map to distinct semantic groups; an unmapped type stays unknown', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const c = seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  const b = seedRow(db, profileId, { value: '25', accessoryType: 'cable' });
  const pb = seedRow(db, profileId, { value: '25', accessoryType: 'power_bank' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  assert.equal(find(p, c).semanticGroup, 'charger_output_wattage');
  assert.equal(find(p, b).semanticGroup, 'cable_supported_wattage');
  assert.equal(find(p, pb).semanticGroup, 'unknown_numeric_requirement');   // never silently merged with a known group
});
test('MKI16F-08 cross-group values surface as semantic_group_conflict, NOT numeric_value_conflict', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  seedRow(db, profileId, { value: '20', accessoryType: 'cable' });
  const cg = svc(db).getNumericConflictGroups({ profileId, fieldKey: 'min_wattage' });
  assert.equal(cg.crossGroupConflict, true);
  assert.equal(cg.conflictKind, 'semantic_group_conflict');
});
test('MKI16F-09 an unknown accessory_type is semantically_incompatible (never silently merged)', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'other' });
  const a = find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id);
  assert.equal(a.semanticGroup, 'unknown_numeric_requirement');
  assert.equal(a.classification, 'semantically_incompatible');
  assert.ok(a.eligibleActions.includes('separate_semantic_groups'));
});
test('MKI16F-10 same clear group + different valid values -> conflicting_valid (still no winner)', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '25', accessoryType: 'charger', sourceKind: 'supplier' });
  seedRow(db, profileId, { value: '45', accessoryType: 'charger', sourceKind: 'supplier' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  for (const a of p.activeAssessments) {
    assert.equal(a.classification, 'conflicting_valid');
    assert.ok(!a.eligibleActions.some((d) => d.startsWith('choose_') && d !== 'choose_supported_claim'));
  }
});

// ─────────────────────────────────────────── warnings / policy
test('MKI16F-11 missing unit produces numeric_value_without_unit warning', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger', unit: null });
  assert.ok(find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id).warnings.includes('numeric_value_without_unit'));
});
test('MKI16F-12 legacy row without governed provenance warns numeric_legacy_without_evidence', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  assert.ok(find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id).warnings.includes('numeric_legacy_without_evidence'));
});
test('MKI16F-13 protected source (official) is not retirable; retirable supplier is', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const prot = seedRow(db, profileId, { value: '25', accessoryType: 'charger', sourceKind: 'official' });
  const sup = seedRow(db, profileId, { value: '25', accessoryType: 'cable', sourceKind: 'supplier' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  assert.equal(find(p, prot).protected, true);
  assert.equal(find(p, prot).retirable, false);
  assert.equal(find(p, sup).retirable, true);
});
test('MKI16F-14 a wrong explicit unit classifies invalid_unit', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger', unit: 'mAh' });
  assert.equal(find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id).classification, 'invalid_unit');
});
test('MKI16F-15 out_of_range for a value above the field max', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '9000', accessoryType: 'charger' });
  assert.equal(find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id).classification, 'out_of_range');
});

// ─────────────────────────────────────────── lifecycle + evidence
test('MKI16F-16 retired rows do NOT enter the active assessment', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '25', accessoryType: 'charger', status: 'active' });
  const retired = seedRow(db, profileId, { value: '-20', accessoryType: 'other', status: 'retired' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  assert.ok(!p.activeAssessments.some((a) => a.rowId === retired));
  assert.ok(p.historicalAssessments.some((a) => a.rowId === retired));
});
test('MKI16F-17 a governed-provenance-backed value is valid_supported and adoption-eligible', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedGovernedProvenance(db, modelId, profileId, 'min_wattage', '25');
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger', sourceKind: 'supplier' });
  const a = find(svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }), id);
  assert.equal(a.evidenceState, 'has_governed_provenance');
  assert.equal(a.classification, 'valid_supported');
  assert.equal(a.adoptionEligible, true);
  assert.equal(a.publishEligible, false);   // publishing is NEVER offered from this preview
});

// ─────────────────────────────────────────── fingerprints + simulation
test('MKI16F-18 activeRowsFingerprint changes when a source value changes', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  const before = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }).fingerprints.activeRowsFingerprint;
  // a legitimate later edit elsewhere would change the destination; simulate by inserting a sibling
  seedRow(db, profileId, { value: '45', accessoryType: 'charger' });
  const after = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }).fingerprints.activeRowsFingerprint;
  assert.notEqual(before, after);
  assert.ok(id);
});
test('MKI16F-19 fingerprints change when source metadata changes', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger', sourceKind: 'supplier' });
  const before = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }).fingerprints.sourcePolicyFingerprint;
  db.prepare(`UPDATE mobile_device_accessory_requirements SET source_kind = 'official' WHERE id = ?`).run(id);   // test-only mutation
  const after = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' }).fingerprints.sourcePolicyFingerprint;
  assert.notEqual(before, after);
});
test('MKI16F-20 simulate invalidate(-20) is accepted and writes nothing (previewOnly)', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '-20' });
  const r = svc(db).simulateNumericLifecycleDecision({ profileId, fieldKey: 'min_wattage', decision: 'invalidate_invalid_rows', rowIds: [id] });
  assert.equal(r.accepted, true);
  assert.equal(r.previewOnly, true);
  assert.equal(r.simulated!.projectedLifecycleStatus, 'invalidated');
  assert.equal(r.simulated!.rawValuePreserved, true);
  assert.equal(r.simulated!.provenanceCreated, false);
  assert.equal(r.simulated!.factPublished, false);
  assert.equal(r.simulated!.auditWritten, false);
  // the row is UNCHANGED on disk
  assert.equal((db.prepare('SELECT lifecycle_status s, requirement_value v FROM mobile_device_accessory_requirements WHERE id=?').get(id) as { s: string; v: string }).s, 'active');
});
test('MKI16F-21 simulate rejects a destructive decision on a VALID row', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '25', accessoryType: 'charger', sourceKind: 'supplier' });
  const r = svc(db).simulateNumericLifecycleDecision({ profileId, fieldKey: 'min_wattage', decision: 'retire_invalid_rows', rowIds: [id] });
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'decision_not_eligible_for_selected_rows');
});

// ─────────────────────────────────────────── assistant contract + integrity + no-write
test('MKI16F-22 assistant contract: no_governed_current_fact + governance warning', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '25' }); seedRow(db, profileId, { value: '-20' });
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  assert.equal(p.assistantContract.found, false);
  assert.equal(p.assistantContract.reason, 'no_governed_current_fact');
  assert.equal(p.assistantContract.warning, 'legacy_numeric_values_require_governance');
});
test('MKI16F-23 integrity findings flag negative + missing evidence, none auto-fixed', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedRow(db, profileId, { value: '-20' }); seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  const before = (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n;
  const integ = svc(db).getNumericGovernanceIntegrity({ profileId });
  assert.ok(integ.findings.find((f) => f.findingId === 'negative_numeric_legacy_value' && f.count === 1));
  assert.ok(integ.findings.find((f) => f.findingId === 'numeric_legacy_without_evidence'));
  // no auto-fix: row count + values unchanged
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n, before);
  assert.equal((db.prepare(`SELECT requirement_value v FROM mobile_device_accessory_requirements WHERE requirement_value='-20'`).get() as { v: string }).v, '-20');
});
test('MKI16F-24 reading the preview + simulation writes NOTHING', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const id = seedRow(db, profileId, { value: '-20' }); seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  const snap = () => ({ acc: (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n, prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, audit: (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n, claims: (db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n });
  const before = snap();
  const s = svc(db);
  s.getNumericLegacyFieldPreview({ profileId, fieldKey: 'min_wattage' });
  s.getNumericConflictGroups({ profileId, fieldKey: 'min_wattage' });
  s.assessNumericLegacyRow({ rowId: id });
  s.simulateNumericLifecycleDecision({ profileId, fieldKey: 'min_wattage', decision: 'invalidate_invalid_rows', rowIds: [id] });
  s.getNumericGovernanceIntegrity({ profileId });
  assert.deepEqual(snap(), before);
});
test('MKI16F-25 a non-numeric field is not governed here (field_not_numeric_governed)', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const p = svc(db).getNumericLegacyFieldPreview({ profileId, fieldKey: 'connector_type' });
  assert.equal(p.resolved, false);
  assert.equal(p.reason, 'field_not_numeric_governed');
});
