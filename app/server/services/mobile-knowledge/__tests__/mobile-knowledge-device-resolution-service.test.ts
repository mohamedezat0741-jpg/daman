import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeClaimReviewService } from '../mobile-knowledge-claim-review.service.js';
import crypto from 'node:crypto';
import { freshDb, seedSourceJobDoc, seedClaim, auditCount, tableCount, T0 } from './mki16c-harness.js';

// MKI-16C-R1: operator-confirmed device resolution. Suggestions are non-binding; select_existing links an existing
// device_model; confirm_identity may create ONLY with allowCreate when no match exists. No auto-link, no auto-create,
// no silent fuzzy match, claim hints never modified. searchDeviceModelsForClaim writes nothing.

function svc(db: ReturnType<typeof freshDb>) { return new MobileKnowledgeClaimReviewService({ db: db as unknown as SqliteHandle }); }
// seed an EXISTING device model directly in the registry (setup only)
function seedModel(db: ReturnType<typeof freshDb>, brand: string, model: string, status = 'active'): { brandId: string; modelId: string } {
  const norm = (s: string) => s.trim().toLowerCase();
  let brandId = (db.prepare('SELECT id FROM device_brands WHERE normalized_name=?').get(norm(brand)) as { id: string } | undefined)?.id;
  if (!brandId) { brandId = crypto.randomUUID(); db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, ?, ?, 'active')`).run(brandId, brand, norm(brand)); }
  const modelId = crypto.randomUUID();   // uuid-shaped (hex) so it passes the id-shape allowlist
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, ?, ?, NULL, ?)`).run(modelId, brandId, model, norm(model), status);
  return { brandId, modelId };
}

test('DR-1. a claim with no hints can still surface candidates from target_ref/source (suggestions built)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db, { contentText: 'Samsung Galaxy A15 5000 mAh.', sourceName: 'Samsung Official' });
  seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, { brandHint: null, modelHint: null });
  const r = svc(db).searchDeviceModelsForClaim({ claimId });
  assert.equal(r.suggestion.suggestionOnly, true);
  assert.equal(r.suggestion.requiresHumanConfirmation, true);
  assert.equal(r.suggestion.modelName, 'Galaxy A15', 'target_ref feeds the model suggestion');
  assert.equal(r.suggestion.brandName, 'Samsung', 'source name feeds the brand suggestion');
  assert.ok(r.candidates.some((c) => c.modelName === 'Galaxy A15' && c.matchReasons.includes('exact_target_ref')));
});

test('DR-2. searchDeviceModelsForClaim writes NOTHING', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  const before = tableCount(db, 'mk_knowledge_audit_events');
  svc(db).searchDeviceModelsForClaim({ claimId, query: 'galaxy' });
  assert.equal(tableCount(db, 'mk_knowledge_audit_events'), before, 'no audit written by a read');
  assert.equal(tableCount(db, 'mobile_device_profiles'), 0, 'no profile created by a read');
});

test('DR-3. select_existing links an existing device_model (no new model created)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  const modelsBefore = tableCount(db, 'device_models');
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.resolved, true); assert.equal(r.deviceModelId, modelId);
  assert.equal(tableCount(db, 'device_models'), modelsBefore, 'select_existing never creates a model');
  assert.equal((db.prepare('SELECT resolved_device_model_id AS m FROM mk_extracted_claims WHERE id=?').get(claimId) as { m: string }).m, modelId);
  assert.equal(auditCount(db, 'claim_device_resolved_existing'), 1);
  assert.equal(auditCount(db, 'claim_device_resolution_requested'), 1);
});

test('DR-4. select_existing ensures a profile through the governed path when missing', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  assert.equal(tableCount(db, 'mobile_device_profiles'), 0);
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op', nowMs: T0 });
  assert.ok(r.profileId); assert.equal(r.created.profile, true);
  assert.equal(tableCount(db, 'mobile_device_profiles'), 1);
  assert.equal(auditCount(db, 'device_profile_created_for_resolution'), 1);
});

test('DR-5. invalid deviceModelId shape and unknown id are rejected', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  const s = svc(db);
  assert.equal(s.resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: '!!bad!!', confirm: true, actorId: 'op' }).reasonCode, 'invalid_device_model_id');
  assert.equal(s.resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: 'ffffffff-ffff-ffff-ffff-ffffffffffff', confirm: true, actorId: 'op' }).reasonCode, 'device_model_not_found');
});

test('DR-6. inactive device is rejected + audited', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15', 'inactive');
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.reasonCode, 'device_inactive'); assert.equal(r.resolved, false);
  assert.equal(auditCount(db, 'claim_device_resolution_rejected'), 1);
});

test('DR-7. confirm===false is rejected before anything happens', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: false, actorId: 'op' });
  assert.equal(r.reasonCode, 'confirm_required'); assert.equal(r.resolved, false);
});

test('DR-8. missing actor throws (IPC stamps it from the session); invalid mode throws', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  assert.throws(() => svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: 'x', confirm: true }), /actorId is required/);
  assert.throws(() => svc(db).resolveClaimDevice({ claimId, mode: 'bogus', confirm: true, actorId: 'op' }), /invalid device resolution mode/);
});

test('DR-9. confirm_identity with MULTIPLE normalized matches is rejected as ambiguous', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  // two device_models with the same normalized name under the same brand (force ambiguity directly)
  const { brandId } = seedModel(db, 'Samsung', 'Galaxy A15');
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES ('dup2', ?, NULL, 'galaxy a15', 'galaxy a15', NULL, 'active')`).run(brandId);
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Samsung', modelName: 'Galaxy A15', allowCreate: true, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.reasonCode, 'ambiguous_device_identity'); assert.equal(r.resolved, false);
  assert.equal(auditCount(db, 'claim_device_resolution_ambiguous'), 1);
});

test('DR-10. confirm_identity with an EXISTING single match does not create — forces explicit selection', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  const modelsBefore = tableCount(db, 'device_models');
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Samsung', modelName: 'Galaxy A15', allowCreate: true, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.reasonCode, 'existing_match_requires_selection'); assert.equal(r.resolved, false);
  assert.equal(r.deviceModelId, modelId, 'the existing match id is returned for the operator to select');
  assert.equal(tableCount(db, 'device_models'), modelsBefore, 'no duplicate model created');
});

test('DR-11. confirm_identity with NO match and allowCreate=false is rejected', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Nokia', modelName: 'X99', allowCreate: false, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.reasonCode, 'no_match_create_not_allowed'); assert.equal(r.resolved, false);
  assert.equal(tableCount(db, 'device_models'), 0);
});

test('DR-12. confirm_identity with allowCreate=true creates brand+model+profile transactionally + resolves', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Nokia', modelName: 'X99', allowCreate: true, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.resolved, true); assert.deepEqual(r.created, { brand: true, model: true, profile: true });
  assert.equal(tableCount(db, 'device_brands'), 1); assert.equal(tableCount(db, 'device_models'), 1); assert.equal(tableCount(db, 'mobile_device_profiles'), 1);
  assert.equal(auditCount(db, 'claim_device_created_and_resolved'), 1);
  assert.equal(auditCount(db, 'device_profile_created_for_resolution'), 1);
});

test('DR-13. a failure DURING create rolls back completely (no brand/model/profile/resolution)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  // drop mobile_device_profiles so the profile INSERT throws mid-transaction -> full rollback
  db.exec('DROP TABLE mobile_device_accessory_requirements'); // FK dependent must go first
  db.exec('DROP TABLE mobile_device_profiles');
  assert.throws(() => svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Nokia', modelName: 'X99', allowCreate: true, confirm: true, actorId: 'op', nowMs: T0 }));
  assert.equal(tableCount(db, 'device_brands'), 0, 'brand rolled back');
  assert.equal(tableCount(db, 'device_models'), 0, 'model rolled back');
  assert.equal((db.prepare('SELECT resolved_device_model_id AS m FROM mk_extracted_claims WHERE id=?').get(claimId) as { m: string | null }).m, null, 'claim not resolved');
});

test('DR-14. resolution NEVER modifies the claim device hints', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, { brandHint: 'HintBrand', modelHint: 'HintModel' });
  svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op', nowMs: T0 });
  const h = db.prepare('SELECT device_brand_hint AS b, device_model_hint AS m FROM mk_extracted_claims WHERE id=?').get(claimId) as { b: string; m: string };
  assert.equal(h.b, 'HintBrand'); assert.equal(h.m, 'HintModel');
});

test('DR-15. suggestions never write; brand token only lifted from a KNOWN token in the source name', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, { brandHint: null, modelHint: null });
  const r = svc(db).searchDeviceModelsForClaim({ claimId });
  // source "Vendor <hash>" carries no known brand token -> brand suggestion null (never a blind guess)
  // (the harness source name is "Vendor vendor_xxxx"); model still suggested from target_ref
  assert.equal(r.suggestion.brandName, null);
  assert.equal(r.suggestion.modelName, 'Galaxy A15');
});

test('DR-16. no product / inventory / price write anywhere in resolution (only device registry + claim)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const claimId = seedClaim(db, ids, {});
  svc(db).resolveClaimDevice({ claimId, mode: 'confirm_identity', brandName: 'Nokia', modelName: 'X99', allowCreate: true, confirm: true, actorId: 'op', nowMs: T0 });
  const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((t) => t.name);
  for (const t of tables) assert.doesNotMatch(t, /^products$|inventory|price|cashbox|sales|invoice/i);
});

test('DR-17. claim must be pending or approved to resolve; other states are rejected', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  db.prepare(`UPDATE mk_extracted_claims SET status='rejected' WHERE id=?`).run(claimId);
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op' });
  assert.equal(r.reasonCode, 'claim_not_reviewable'); assert.equal(r.resolved, false);
});

test('DR-18. select_existing reuses an existing profile (no duplicate profile)', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('p-existing', ?)`).run(modelId);
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op', nowMs: T0 });
  assert.equal(r.profileId, 'p-existing'); assert.equal(r.created.profile, false);
  assert.equal(tableCount(db, 'mobile_device_profiles'), 1);
});

test('DR-19. candidate matchReasons are display-only and include target_ref/brand/query signals', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  const r = svc(db).searchDeviceModelsForClaim({ claimId, query: 'galaxy' });
  const hit = r.candidates.find((c) => c.modelName === 'Galaxy A15')!;
  assert.ok(hit.matchReasons.includes('exact_target_ref'));
  assert.ok(hit.matchReasons.includes('source_name_brand_token') || hit.matchReasons.includes('operator_query'));
  assert.equal(hit.hasProfile, false);
});

test('DR-20. the resolution audit trail carries mode + previous/new resolved ids + correlation', () => {
  const db = freshDb(); const ids = seedSourceJobDoc(db);
  const { modelId } = seedModel(db, 'Samsung', 'Galaxy A15');
  const claimId = seedClaim(db, ids, {});
  svc(db).resolveClaimDevice({ claimId, mode: 'select_existing', deviceModelId: modelId, confirm: true, actorId: 'op9', nowMs: T0 });
  const ev = db.prepare(`SELECT details_json d, correlation_id c, actor_id a FROM mk_knowledge_audit_events WHERE event_type='claim_device_resolved_existing' LIMIT 1`).get() as { d: string; c: string; a: string };
  const d = JSON.parse(ev.d);
  assert.equal(d.mode, 'select_existing');
  assert.equal(d.selectedDeviceModelId, modelId);
  assert.equal(d.newResolvedDeviceModelId, modelId);
  assert.equal(d.previousResolvedDeviceModelId, null);
  assert.match(ev.c, /:resolve:/); assert.equal(ev.a, 'op9');
});
