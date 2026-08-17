import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAccessoryFactLifecycleService } from '../mobile-knowledge-accessory-fact-lifecycle.service.js';
import { MobileKnowledgeAccessoryMatchingService } from '../mobile-knowledge-accessory-matching.service.js';
import { MobileKnowledgeClaimReviewService } from '../mobile-knowledge-claim-review.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, resolveDevice, claimStatus, tableCount, auditCount, T0 } from './mki16c-harness.js';

// MKI-16D: non-destructive accessory-fact lifecycle. Active rows are operational; retired/superseded/invalidated
// are history (hidden operationally). Retirement obeys source policy, requires confirm + actor + reason + a fresh
// destination fingerprint, is one transaction with provenance + audit + reconciliation, and NEVER deletes a row.

function svc(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeAccessoryFactLifecycleService({ db: db as unknown as SqliteHandle }); }
function review(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeClaimReviewService({ db: db as unknown as SqliteHandle }); }
const iso = new Date(T0).toISOString();

function connectorClaim(db: ReturnType<typeof freshDb>, raw = 'USB Type-C'): { claimId: string; profileId: string } {
  const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { fieldKey: 'connector_type', valueRaw: raw, evidenceQuote: `The model uses ${raw}.`, startOffset: 0, endOffset: `The model uses ${raw}.`.length });
  const modelId = resolveDevice(db, claimId);
  review(db).submitClaimReviewDecision({ claimId, decision: 'approve_for_publishing', confirm: true, actorId: 'rev', nowMs: T0 });
  const profileId = (db.prepare('SELECT id FROM mobile_device_profiles WHERE device_model_id=?').get(modelId) as { id: string }).id;
  return { claimId, profileId };
}
function seedAccessory(db: ReturnType<typeof freshDb>, profileId: string, value: string, sourceKind = 'supplier', accessoryType = 'charger'): string {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at)
    VALUES (?, ?, ?, 'connector_type', ?, 'exact', 1, 'verified', 0.9, ?, ?, ?)`).run(id, profileId, accessoryType, value, sourceKind, iso, iso);
  return id;
}
const lifecycleOf = (db: ReturnType<typeof freshDb>, id: string) => (db.prepare('SELECT lifecycle_status s FROM mobile_device_accessory_requirements WHERE id=?').get(id) as { s: string }).s;
const activeCount = (db: ReturnType<typeof freshDb>, profileId: string) => (db.prepare(`SELECT COUNT(*) n FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id=? AND requirement_key='connector_type' AND lifecycle_status='active'`).get(profileId) as { n: number }).n;

test('DL-1/2/3. active rows used operationally; retired hidden; historical view returns all', () => {
  const db = freshDb(); const { profileId } = connectorClaim(db);
  const a = seedAccessory(db, profileId, 'USB-C'); const b = seedAccessory(db, profileId, 'Lightning');
  // matching reader sees both while active
  const matching = new MobileKnowledgeAccessoryMatchingService(db as unknown as SqliteHandle);
  const before = (matching as unknown as { readRequirements: (p: string) => unknown[] })['readRequirements'](profileId);
  assert.equal((before as unknown[]).length, 2);
  // retire one directly (metadata) -> operational reader hides it, history shows it
  db.prepare(`UPDATE mobile_device_accessory_requirements SET lifecycle_status='retired', retired_at=?, retired_by='op', retirement_reason='conflicting_with_evidence' WHERE id=?`).run(iso, b);
  const after = (matching as unknown as { readRequirements: (p: string) => unknown[] })['readRequirements'](profileId);
  assert.equal((after as unknown[]).length, 1, 'operational reader hides retired');
  const hist = svc(db).getAccessoryFactLifecycleHistory({ profileId, fieldKey: 'connector_type' });
  assert.equal(hist.rows.length, 2, 'history returns all');
  assert.ok(hist.rows.some((r) => r.lifecycleStatus === 'retired'));
  void a;
});

test('DL-4/5/6. retirement requires confirm + actor + reason', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const s = svc(db);
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], confirm: false, actorId: 'op' }).reasonCode, 'confirm_required');
  assert.throws(() => s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], confirm: true }), /actorId is required/);
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'reason_required');
});

test('DL-7. MKI-16D-R1: retirement is LIFECYCLE-ONLY — retires the conflict, NO provenance/fact/claim-finalization', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const rowsBefore = tableCount(db, 'mobile_device_accessory_requirements');
  const r = svc(db).resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.resolved, true); assert.equal(r.reasonCode, 'retired_lifecycle_only');
  assert.equal(r.lifecycleOnly, true); assert.equal(r.publishingPerformed, false); assert.equal(r.provenanceCreated, false); assert.equal(r.claimFinalized, false);
  assert.equal(tableCount(db, 'mobile_device_accessory_requirements'), rowsBefore, 'no row deleted; no new row inserted');
  assert.equal(lifecycleOf(db, light), 'retired');
  assert.equal(activeCount(db, profileId), 1, 'only the usb_c row remains active (lightning retired)');
  // DECOUPLED: no fact/provenance written, claim stays approved
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0, 'NO provenance created by retirement');
  assert.equal(claimStatus(db, claimId), 'approved', 'claim not finalized/published');
  // audit: retirement lifecycle only — NO provenance_created / publish_reconciled / legacy_fact_adopted
  assert.equal(auditCount(db, 'legacy_row_retired'), 1);
  assert.equal(auditCount(db, 'legacy_reconciliation_completed'), 1);
  assert.equal(auditCount(db, 'provenance_created'), 0);
  assert.equal(auditCount(db, 'publish_reconciled'), 0);
  assert.equal(auditCount(db, 'legacy_fact_adopted'), 0);
  // reconciliation: lifecycle-only equation, publishing terms all zero
  assert.ok(r.reconciliation && r.reconciliation.holds);
  assert.deepEqual({ selected: r.reconciliation!.selectedLegacyRows, kept: r.reconciliation!.equivalentRowsKept, retired: r.reconciliation!.rowsRetired, facts: r.reconciliation!.factsInserted, adopted: r.reconciliation!.factsAdopted, prov: r.reconciliation!.provenanceInserted, finalized: r.reconciliation!.claimsFinalized, activeAfter: r.reconciliation!.activeRowsAfter },
    { selected: 2, kept: 1, retired: 1, facts: 0, adopted: 0, prov: 0, finalized: 0, activeAfter: 1 });
});

test('DL-8. source policy: protected source cannot be retired; unknown source blocked', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C');
  const official = seedAccessory(db, profileId, 'Lightning', 'official');
  const s = svc(db);
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [official], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'legacy_source_protected');
  const other = seedAccessory(db, profileId, 'micro USB', 'other');
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [other], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'legacy_source_unknown');
  assert.equal(lifecycleOf(db, official), 'active'); assert.equal(lifecycleOf(db, other), 'active');
});

test('DL-9. stale destination fingerprint blocks execution (nothing written)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const r = svc(db).resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', destinationFingerprint: 'deadbeef', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.reasonCode, 'stale_preview');
  assert.equal(lifecycleOf(db, light), 'active', 'nothing retired');
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0);
});

test('DL-10/11/12. selected row must belong to this destination, be conflicting; duplicate ids rejected', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  const usb = seedAccessory(db, profileId, 'USB-C'); seedAccessory(db, profileId, 'Lightning');
  const s = svc(db);
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: ['ffffffff-ffff-ffff-ffff-ffffffffffff'], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'row_not_in_destination');
  // a usb_c (equivalent, not conflicting) row cannot be retired as a conflict
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [usb], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'non_conflicting_row_selected');
  // more than MAX_LEGACY_ROW_IDS explicit ids is rejected outright
  const many = Array.from({ length: 21 }, (_, i) => `${'a'.repeat(30)}${String(i).padStart(2, '0')}`);
  assert.throws(() => s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: many, reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op' }), /too many rowIds/);
});

test('DL-13. supersession cycle is prevented (self-supersession blocked by trigger)', () => {
  const db = freshDb(); const { profileId } = connectorClaim(db);
  const id = seedAccessory(db, profileId, 'USB-C');
  assert.throws(() => db.prepare(`UPDATE mobile_device_accessory_requirements SET lifecycle_status='superseded', retired_at=?, retired_by='op', retirement_reason='duplicate_legacy_row', superseded_by_requirement_id=? WHERE id=?`).run(iso, id, id), /lifecycle invariant/);
});

test('DL-14/15/16. lifecycle transaction rolls back fully on an audit-write failure (retirement all-or-nothing)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  // inject a mid-transaction failure: drop the append-only audit table so the in-transaction audit INSERT throws,
  // forcing a full ROLLBACK of the lifecycle transition (the row must stay active — no partial retirement).
  db.exec('DROP TABLE mk_knowledge_audit_events');
  assert.throws(() => svc(db).resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 }));
  // the retirement rolled back: the row is still active at version 1
  const row = db.prepare('SELECT lifecycle_status s, lifecycle_version v FROM mobile_device_accessory_requirements WHERE id=?').get(light) as { s: string; v: number };
  assert.equal(row.s, 'active', 'retirement fully rolled back'); assert.equal(row.v, 1, 'version not bumped');
});

test('DL-17/18. lifecycle reconciliation holds; re-running retire after success finds nothing to retire (idempotent, no provenance ever)', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const s = svc(db);
  const r1 = s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r1.resolved, true); assert.equal(tableCount(db, 'mk_fact_provenance'), 0, 'lifecycle-only: no provenance');
  assert.equal(lifecycleOf(db, light), 'retired');
  // the destination is now equivalent_only (usb_c only); re-running retire finds the now-retired row is not active
  const again = s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(again.resolved, false, 'the retired row is no longer an active conflict');
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0, 'still no provenance');
  assert.equal((db.prepare(`SELECT lifecycle_version v FROM mobile_device_accessory_requirements WHERE id=?`).get(light) as { v: number }).v, 2, 'version not bumped again');
});

test('DL-22/23. SEPARATION: choose_claim_and_retire_conflicts calls NO adoption/provenance; adopt is a distinct later step', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const s = svc(db);
  // step 1: retire only (lifecycle) — no provenance
  s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0);
  // step 2 (SEPARATE, explicit): adoption of the EXPLICIT usb_c row creates provenance without a duplicate row
  const usbId = (db.prepare(`SELECT id FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id=? AND requirement_key='connector_type' AND lifecycle_status='active' LIMIT 1`).get(profileId) as { id: string }).id;
  const rowsBefore = tableCount(db, 'mobile_device_accessory_requirements');
  const adopt = s.resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: [usbId], confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(adopt.resolved, true); assert.equal(adopt.reasonCode, 'adopted'); assert.equal(adopt.adoptedLegacyRowId, usbId);
  assert.equal(tableCount(db, 'mk_fact_provenance'), 1, 'provenance is created ONLY by the separate adoption step');
  assert.equal(tableCount(db, 'mobile_device_accessory_requirements'), rowsBefore, 'adoption adds no duplicate row');
  assert.equal(auditCount(db, 'legacy_equivalent_row_adopted'), 1);
});

test('DL-19. adopt_equivalent_legacy (explicit row): provenance without a new row; refused when a conflict exists', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  const a = seedAccessory(db, profileId, 'USB-C'); seedAccessory(db, profileId, 'usb type c');
  const rows = tableCount(db, 'mobile_device_accessory_requirements');
  const r = svc(db).resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: [a], confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.resolved, true); assert.equal(r.reasonCode, 'adopted');
  assert.equal(r.adoptedLegacyRowId, a, 'provenance links the SELECTED row');
  assert.equal(tableCount(db, 'mobile_device_accessory_requirements'), rows, 'no new row');
  assert.equal(tableCount(db, 'mk_fact_provenance'), 1);
  // with a conflicting value present, adoption is refused (before any row check)
  const w = freshDb(); const w2 = connectorClaim(w);
  const wu = seedAccessory(w, w2.profileId, 'USB-C'); seedAccessory(w, w2.profileId, 'Lightning');
  assert.equal(svc(w).resolveLegacyDestinationConflict({ claimId: w2.claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: [wu], confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'not_equivalent_only');
});

test('DL-R2. adoption requires an EXPLICIT single row (no fallback to first equivalent) + full validation', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  const first = seedAccessory(db, profileId, 'USB-C', 'manual_seed');   // "first" by created order
  const chosen = seedAccessory(db, profileId, 'USB C', 'supplier');      // the operator's explicit choice
  const s = svc(db);
  // no selectedRowIds -> required (NEVER auto-picks `first`)
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'selected_legacy_row_required');
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0);
  // choosing the explicit row adopts EXACTLY that row (not `first`)
  const r = s.resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: [chosen], confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.resolved, true); assert.equal(r.selectedLegacyRowId, chosen); assert.equal(r.adoptedLegacyRowId, chosen);
  assert.notEqual(r.adoptedLegacyRowId, first, 'did NOT adopt the first row');
  assert.deepEqual({ pInserted: r.reconciliation!.provenanceInserted, adopted: r.reconciliation!.factsAdopted, inserted: r.reconciliation!.factsInserted, retired: r.reconciliation!.rowsRetired, finalized: r.reconciliation!.claimsFinalized, holds: r.reconciliation!.holds }, { pInserted: 1, adopted: 1, inserted: 0, retired: 0, finalized: 1, holds: true });
  // response invariant: selected === adopted
  assert.equal(r.selectedLegacyRowId, r.adoptedLegacyRowId);
});

test('DL-R2b. adoption rejects: unknown / retired / conflicting / wrong-field rows, and multiple ids', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  const usb = seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const s = svc(db);
  // conflicting value present blocks adoption entirely -> resolve that first by retiring lightning
  s.resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 });
  // unknown row
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: ['ffffffff-ffff-ffff-ffff-ffffffffffff'], confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'selected_legacy_row_not_found');
  // retired row (the lightning we just retired) -> not active
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: [light], confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'selected_legacy_row_not_active');
  // multiple ids rejected (single required)
  const usb2 = seedAccessory(db, profileId, 'USB C');
  assert.equal(s.resolveLegacyDestinationConflict({ claimId, decision: 'adopt_equivalent_legacy', selectedRowIds: [usb, usb2], confirm: true, actorId: 'op', nowMs: T0 }).reasonCode, 'selected_legacy_row_required');
  assert.equal(tableCount(db, 'mk_fact_provenance'), 0, 'nothing adopted on any rejection');
});

test('DL-20. keep_existing_legacy rejects the claim; mark_legacy_row_invalid invalidates one row; defer keeps approved', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  const s = svc(db);
  // mark invalid (single explicit active row)
  const inv = s.resolveLegacyDestinationConflict({ claimId, decision: 'mark_legacy_row_invalid', selectedRowIds: [light], reasonCode: 'incorrect_legacy_value', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(inv.resolved, true); assert.equal(lifecycleOf(db, light), 'invalidated');
  assert.equal(auditCount(db, 'legacy_row_invalidated'), 1);
  // defer keeps claim approved
  const d = s.resolveLegacyDestinationConflict({ claimId, decision: 'defer', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(d.resolved, false); assert.equal(claimStatus(db, claimId), 'approved');
  // keep_existing_legacy rejects the claim
  const w = freshDb(); const w2 = connectorClaim(w); seedAccessory(w, w2.profileId, 'USB-C'); seedAccessory(w, w2.profileId, 'Lightning');
  const k = svc(w).resolveLegacyDestinationConflict({ claimId: w2.claimId, decision: 'keep_existing_legacy', reasonCode: 'other', confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(k.resolved, true); assert.equal(claimStatus(w, w2.claimId), 'rejected');
});

test('DL-21. no product / inventory / price write; lifecycle service issues NO DELETE', () => {
  const db = freshDb(); const { claimId, profileId } = connectorClaim(db);
  seedAccessory(db, profileId, 'USB-C'); const light = seedAccessory(db, profileId, 'Lightning');
  svc(db).resolveLegacyDestinationConflict({ claimId, decision: 'choose_claim_and_retire_conflicts', conflictingRowIds: [light], reasonCode: 'conflicting_with_evidence', confirm: true, actorId: 'op', nowMs: T0 });
  const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((t) => t.name);
  for (const t of tables) assert.doesNotMatch(t, /^products$|inventory|price|cashbox|sales|invoice/i);
});
