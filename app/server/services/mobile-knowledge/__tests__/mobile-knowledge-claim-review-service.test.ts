import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeClaimReviewService } from '../mobile-knowledge-claim-review.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, claimStatus, auditCount, T0 } from './mki16c-harness.js';

// MKI-16C review service: the human decision layer. approve_for_publishing NEVER writes a fact — it moves the
// claim to 'approved' (approved-for-publishing). Closed decision contract, confirm required, session actor,
// original value preserved on edit, no bulk/auto approval.

function svc(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeClaimReviewService({ db: db as unknown as SqliteHandle }); }

test('CR-1. pending claim with exact evidence is eligible; approve_for_publishing -> approved, NO fact written', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah', matchMethod: 'exact' });
  const s = svc(db);
  const detail = s.getClaimReviewDetail({ claimId });
  assert.equal(detail.eligibility.canApprove, true);
  const r = s.submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'rev-1' });
  assert.equal(r.applied, true); assert.equal(r.newStatus, 'approved');
  assert.equal(claimStatus(db, claimId), 'approved');
  // NOT a fact: no provenance rows exist
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, 0);
  assert.equal(auditCount(db, 'claim_approved_for_publishing'), 1);
});

test('CR-2. normalized evidence is also eligible for approval', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'charging_watts', valueRaw: '25', matchMethod: 'normalized' });
  const r = svc(db).submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'u' });
  assert.equal(r.newStatus, 'approved');
});

test('CR-3. technical_rejected (not_found) claim can NEVER be approved', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah', matchMethod: 'not_found', status: 'technical_rejected' });
  const s = svc(db);
  assert.equal(s.getClaimReviewDetail({ claimId }).eligibility.canApprove, false);
  const r = s.submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'u' });
  assert.equal(r.applied, false); assert.equal(r.errorCode, 'claim_not_pending');
});

test('CR-4. reject requires a valid reason code; sets status rejected', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  const s = svc(db);
  assert.equal(s.submitClaimReviewDecision({ claimId, decision: 'reject', confirm: true, actorId: 'u' }).errorCode, 'reason_required');
  const r = s.submitClaimReviewDecision({ claimId, decision: 'reject', reasonCode: 'incorrect_value', confirm: true, actorId: 'u' });
  assert.equal(r.applied, true); assert.equal(claimStatus(db, claimId), 'rejected');
  assert.equal(auditCount(db, 'claim_rejected'), 1);
});

test('CR-5. defer keeps the claim pending and closes nothing', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).submitClaimReviewDecision({ claimId, decision: 'defer', confirm: true, actorId: 'u' });
  assert.equal(r.newStatus, 'pending'); assert.equal(claimStatus(db, claimId), 'pending');
  assert.equal(auditCount(db, 'claim_deferred'), 1);
});

test('CR-6. edit_and_approve preserves the ORIGINAL raw value + records prior normalized in audit', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000' });
  const r = svc(db).submitClaimReviewDecision({ claimId, decision: 'edit_and_approve', reasonCode: 'correct_value_from_evidence', editedValue: '5001', confirm: true, actorId: 'ed' });
  assert.equal(r.newStatus, 'approved');
  const row = db.prepare('SELECT field_value_raw AS raw, field_value_normalized AS norm FROM mk_extracted_claims WHERE id=?').get(claimId) as { raw: string; norm: string };
  assert.equal(row.raw, '5000', 'original raw value untouched');
  assert.equal(row.norm, '5001', 'edited normalized value stored');
  const ev = db.prepare(`SELECT details_json d FROM mk_knowledge_audit_events WHERE event_type='claim_edited' LIMIT 1`).get() as { d: string };
  assert.equal(JSON.parse(ev.d).priorNormalized, '5000', 'prior normalized preserved in audit');
  assert.equal(JSON.parse(ev.d).originalRaw, '5000');
});

test('CR-7. edit rejected when the edited value fails registry validation', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah' });
  const r = svc(db).submitClaimReviewDecision({ claimId, decision: 'edit_and_approve', reasonCode: 'other', editedValue: '999999', confirm: true, actorId: 'u' });
  assert.equal(r.applied, false); assert.equal(r.errorCode, 'edited_value_invalid');
  assert.equal(claimStatus(db, claimId), 'pending');
});

test('CR-8. confirm===true is mandatory for every mutation', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: false, actorId: 'u' });
  assert.equal(r.applied, false); assert.equal(r.errorCode, 'confirm_required');
});

test('CR-9. actor is required (stamped from session by IPC) — missing actor throws', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  assert.throws(() => svc(db).submitClaimReviewDecision({ claimId, decision: 'defer', confirm: true }), /actorId is required/);
});

test('CR-10. an unpublishable/unmapped field can be rejected/deferred but never approved', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'unmapped_claim', valueRaw: 'IP54' });
  const s = svc(db);
  assert.equal(s.getClaimReviewDetail({ claimId }).eligibility.canApprove, false);
  assert.equal(s.submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'u' }).errorCode, 'field_not_publishable');
  assert.equal(s.submitClaimReviewDecision({ claimId, decision: 'reject', reasonCode: 'forbidden_field', confirm: true, actorId: 'u' }).applied, true);
});

test('CR-11. resolveClaimDevice (confirm_identity + allowCreate) creates + links a device, sets resolved id + profile', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { brandHint: 'Samsung', modelHint: 'Galaxy A15' });
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Samsung', modelName: 'Galaxy A15', allowCreate: true, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.resolved, true);
  assert.ok(r.deviceModelId && r.profileId);
  assert.deepEqual(r.created, { brand: true, model: true, profile: true });
  assert.equal((db.prepare('SELECT resolved_device_model_id AS m FROM mk_extracted_claims WHERE id=?').get(claimId) as { m: string }).m, r.deviceModelId);
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mobile_device_profiles').get() as { n: number }).n, 1);
  assert.equal(auditCount(db, 'claim_device_created_and_resolved'), 1);
  // the claim's extractor hints are NEVER modified by resolution
  const hints = db.prepare('SELECT device_brand_hint AS b, device_model_hint AS m FROM mk_extracted_claims WHERE id=?').get(claimId) as { b: string; m: string };
  assert.equal(hints.b, 'Samsung'); assert.equal(hints.m, 'Galaxy A15');
});

test('CR-12. there is NO bulk approve / approve-all method on the service', () => {
  const s = svc(freshDb());
  for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(s))) {
    assert.doesNotMatch(k, /bulk|approveAll|approveMany|autoApprove/i, `forbidden method: ${k}`);
  }
});
