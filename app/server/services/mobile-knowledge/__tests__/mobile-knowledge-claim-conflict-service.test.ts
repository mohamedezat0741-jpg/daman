import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeClaimConflictService } from '../mobile-knowledge-claim-conflict.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, claimStatus, auditCount, resolveDevice, T0 } from './mki16c-harness.js';

// MKI-16C conflict engine: detection on (resolved_device_model_id, field_key). Equal normalized values = no
// conflict; different values = open conflict that blocks publishing. Trust tier only SUGGESTS. Resolution is one
// explicit human choice with confirm + session actor; no auto winner.

function conflictSvc(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeClaimConflictService({ db: db as unknown as SqliteHandle }); }

// resolve a claim's device via the governed operator-confirmed path (harness helper) — shared model for the doc
function resolve(db: ReturnType<typeof freshDb>, claimId: string): string {
  return resolveDevice(db, claimId);
}

test('CC-1. two claims with the SAME value -> no conflict', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000', resolvedDeviceModelId: modelId });
  const cs = conflictSvc(db);
  assert.equal(cs.detectConflictForClaim({ claimId: b, actorId: 'u' }).conflict?.status ?? 'none', 'none');
  assert.equal(auditCount(db, 'conflict_detected'), 0);
});

test('CC-2. normalized-equivalent values -> no conflict', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000' });
  const modelId = resolve(db, a);
  // raw "5000 " vs "5000" both normalize to numeric 5000 via registry num()
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000 mAh', resolvedDeviceModelId: modelId });
  assert.equal(conflictSvc(db).detectConflictForClaim({ claimId: b, actorId: 'u' }).conflict?.status ?? 'none', 'none');
});

test('CC-3. different values -> OPEN conflict + stamped conflict_group_id + audit', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: modelId });
  const r = conflictSvc(db).detectConflictForClaim({ claimId: b, actorId: 'u' });
  assert.equal(r.conflict?.status, 'open');
  assert.equal(auditCount(db, 'conflict_detected'), 1);
  assert.equal((db.prepare('SELECT conflict_group_id AS g FROM mk_extracted_claims WHERE id=?').get(a) as { g: string }).g, `${modelId}|battery_mah`);
});

test('CC-4. detection is idempotent — one open conflict row per group', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: modelId });
  const cs = conflictSvc(db);
  cs.detectConflictForClaim({ claimId: b, actorId: 'u' });
  cs.detectConflictForClaim({ claimId: b, actorId: 'u' });
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_claim_conflicts WHERE status='open'`).get() as { n: number }).n, 1);
});

test('CC-5. unmapped / non-publishable field never enters the conflict engine', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const u = seedClaim(db, ids, { fieldKey: 'unmapped_claim', valueRaw: 'x', resolvedDeviceModelId: modelId });
  assert.equal(conflictSvc(db).detectConflictForClaim({ claimId: u, actorId: 'u' }).conflict, null);
});

test('CC-6. region isolation: unknown region alongside a specific region flags requiresRegionReview', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000', regionHint: 'global' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', regionHint: null, resolvedDeviceModelId: modelId });
  const r = conflictSvc(db).detectConflictForClaim({ claimId: b, actorId: 'u' });
  assert.equal(r.conflict?.requiresRegionReview, true);
});

test('CC-7. suggestion follows trust tier but is ONLY a suggestion (never auto-applied)', () => {
  const db = freshDb();
  const t0 = seedSourceJobDoc(db, { trustTier: 'T0' });
  const a = seedClaim(db, t0, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  // a lower-tier source with a different value on the SAME resolved model
  const t3 = seedSourceJobDoc(db, { trustTier: 'T3' });
  const b = seedClaim(db, t3, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: modelId });
  const r = conflictSvc(db).detectConflictForClaim({ claimId: b, actorId: 'u' });
  assert.equal(r.conflict?.suggestedWinnerClaimId, a, 'higher trust tier suggested');
  // nothing auto-resolved
  assert.equal((db.prepare(`SELECT status FROM mk_claim_conflicts LIMIT 1`).get() as { status: string }).status, 'open');
  assert.equal(claimStatus(db, b), 'pending');
});

test('CC-8. open conflict blocks publish (hasOpenConflict true); choose_claim resolves + rejects the loser', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: modelId });
  const cs = conflictSvc(db);
  const det = cs.detectConflictForClaim({ claimId: b, actorId: 'u' });
  assert.equal(cs.hasOpenConflict(modelId, 'battery_mah'), true);
  const r = cs.resolveClaimConflict({ conflictId: det.conflict!.conflictId!, resolution: 'choose_claim', winningClaimId: a, confirm: true, actorId: 'rev' });
  assert.equal(r.resolved, true);
  assert.equal(cs.hasOpenConflict(modelId, 'battery_mah'), false);
  assert.equal(claimStatus(db, a), 'pending', 'winner stays reviewable');
  assert.equal(claimStatus(db, b), 'rejected', 'loser rejected');
  assert.equal(auditCount(db, 'conflict_resolved'), 1);
});

test('CC-9. choose_claim requires a winner INSIDE the group', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: modelId });
  const cs = conflictSvc(db);
  const det = cs.detectConflictForClaim({ claimId: b, actorId: 'u' });
  const r = cs.resolveClaimConflict({ conflictId: det.conflict!.conflictId!, resolution: 'choose_claim', winningClaimId: 'ghost', confirm: true, actorId: 'u' });
  assert.equal(r.resolved, false); assert.equal(r.errorCode, 'winner_not_in_group');
});

test('CC-10. reject_all rejects every claim and closes the conflict; defer keeps it open; confirm required', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolve(db, a);
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '4000', resolvedDeviceModelId: modelId });
  const cs = conflictSvc(db);
  const det = cs.detectConflictForClaim({ claimId: b, actorId: 'u' });
  assert.equal(cs.resolveClaimConflict({ conflictId: det.conflict!.conflictId!, resolution: 'defer', confirm: false, actorId: 'u' }).errorCode, 'confirm_required');
  assert.equal(cs.resolveClaimConflict({ conflictId: det.conflict!.conflictId!, resolution: 'defer', confirm: true, actorId: 'u' }).resolved, false);
  assert.equal(cs.hasOpenConflict(modelId, 'battery_mah'), true, 'defer keeps it open');
  const r = cs.resolveClaimConflict({ conflictId: det.conflict!.conflictId!, resolution: 'reject_all', confirm: true, actorId: 'u' });
  assert.equal(r.resolved, true);
  assert.equal(claimStatus(db, a), 'rejected'); assert.equal(claimStatus(db, b), 'rejected');
  assert.equal(cs.hasOpenConflict(modelId, 'battery_mah'), false);
});
