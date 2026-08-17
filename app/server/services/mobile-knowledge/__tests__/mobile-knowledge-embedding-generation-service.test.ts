// MKI-16M-R2: controlled governed embedding generation — offline tests. A DETERMINISTIC fake embedder + an in-memory
// DISPOSABLE DB prove the closed write path WITHOUT any network and WITHOUT touching the Dev DB: exactly three
// governed entities are written, the synthetic raw document + legacy values are excluded, the model identity /
// preview fingerprint / entity allowlist / confirm / actor are all enforced, the batch is all-or-nothing, and a
// retry is an audit-free no-op.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeEmbeddingGenerationService, R2_MODEL_ID, R2_MODEL_DIGEST, R2_DIMENSION } from '../mobile-knowledge-embedding-generation.service.js';
import { syntheticVector } from '../mobile-knowledge-semantic-readiness.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const embedFn = async (text: string): Promise<number[]> => syntheticVector(text, R2_DIMENSION).map((x) => x + 0.5); // non-zero, dim 768
const svc = (db: DatabaseSync) => new MobileKnowledgeEmbeddingGenerationService({ db: db as unknown as SqliteHandle, embedFn });
const auditCount = (db: DatabaseSync): number => (db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events`).get() as { n: number }).n;
const embCount = (db: DatabaseSync): number => (db.prepare(`SELECT COUNT(*) n FROM mk_embeddings`).get() as { n: number }).n;

function seedGoverned(db: DatabaseSync): { profileId: string; batteryClaim: string; connectorClaim: string; docId: string } {
  const brandId = crypto.randomUUID(), modelId = crypto.randomUUID(), profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  const d = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official', contentText: 'Samsung Galaxy A15 supports a 5000 mAh battery. The model uses USB Type-C. Synthetic local test fixture.' });
  const pub = (fieldKey: string, entityKind: 'device_profile' | 'accessory_fact', valueRaw: string, unit: string | null, quote: string): string => {
    const claimId = seedClaim(db, d, { fieldKey, valueRaw, valueNormalized: valueRaw, unit, status: 'approved', resolvedDeviceModelId: modelId, evidenceQuote: quote });
    db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'reviewer-1', ?, 1)`).run(crypto.randomUUID(), entityKind, profileId, fieldKey, claimId, iso);
    return claimId;
  };
  const batteryClaim = pub('battery_mah', 'device_profile', '5000', 'mAh', 'Samsung Galaxy A15 supports a 5000 mAh battery.');
  const connectorClaim = pub('connector_type', 'accessory_fact', 'USB Type-C', null, 'The model uses USB Type-C.');
  for (const [v, n] of [['25', 25], ['20', 20], ['60', 60]] as Array<[string, number]>) db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status) VALUES (?, ?, 'charger', 'min_wattage', ?, ?, 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, 'active')`).run(crypto.randomUUID(), profileId, v, n, iso, iso);
  return { profileId, batteryClaim, connectorClaim, docId: d.documentId };
}
const approve = (svcInst: MobileKnowledgeEmbeddingGenerationService, overrides: Record<string, unknown> = {}) => {
  const p = svcInst.buildExecutionPreview();
  return { previewFingerprint: p.previewFingerprint, approvedEntityIds: p.entities.map((e) => ({ entityKind: e.entityKind, entityId: e.entityId })), model: R2_MODEL_ID, modelDigest: R2_MODEL_DIGEST, dimension: R2_DIMENSION, actorId: 'operator:test', confirm: true, nowMs: T0, ...overrides };
};

test('1. preview lists exactly 3 governed entities and excludes the synthetic raw document', () => {
  const db = freshDb(); seedGoverned(db);
  const p = svc(db).buildExecutionPreview();
  assert.equal(p.entities.length, 3);
  assert.deepEqual([...new Set(p.entities.map((e) => e.entityKind))].sort(), ['claim', 'device_profile']);
  assert.equal(p.excludedEntities.length, 1);
  assert.equal(p.excludedEntities[0].entityKind, 'raw_document');
  assert.match(p.excludedEntities[0].reason, /synthetic|raw_document/);
  assert.equal(p.expectedRowsInserted, 3);
});
test('2. a wrong model / digest / dimension is blocked', async () => {
  const db = freshDb(); seedGoverned(db); const s = svc(db);
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { modelDigest: 'deadbeef' }))).reason, 'BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED');
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { dimension: 512 }))).reason, 'BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED');
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { model: 'other' }))).reason, 'BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED');
});
test('3. confirm + actor are required', async () => {
  const db = freshDb(); seedGoverned(db); const s = svc(db);
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { confirm: false }))).reason, 'confirmation_required');
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { actorId: '' }))).reason, 'actor_required');
});
test('4. a fingerprint or allowlist mismatch is blocked', async () => {
  const db = freshDb(); seedGoverned(db); const s = svc(db);
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { previewFingerprint: 'x'.repeat(32) }))).reason, 'BLOCKED_MKI16M_R2_ELIGIBILITY_DRIFT');
  assert.equal((await s.generateApprovedKnowledgeEmbeddings(approve(s, { approvedEntityIds: [{ entityKind: 'claim', entityId: 'nope' }] }))).reason, 'BLOCKED_MKI16M_R2_ENTITY_ALLOWLIST_MISMATCH');
});
test('5. happy path inserts exactly 3 rows (2 claim + 1 device_profile, 0 raw_document); Float32 768', async () => {
  const db = freshDb(); seedGoverned(db); const s = svc(db);
  const r = await s.generateApprovedKnowledgeEmbeddings(approve(s));
  assert.equal(r.ok, true); assert.equal(r.inserted, 3); assert.equal(embCount(db), 3);
  const byKind = db.prepare(`SELECT entity_kind ek, COUNT(*) n, MIN(dim) dim, MIN(length(vector)) blob FROM mk_embeddings GROUP BY entity_kind`).all() as Array<Record<string, number | string>>;
  const kinds = Object.fromEntries(byKind.map((x) => [x.ek, x.n]));
  assert.equal(kinds.claim, 2); assert.equal(kinds.device_profile, 1); assert.equal(kinds.raw_document, undefined);
  for (const x of byKind) { assert.equal(x.dim, 768); assert.equal(x.blob, 768 * 4); }
});
test('6. the model is nomic-embed-text for every row and text_sha is recorded', async () => {
  const db = freshDb(); seedGoverned(db); const s = svc(db); await s.generateApprovedKnowledgeEmbeddings(approve(s));
  const rows = db.prepare(`SELECT model, text_sha256 sha FROM mk_embeddings`).all() as Array<{ model: string; sha: string }>;
  for (const r of rows) { assert.equal(r.model, R2_MODEL_ID); assert.ok(r.sha && r.sha.length === 64); }
});
test('7. audit records exactly 1 requested + 3 created + 1 reconciliation on first run', async () => {
  const db = freshDb(); seedGoverned(db); const before = auditCount(db); const s = svc(db);
  await s.generateApprovedKnowledgeEmbeddings(approve(s));
  assert.equal(auditCount(db) - before, 5);
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='embedding_created'`).get() as { n: number }).n, 3);
});
test('8. idempotent retry inserts 0 and is an audit-free no-op', async () => {
  const db = freshDb(); seedGoverned(db); const s = svc(db);
  await s.generateApprovedKnowledgeEmbeddings(approve(s));
  const auditAfterFirst = auditCount(db);
  const retry = await s.generateApprovedKnowledgeEmbeddings(approve(s));
  assert.equal(retry.inserted, 0); assert.equal(retry.duplicates, 3); assert.equal(retry.reason, 'noop_all_exact_duplicates');
  assert.equal(embCount(db), 3); assert.equal(auditCount(db), auditAfterFirst, 'no new audit on no-op');
});
test('9. a differing stored row is a stale block (never overwritten)', async () => {
  const db = freshDb(); const { profileId } = seedGoverned(db); const s = svc(db);
  // pre-insert a device_profile embedding with a DIFFERENT text sha
  db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, 'device_profile', ?, ?, 768, ?, 'oldsha', ?)`).run(crypto.randomUUID(), profileId, R2_MODEL_ID, Buffer.alloc(3072), iso);
  const r = await s.generateApprovedKnowledgeEmbeddings(approve(s));
  assert.equal(r.reason, 'BLOCKED_MKI16M_R2_STALE_EXISTING_ROW');
  assert.equal(embCount(db), 1, 'no new rows written on a stale block');
});
test('10. a legacy leak in an allowlisted entity text is refused (defence in depth)', async () => {
  const db = freshDb(); const { connectorClaim } = seedGoverned(db); const s = svc(db);
  // corrupt an EXISTING allowlisted claim's evidence text with a forbidden token (keeps the entity count at 3)
  db.prepare(`UPDATE mk_extracted_claims SET evidence_quote_raw='The model uses lightning connector' WHERE id=?`).run(connectorClaim);
  await assert.rejects(() => s.generateApprovedKnowledgeEmbeddings(approve(s)), /legacy_leak_detected/);
  assert.equal(embCount(db), 0, 'nothing written when a leak is detected');
});
test('11. an invalid vector from the embedder aborts before any write', async () => {
  const db = freshDb(); seedGoverned(db);
  const badSvc = new MobileKnowledgeEmbeddingGenerationService({ db: db as unknown as SqliteHandle, embedFn: async () => new Array(768).fill(0) });
  const r = await badSvc.generateApprovedKnowledgeEmbeddings(approve(badSvc));
  assert.match(String(r.reason), /vector_invalid/); assert.equal(embCount(db), 0);
});
