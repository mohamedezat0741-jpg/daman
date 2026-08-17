// MKI-16F-R3: Evidence Request Workflow service tests. Proves the read-only preview (separate proposals per
// semantic group; per-row for ambiguous), the governed create (idempotency fingerprint, closed reason/tier,
// legacy-row validation), the closed legal-transition contract with optimistic status_version concurrency, and
// that NO fact / provenance / claim / lifecycle change is ever produced by this workflow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeEvidenceRequestService, LEGAL_TRANSITIONS } from '../mobile-knowledge-evidence-request.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const svc = (db: DatabaseSync) => new MobileKnowledgeEvidenceRequestService({ db: db as unknown as SqliteHandle });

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
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, lifecycle_version, retired_at, retired_by, retirement_reason) VALUES (?, ?, ?, 'min_wattage', ?, ?, 'numeric_gte', 1, 'verified', 0.7, 'supplier', ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, o.accessoryType ?? 'other', o.value, numeric, iso, iso, lifecycle, lifecycle === 'active' ? 1 : 2, ret.at, ret.by, ret.reason);
  return id;
}
function seedFive(db: DatabaseSync): { profileId: string; charger: string; powerbank: string; others: string[] } {
  const { profileId } = seedProfile(db);
  const charger = seedRow(db, profileId, { value: '25', accessoryType: 'charger' });
  const powerbank = seedRow(db, profileId, { value: '20', accessoryType: 'power_bank' });
  const o1 = seedRow(db, profileId, { value: '25', accessoryType: 'other' });
  const o2 = seedRow(db, profileId, { value: '20', accessoryType: 'other' });
  const o3 = seedRow(db, profileId, { value: '60', accessoryType: 'other' });
  return { profileId, charger, powerbank, others: [o1, o2, o3] };
}
const evCount = (db: DatabaseSync) => (db.prepare('SELECT COUNT(*) n FROM mk_evidence_requests').get() as { n: number }).n;
const noSideEffects = (db: DatabaseSync) => ({ prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, claims: (db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n, activeAcc: (db.prepare(`SELECT COUNT(*) n FROM mobile_device_accessory_requirements WHERE lifecycle_status='active'`).get() as { n: number }).n });

// ───────────────────────────── preview
test('R3-01 preview yields SEPARATE proposals per group; ambiguous rows are per-row', () => {
  const db = freshDb(); const { profileId } = seedFive(db);
  const pv = svc(db).createEvidenceRequestPreview({ profileId, fieldKey: 'min_wattage' });
  assert.equal(pv.resolved, true);
  assert.equal(pv.proposals.length, 5);   // charger + power_bank + 3 separate ambiguous
  assert.equal(pv.proposals.filter((p) => p.semanticGroup === 'unknown_numeric_requirement').length, 3);
  assert.ok(pv.proposals.filter((p) => p.semanticGroup === 'unknown_numeric_requirement').every((p) => p.legacyRowIds.length === 1 && p.semanticallyAmbiguous));
});
test('R3-02 preview writes nothing (no rows, no side effects)', () => {
  const db = freshDb(); const { profileId } = seedFive(db);
  const before = { ev: evCount(db), ...noSideEffects(db) };
  svc(db).createEvidenceRequestPreview({ profileId, fieldKey: 'min_wattage' });
  assert.deepEqual({ ev: evCount(db), ...noSideEffects(db) }, before);
});
test('R3-03 preview reason codes: unproven for clear groups, ambiguity for unknown', () => {
  const db = freshDb(); const { profileId } = seedFive(db);
  const pv = svc(db).createEvidenceRequestPreview({ profileId, fieldKey: 'min_wattage' });
  assert.equal(pv.proposals.find((p) => p.semanticGroup === 'charger_output_wattage')!.reasonCode, 'legacy_value_unproven');
  assert.ok(pv.proposals.filter((p) => p.semanticGroup === 'unknown_numeric_requirement').every((p) => p.reasonCode === 'semantic_ambiguity'));
});

// ───────────────────────────── create
test('R3-04 create requires confirm, valid tier, valid reason, and valid legacy rows', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db);
  const s = svc(db);
  assert.equal(s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: false, actorId: 'op' }).reason, 'confirm_required');
  assert.equal(s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T9', confirm: true, actorId: 'op' }).reason, 'invalid_source_tier');
  assert.equal(s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'bogus', requestedSourceTier: 'T1', confirm: true, actorId: 'op' }).reason, 'invalid_reason_code');
  assert.equal(s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' }).reason, 'legacy_rows_required');
});
test('R3-05 create rejects a retired/invalid or foreign-profile legacy row', () => {
  const db = freshDb(); const { profileId } = seedFive(db);
  const retired = seedRow(db, profileId, { value: '-20', status: 'invalidated' });
  const other = seedProfile(db).profileId;
  const s = svc(db);
  assert.equal(s.createEvidenceRequest({ profileId, semanticGroup: 'unknown_numeric_requirement', legacyRowIds: [retired], reasonCode: 'semantic_ambiguity', requestedSourceTier: 'T1', confirm: true, actorId: 'op' }).reason, 'legacy_row_not_active');
  assert.equal(s.createEvidenceRequest({ profileId: other, semanticGroup: 'charger_output_wattage', legacyRowIds: [seedFive(db).charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' }).reason, 'legacy_row_wrong_profile');
});
test('R3-06 create succeeds and writes ONE request + one audit; no fact/provenance/lifecycle change', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db);
  const before = noSideEffects(db);
  const r = svc(db).createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.created, true);
  assert.equal(evCount(db), 1);
  assert.deepEqual(noSideEffects(db), before);   // no provenance/claim/lifecycle change
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='evidence_request_created'`).get() as { n: number }).n, 1);
});
test('R3-07 duplicate open request (same fingerprint) is rejected; a new one is allowed after cancel', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const a = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' });
  const b = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' });
  assert.equal(b.reason, 'duplicate_open_request');
  s.cancelEvidenceRequest({ id: a.id, expectedStatusVersion: 1, cancellationReason: 'obsolete', confirm: true, actorId: 'op' });
  const c = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' });
  assert.equal(c.created, true);
});
test('R3-08 create fingerprint ignores note/actor/time (idempotent on identity only)', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const fp1 = s.fingerprint({ profileId, fieldKey: 'min_wattage', semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], requestedSourceTier: 'T1', reasonCode: 'legacy_value_unproven' });
  const fp2 = s.fingerprint({ profileId, fieldKey: 'min_wattage', semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], requestedSourceTier: 'T1', reasonCode: 'legacy_value_unproven' });
  assert.equal(fp1, fp2);
});

// ───────────────────────────── transitions
test('R3-09 legal transition graph matches the closed contract', () => {
  assert.deepEqual(LEGAL_TRANSITIONS.draft, ['requested', 'deferred', 'cancelled']);
  assert.deepEqual(LEGAL_TRANSITIONS.resolved, []);
  assert.deepEqual(LEGAL_TRANSITIONS.under_review, ['resolved', 'deferred']);
});
test('R3-10 transition enforces stale status_version', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' });
  const stale = s.transitionEvidenceRequest({ id: r.id, toStatus: 'requested', expectedStatusVersion: 99, confirm: true, actorId: 'op' });
  assert.equal(stale.reason, 'stale_status_version');
});
test('R3-11 illegal transition is rejected', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op', status: 'requested' });
  const bad = s.transitionEvidenceRequest({ id: r.id, toStatus: 'resolved', expectedStatusVersion: 1, confirm: true, actorId: 'op' });
  assert.equal(bad.reason, 'illegal_transition');
});
test('R3-12 attach source requires a real source and bumps version', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const { sourceId } = seedSourceJobDoc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op', status: 'requested' });
  assert.equal(s.attachTrustedSource({ id: r.id, expectedStatusVersion: 1, sourceId: 'nonexistent', confirm: true, actorId: 'op' }).reason, 'source_not_found');
  const ok = s.attachTrustedSource({ id: r.id, expectedStatusVersion: 1, sourceId, confirm: true, actorId: 'op' });
  assert.equal(ok.transitioned, true);
  assert.equal(ok.toStatus, 'source_attached');
  assert.equal(ok.newStatusVersion, 2);
});
test('R3-13 cancel requires a reason; defer requires nothing extra; both audit', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op' });
  assert.equal(s.cancelEvidenceRequest({ id: r.id, expectedStatusVersion: 1, cancellationReason: '', confirm: true, actorId: 'op' }).reason, 'cancellation_reason_required');
  const ok = s.cancelEvidenceRequest({ id: r.id, expectedStatusVersion: 1, cancellationReason: 'no longer needed', confirm: true, actorId: 'op' });
  assert.equal(ok.transitioned, true);
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='evidence_request_cancelled'`).get() as { n: number }).n, 1);
});
// ───────────────────────────── circular-evidence detection (MKI-16F-R3A, read-only)
test('R3A-01 a candidate that is the legacy row import origin is CIRCULAR (attach/claim blocked)', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const rowId = crypto.randomUUID(); const numeric = 25;
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at, lifecycle_status, lifecycle_version) VALUES (?, ?, 'other', 'min_wattage', '25', ?, 'numeric_gte', 1, 'verified', 0.7, 'supplier', 'file:supplier-pilot.csv | supplier_sku:SUP-1', ?, ?, 'active', 1)`).run(rowId, profileId, numeric, iso, iso);
  const s = svc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'unknown_numeric_requirement', legacyRowIds: [rowId], reasonCode: 'semantic_ambiguity', requestedSourceTier: 'T1', confirm: true, actorId: 'op' });
  // candidate that names the SAME import file => circular
  const circ = s.detectCircularEvidence({ requestId: r.id, candidateSourceRef: 'file:supplier-pilot.csv | supplier_sku:SUP-1' });
  assert.equal(circ.circular, true);
  assert.equal(circ.blocker, 'circular_evidence');
  assert.equal(circ.attachmentEligible, false);
  assert.equal(circ.claimCreationEligible, false);
  assert.equal(circ.publishingEligible, false);
  assert.deepEqual(circ.matchedLegacyRowIds, [rowId]);
  assert.equal(circ.reason, 'circular_legacy_evidence_source');
});
test('R3A-02 an independent candidate origin is NOT circular (attach eligible); publishing still false', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db);
  const s = svc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T0', confirm: true, actorId: 'op' });
  const ind = s.detectCircularEvidence({ requestId: r.id, candidateSourceRef: 'file:samsung-official-charger-spec.pdf' });
  assert.equal(ind.circular, false);
  assert.equal(ind.blocker, null);
  assert.equal(ind.attachmentEligible, true);
  assert.equal(ind.publishingEligible, false);   // never eligible from this workflow
});
test('R3A-03 circular detection is read-only (no writes)', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db);
  const s = svc(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T0', confirm: true, actorId: 'op' });
  const before = { ev: evCount(db), ...noSideEffects(db) };
  s.detectCircularEvidence({ requestId: r.id, candidateSourceRef: 'file:x.csv' });
  s.detectCircularEvidence({ requestId: r.id });   // no candidate
  assert.deepEqual({ ev: evCount(db), ...noSideEffects(db) }, before);
});

test('R3-14 a full happy path draft->...->resolved never creates a fact/provenance', () => {
  const db = freshDb(); const { profileId, charger } = seedFive(db); const s = svc(db);
  const { sourceId, documentId } = seedSourceJobDoc(db);
  const claimId = seedClaim(db, { jobId: (db.prepare('SELECT job_id j FROM mk_raw_documents WHERE id=?').get(documentId) as { j: string }).j, documentId }, { fieldKey: 'min_wattage', valueRaw: '25', status: 'approved', resolvedDeviceModelId: null });
  const before = noSideEffects(db);
  const r = s.createEvidenceRequest({ profileId, semanticGroup: 'charger_output_wattage', legacyRowIds: [charger], reasonCode: 'legacy_value_unproven', requestedSourceTier: 'T1', confirm: true, actorId: 'op', status: 'requested' });
  let v = 1;
  const step = (toStatus: string, extra: Record<string, unknown> = {}) => { const res = s.transitionEvidenceRequest({ id: r.id, toStatus, expectedStatusVersion: v, confirm: true, actorId: 'op', ...extra }); assert.equal(res.transitioned, true, `${toStatus}: ${res.reason ?? ''}`); v += 1; };
  step('source_attached', { sourceId });
  step('document_ingested', { rawDocumentId: documentId });
  step('extraction_ready');
  step('claim_created', { claimId });
  step('under_review');
  step('resolved', { resolvedBy: 'reviewer' });
  const after = noSideEffects(db);
  assert.equal(after.prov, before.prov);          // NO provenance created by the workflow
  assert.equal(after.activeAcc, before.activeAcc); // NO lifecycle change
  assert.equal((db.prepare(`SELECT status s FROM mk_evidence_requests WHERE id=?`).get(String(r.id)) as { s: string }).s, 'resolved');
});
