import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeFactPublishingService } from '../mobile-knowledge-fact-publishing.service.js';
import { MobileKnowledgeClaimConflictService } from '../mobile-knowledge-claim-conflict.service.js';
import { MobileKnowledgeClaimReviewService } from '../mobile-knowledge-claim-review.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, resolveDevice, claimStatus, tableCount, auditCount, T0 } from './mki16c-harness.js';

// MKI-16C-R2: the PHYSICAL destination is the pre-publish truth source. Conflicting legacy rows block publishing
// even when governed provenance is zero; equivalent-only legacy rows require an explicit ADOPTION (provenance
// without a duplicate row); retirement of conflicting rows is schema-blocked (no non-destructive disable column).

function pub(db: ReturnType<typeof freshDb>) {
  const conflicts = new MobileKnowledgeClaimConflictService({ db: db as unknown as SqliteHandle });
  return new MobileKnowledgeFactPublishingService({ db: db as unknown as SqliteHandle, conflicts });
}
function review(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeClaimReviewService({ db: db as unknown as SqliteHandle }); }
const iso = new Date(T0).toISOString();

// approved + device-resolved connector claim; returns claimId + profileId
function connectorClaim(db: ReturnType<typeof freshDb>, raw = 'USB Type-C'): { claimId: string; profileId: string } {
  const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'connector_type', valueRaw: raw, evidenceQuote: `The model uses ${raw}.`, startOffset: 0, endOffset: `The model uses ${raw}.`.length });
  const modelId = resolveDevice(db, claimId);
  review(db).submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'rev', nowMs: T0 });
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(modelId) as { id: string }).id;
  return { claimId, profileId };
}
function seedAccessory(db: ReturnType<typeof freshDb>, profileId: string, value: string, accessoryType = 'charger', sourceKind = 'supplier'): void {
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at)
    VALUES (?, ?, ?, 'connector_type', ?, 'exact', 1, 'verified', 0.9, ?, ?, ?)`).run(crypto.randomUUID(), profileId, accessoryType, value, sourceKind, iso, iso);
}
const preview1 = (db: ReturnType<typeof freshDb>, claimId: string) => pub(db).previewPublishing({ claimIds: [claimId] });

test('L-1. empty destination -> preview published', () => {
  const db = freshDb(); const { claimId } = connectorClaim(db);
  const p = preview1(db, claimId);
  assert.equal(p.items[0].outcome, 'published');
  assert.equal(p.reconciliation.published, 1); assert.equal(p.reconciliation.blocked, 0); assert.equal(p.reconciliation.holds, true);
});

test('L-2. one equivalent legacy row -> blocked (adoption required), NO insert', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C');   // canonically usb_c == claim
  const before = tableCount(db, 'mobile_device_accessory_requirements');
  const p = preview1(db, claimId);
  assert.equal(p.items[0].outcome, 'blocked'); assert.equal(p.items[0].reason, 'legacy_equivalent_requires_adoption');
  assert.equal(tableCount(db, 'mobile_device_accessory_requirements'), before, 'preview inserts nothing');
});

test('L-3. multiple equivalent legacy rows -> adoption preview, no duplicate write', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C', 'cable'); seedAccessory(db, profileId, 'usb type c', 'charger'); seedAccessory(db, profileId, 'Type-C', 'earphones');
  const p = preview1(db, claimId);
  assert.equal(p.items[0].outcome, 'blocked'); assert.equal(p.items[0].reason, 'legacy_equivalent_requires_adoption');
  const lp = pub(db).getLegacyDestinationConflictPreview({ claimId });
  assert.equal(lp.destination!.classification, 'equivalent_only');
  assert.equal(lp.destination!.conflictingRows, 0); assert.equal(lp.destination!.equivalentRows, 3);
});

test('L-4. usb_c + lightning -> blocked legacy_destination_conflict', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); seedAccessory(db, profileId, 'Lightning');
  const p = preview1(db, claimId);
  assert.equal(p.items[0].outcome, 'blocked'); assert.equal(p.items[0].reason, 'legacy_destination_conflict');
  assert.equal(p.reconciliation.blocked, 1); assert.equal(p.reconciliation.published, 0); assert.equal(p.reconciliation.holds, true);
});

test('L-5. preview writes nothing (rows + provenance unchanged)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); seedAccessory(db, profileId, 'Lightning');
  const rows = tableCount(db, 'mobile_device_accessory_requirements'); const prov = tableCount(db, 'mk_fact_provenance');
  pub(db).getLegacyDestinationConflictPreview({ claimId }); pub(db).previewPublishing({ claimIds: [claimId] });
  assert.equal(tableCount(db, 'mobile_device_accessory_requirements'), rows);
  assert.equal(tableCount(db, 'mk_fact_provenance'), prov);
});

test('L-6/L-7. the PUBLISHER itself blocks a conflicting destination server-side (not just preview)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); seedAccessory(db, profileId, 'Lightning');
  const r = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.result.outcome, 'blocked'); assert.equal(r.result.reason, 'legacy_destination_conflict');
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0, 'nothing published');
});

test('L-8. governed current match -> skipped_duplicate; governed current conflict -> replace (device_profile)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const a = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5000' });
  const modelId = resolveDevice(db, a);
  review(db).submitClaimReviewDecision({ claimId: a, decision: 'approve_for_publishing', confirm: true, actorId: 'r', nowMs: T0 });
  pub(db).publishReviewedClaim({ claimId: a, confirm: true, actorId: 'op', nowMs: T0 });
  // republish same claim -> governed_current_match -> skip
  assert.equal(pub(db).publishReviewedClaim({ claimId: a, confirm: true, actorId: 'op', nowMs: T0 }).result.outcome, 'skipped_duplicate');
  // a different approved value on the same model -> governed_current_conflict -> replace
  const b = seedClaim(db, ids, { fieldKey: 'battery_mah', valueRaw: '5010', resolvedDeviceModelId: modelId });
  review(db).submitClaimReviewDecision({ claimId: b, decision: 'approve_for_publishing', confirm: true, actorId: 'r', nowMs: T0 });
  const rb = pub(db).publishReviewedClaim({ claimId: b, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(rb.result.outcome, 'replaced'); assert.equal(rb.result.factVersion, 2);
});

test('L-9. mixed governed + legacy -> blocked (a legacy row differs from the governed value)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  // publish first (empty destination) -> governed usb_c row + provenance
  const first = pub(db).publishReviewedClaim({ claimId, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(first.result.outcome, 'published');
  // now inject a conflicting legacy row -> destination is mixed
  seedAccessory(db, profileId, 'Lightning');
  const p = pub(db).previewPublishing({ claimIds: [claimId] });
  assert.equal(p.items[0].outcome, 'blocked'); assert.equal(p.items[0].reason, 'mixed_governed_and_legacy');
});

test('L-10. an unparseable legacy value -> destination_integrity_unknown -> blocked', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'totally-unknown-connector');
  const p = preview1(db, claimId);
  assert.equal(p.items[0].outcome, 'blocked'); assert.equal(p.items[0].reason, 'destination_integrity_unknown');
});

test('L-18. getLegacyDestinationConflictPreview shape: rows, distinct values, actions, requiresHumanDecision (retirement now supported via 16D)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); seedAccessory(db, profileId, 'Lightning');
  const lp = pub(db).getLegacyDestinationConflictPreview({ claimId });
  assert.equal(lp.claimCanonicalValue, 'usb_c');
  assert.equal(lp.destination!.classification, 'conflicting_legacy_values');
  assert.deepEqual([...lp.destination!.distinctCanonicalValues].sort(), ['lightning', 'usb_c']);
  assert.equal(lp.destination!.conflictingRows, 1); assert.equal(lp.destination!.equivalentRows, 1);
  assert.ok(lp.proposedSafeActions.includes('choose_claim_and_retire_conflicts') && lp.proposedSafeActions.includes('keep_existing_legacy') && lp.proposedSafeActions.includes('defer'));
  assert.equal(lp.retirementSupported, true, 'MKI-16D: retirement is now supported (migration 125 lifecycle)');
  assert.equal(lp.requiresHumanDecision, true);
});
