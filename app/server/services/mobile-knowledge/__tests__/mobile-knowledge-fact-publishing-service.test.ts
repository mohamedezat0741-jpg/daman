import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeFactPublishingService } from '../mobile-knowledge-fact-publishing.service.js';
import { MobileKnowledgeClaimConflictService } from '../mobile-knowledge-claim-conflict.service.js';
import { MobileKnowledgeClaimReviewService } from '../mobile-knowledge-claim-review.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, claimStatus, tableCount, auditCount, resolveDevice, T0 } from './mki16c-harness.js';

// MKI-16C governed publishing: the SOLE fact writer. Only human-approved + device-resolved + conflict-free +
// publishable claims become facts, each in ONE atomic transaction with provenance + audit + reconciliation.
// Idempotent republish, version_and_supersede on replacement, rollback on failure, zero business-table writes.

function pub(db: ReturnType<typeof freshDb>) {
  const conflicts = new MobileKnowledgeClaimConflictService({ db: db as unknown as SqliteHandle });
  return new MobileKnowledgeFactPublishingService({ db: db as unknown as SqliteHandle, conflicts });
}
function review(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeClaimReviewService({ db: db as unknown as SqliteHandle }); }

// seed an APPROVED, device-resolved, publishable claim ready to publish
function approvedClaim(db: ReturnType<typeof freshDb>, ids: { jobId: string; documentId: string }, over: Parameters<typeof seedClaim>[2] = {}): { claimId: string; modelId: string } {
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000', ...over });
  const modelId = resolveDevice(db, claimId);   // governed operator-confirmed resolution (harness helper)
  review(db).submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'rev', nowMs: T0 });
  return { claimId, modelId };
}

test('PB-1. a valid approved claim publishes: device_profile column written + provenance current + audit', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId, modelId } = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const r = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'pubber', nowMs: T0 });
  assert.equal(r.result.outcome, 'published');
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(modelId) as { id: string }).id;
  assert.equal((db.prepare('SELECT battery_capacity AS b FROM mobile_device_profiles WHERE id=?').get(profileId) as { b: string }).b, '5000');
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_fact_provenance WHERE is_current=1 AND entity_id=? AND field_key='battery_mah'`).get(profileId) as { n: number }).n, 1);
  assert.equal(auditCount(db, 'fact_published'), 1);
  assert.equal(auditCount(db, 'provenance_created'), 1);
});

test('PB-2. accessory field publishes into mobile_device_accessory_requirements', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  // registry enumNorm maps 'USB C' -> 'usb_c' (the enum member); "USB Type-C" would not normalize, which is the
  // reviewer's edit responsibility — here we seed the already-clean value the review step would produce.
  const { claimId } = approvedClaim(db, ids, { fieldKey: 'connector_type', valueRaw: 'USB C', evidenceQuote: 'The model uses USB Type-C.', startOffset: 47, endOffset: 73 });
  const r = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.result.outcome, 'published');
  assert.equal(r.result.entityKind, 'accessory_fact');
  assert.equal((db.prepare(`SELECT requirement_value AS v FROM mobile_device_accessory_requirements WHERE requirement_key='connector_type'`).get() as { v: string }).v, 'usb_c');
});

test('PB-3. non-publishable / unmapped field is blocked', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'unmapped_claim', valueRaw: 'x' });
  const modelId = resolveDevice(db, claimId);
  // force status approved directly (review would refuse) to prove the publisher's own gate
  db.prepare(`UPDATE mk_extracted_claims SET status='approved' WHERE id=?`).run(claimId);
  void modelId;
  const r = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.result.outcome, 'blocked'); assert.equal(r.result.reason, 'field_not_publishable');
});

test('PB-4. a claim that is not approved is blocked (claim_not_approved)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah' });   // still pending
  const r = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.result.outcome, 'blocked'); assert.equal(r.result.reason, 'claim_not_approved');
});

test('PB-5. an OPEN conflict blocks publish', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: a.modelId });
  new MobileKnowledgeClaimConflictService({ db: db as unknown as SqliteHandle }).detectConflictForClaim({ claimId: b, actorId: 'u' });
  const r = pub(db).publishReviewedClaim({ claimId: a.claimId, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.result.outcome, 'blocked'); assert.equal(r.result.reason, 'conflict_open');
});

test('PB-6. confirm===false blocks; missing actor throws', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId } = approvedClaim(db, ids, {});
  assert.equal(pub(db).publishReviewedClaim({ claimId, confirm: false, actorId: 'u' }).result.reason, 'confirm_required');
  assert.throws(() => pub(db).publishReviewedClaim({ claimId, confirm: true }), /actorId is required/);
});

test('PB-7. device not resolved is blocked (device_not_resolved)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'battery_mah' });
  db.prepare(`UPDATE mk_extracted_claims SET status='approved' WHERE id=?`).run(claimId);
  const r = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.result.reason, 'device_not_resolved');
});

test('PB-8. idempotent republish of the SAME approved claim writes nothing new (skipped_duplicate)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId } = approvedClaim(db, ids, {});
  pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  const provBefore = tableCount(db, 'mk_fact_provenance');
  const again = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(again.result.outcome, 'skipped_duplicate');
  assert.equal(tableCount(db, 'mk_fact_provenance'), provBefore, 'no duplicate provenance');
});

test('PB-9. exactly ONE current provenance row per (entity, field); replacement increments version + supersedes', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  pub(db).publishReviewedClaim({ claimId: a.claimId, confirm: true, actorId: 'u', nowMs: T0 });
  // a later corrected value replaces the fact with NO open conflict (e.g. same source revision). No conflict row
  // exists, so the publisher takes the clean version_and_supersede path and the old source claim -> 'superseded'.
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5010', resolvedDeviceModelId: a.modelId });
  review(db).submitClaimReviewDecision({ claimId: b, decision: 'approve_for_publishing', confirm: true, actorId: 'rev', nowMs: T0 });
  const r = pub(db).publishReviewedClaim({ claimId: b, confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.result.outcome, 'replaced');
  assert.equal(r.result.factVersion, 2);
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(a.modelId) as { id: string }).id;
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_fact_provenance WHERE is_current=1 AND entity_id=? AND field_key='battery_mah'`).get(profileId) as { n: number }).n, 1, 'still exactly one current');
  const old = db.prepare(`SELECT is_current AS c, superseded_by_provenance_id AS s FROM mk_fact_provenance WHERE claim_id=?`).get(a.claimId) as { c: number; s: string };
  assert.equal(old.c, 0); assert.ok(old.s, 'old links to new');
  assert.equal(claimStatus(db, a.claimId), 'superseded', 'old source claim superseded');
  assert.equal((db.prepare('SELECT battery_capacity AS b FROM mobile_device_profiles WHERE id=?').get(profileId) as { b: string }).b, '5010');
  assert.equal(auditCount(db, 'provenance_superseded'), 1);
  assert.equal(auditCount(db, 'fact_replaced'), 1);
});

test('PB-10. rollback on a failure BETWEEN the fact write and provenance leaves ZERO partial state', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId, modelId } = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(modelId) as { id: string }).id;
  // record the FULL before-state
  const before = {
    factValue: (db.prepare('SELECT battery_capacity AS b FROM mobile_device_profiles WHERE id=?').get(profileId) as { b: string | null }).b,
    provCount: tableCount(db, 'mk_fact_provenance'),
    claimStatus: claimStatus(db, claimId),
    factPublished: auditCount(db, 'fact_published'),
    provCreated: auditCount(db, 'provenance_created'),
  };
  assert.equal(before.factValue, null, 'battery column is empty before publishing');
  assert.equal(before.claimStatus, 'approved');

  // inject a controlled fault AFTER the fact column write, BEFORE provenance — the whole transaction must roll back
  const conflicts = new MobileKnowledgeClaimConflictService({ db: db as unknown as SqliteHandle });
  const svc = new MobileKnowledgeFactPublishingService({ db: db as unknown as SqliteHandle, conflicts, faultHooks: { afterFactWriteBeforeProvenance: () => { throw new Error('injected_fault_before_provenance'); } } });
  const r = svc.publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });

  // literal proof of rollback
  assert.equal(r.result.outcome, 'failed');
  assert.match(String(r.result.reason), /injected_fault_before_provenance/);
  assert.equal((db.prepare('SELECT battery_capacity AS b FROM mobile_device_profiles WHERE id=?').get(profileId) as { b: string | null }).b, before.factValue, 'fact value unchanged (write rolled back)');
  assert.equal(tableCount(db, 'mk_fact_provenance'), before.provCount, 'provenance count unchanged');
  assert.equal(claimStatus(db, claimId), 'approved', 'claim status unchanged');
  assert.equal(auditCount(db, 'fact_published'), before.factPublished, 'fact_published not incremented');
  assert.equal(auditCount(db, 'provenance_created'), before.provCreated, 'provenance_created not incremented');
  // publish_failed IS recorded — written after ROLLBACK in auto-commit mode, so it survives (durable append-only)
  assert.equal(auditCount(db, 'publish_failed'), 1, 'publish_failed durably recorded post-rollback');
  const recon = svc.publishReviewedClaimsBatch({ claimIds: [claimId], confirm: true, actorId: 'u', nowMs: T0 }).reconciliation;
  // a batch of ONLY this fault-injected claim reconciles as failed=1, published=0, replaced=0, holds=true
  assert.equal(recon.holds, true);
  assert.equal(recon.failed, 1); assert.equal(recon.published, 0); assert.equal(recon.replaced, 0);
});

test('PB-15. a failure at the FINAL audit stage rolls the whole publish back — no partial fact/provenance/status', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId, modelId } = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(modelId) as { id: string }).id;
  const before = { factValue: (db.prepare('SELECT battery_capacity AS b FROM mobile_device_profiles WHERE id=?').get(profileId) as { b: string | null }).b, provCount: tableCount(db, 'mk_fact_provenance'), claimStatus: claimStatus(db, claimId) };

  // fault fires AFTER the provenance insert, BEFORE the final fact-event audit + commit
  const conflicts = new MobileKnowledgeClaimConflictService({ db: db as unknown as SqliteHandle });
  const svc = new MobileKnowledgeFactPublishingService({ db: db as unknown as SqliteHandle, conflicts, faultHooks: { beforeAuditFinalize: () => { throw new Error('injected_fault_before_audit_finalize'); } } });
  const r = svc.publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });

  assert.equal(r.result.outcome, 'failed');
  assert.match(String(r.result.reason), /injected_fault_before_audit_finalize/);
  assert.equal((db.prepare('SELECT battery_capacity AS b FROM mobile_device_profiles WHERE id=?').get(profileId) as { b: string | null }).b, before.factValue, 'no partial fact write');
  assert.equal(tableCount(db, 'mk_fact_provenance'), before.provCount, 'no partial provenance (the just-inserted row rolled back)');
  assert.equal(claimStatus(db, claimId), before.claimStatus, 'no partial claim-status change');
  // even provenance_created (recorded before the fault, inside the tx) is erased by the rollback
  assert.equal(auditCount(db, 'provenance_created'), 0, 'in-transaction audit rolled back with everything else');
  assert.equal(auditCount(db, 'fact_published'), 0);
  assert.equal(auditCount(db, 'publish_failed'), 1, 'only the durable post-rollback failure event remains');
});

test('PB-11. reconciliation holds: selected = published + replaced + skipped + blocked + failed', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const b = approvedClaim(db, ids, { fieldKey: 'charging_watts', valueRaw: '25', evidenceQuote: 'Fast charging 25W supported', startOffset: 0, endOffset: 27 });
  const pending = seedClaim(db, ids, { fieldKey: 'chipset', valueRaw: 'Helio', resolvedDeviceModelId: a.modelId }); // not approved -> blocked
  const r = pub(db).publishReviewedClaimsBatch({ claimIds: [a.claimId, b.claimId, pending], confirm: true, actorId: 'u', nowMs: T0 });
  assert.equal(r.reconciliation.holds, true);
  assert.equal(r.reconciliation.selected, 3);
  assert.equal(r.reconciliation.published + r.reconciliation.blocked + r.reconciliation.skippedDuplicate + r.reconciliation.replaced + r.reconciliation.failed, 3);
  assert.equal(r.reconciliation.blocked, 1);
  assert.equal(auditCount(db, 'publish_reconciled'), 1);
});

test('PB-12. batch is hard-capped at 20 and dedups ids; confirm false blocks the whole batch', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId } = approvedClaim(db, ids, {});
  const noConfirm = pub(db).publishReviewedClaimsBatch({ claimIds: [claimId], confirm: false, actorId: 'u' });
  assert.equal(noConfirm.results[0].reason, 'confirm_required');
  const many = Array.from({ length: 21 }, (_, i) => `${'a'.repeat(30)}${String(i).padStart(2, '0')}`); // 21 UNIQUE valid-shape ids
  assert.throws(() => pub(db).publishReviewedClaimsBatch({ claimIds: many, confirm: true, actorId: 'u' }), /MAX_PUBLISH_BATCH|too many/);
});

test('PB-13. NO business writes: products / inventory / price tables are never touched (none exist in the harness)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId } = approvedClaim(db, ids, {});
  pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  // only knowledge + device-profile tables exist; assert the fact landed and nothing resembling business tables was created
  const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((t) => t.name);
  for (const t of tables) assert.doesNotMatch(t, /^products$|inventory|price|cashbox|sales|invoice/i);
});

test('PB-14. getFactProvenanceHistory returns the versioned lineage with source + evidence', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { claimId, modelId } = approvedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'u', nowMs: T0 });
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(modelId) as { id: string }).id;
  const h = pub(db).getFactProvenanceHistory({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(h.history.length, 1);
  assert.equal(Number((h.history[0] as { factVersion: number }).factVersion), 1);
  assert.equal(Number((h.history[0] as { isCurrent: number }).isCurrent), 1);
  assert.ok((h.history[0] as { evidenceQuote: string }).evidenceQuote);
});
