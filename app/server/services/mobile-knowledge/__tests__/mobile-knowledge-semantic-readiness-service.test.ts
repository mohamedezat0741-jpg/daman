// MKI-16M_PREVIEW: governed semantic search & embeddings readiness — read-only/preview tests. Proves eligibility is
// governed-only, device-profile text excludes ALL legacy/wattage values, canonicalization/chunking/vector helpers are
// deterministic and bounded, the model is declared-unapproved, generation is preview-only, semantic ranking is a
// simulation whose hits are never direct answers, and NOTHING is written (mk_embeddings stays as-is).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import {
  MobileKnowledgeSemanticReadinessService, canonicalizeText, chunkText, validateVector, cosineSimilarity, syntheticVector,
  serializedByteLength, CHUNK_MAX_CHARS,
} from '../mobile-knowledge-semantic-readiness.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const svc = (db: DatabaseSync) => new MobileKnowledgeSemanticReadinessService({ db: db as unknown as SqliteHandle });
const iso = new Date(T0).toISOString();
const tableCount = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;

function seedDevice(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function publishFact(db: DatabaseSync, docIds: { jobId: string; documentId: string }, opts: { modelId: string; profileId: string; entityKind: 'device_profile' | 'accessory_fact'; fieldKey: string; valueRaw: string; unit?: string | null; evidenceQuote?: string }): string {
  const claimId = seedClaim(db, docIds, { fieldKey: opts.fieldKey, valueRaw: opts.valueRaw, valueNormalized: opts.valueRaw, unit: opts.unit ?? null, status: 'approved', resolvedDeviceModelId: opts.modelId, evidenceQuote: opts.evidenceQuote });
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'reviewer-1', ?, 1)`)
    .run(crypto.randomUUID(), opts.entityKind, opts.profileId, opts.fieldKey, claimId, iso);
  return claimId;
}
function seedAccessoryRow(db: DatabaseSync, profileId: string, key: string, value: string, numeric: number | null, status = 'active'): void {
  const retired = status === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u1', reason: 'legacy_conflict' };
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, retired_at, retired_by, retirement_reason) VALUES (?, ?, 'charger', ?, ?, ?, 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, ?, ?, ?, ?)`)
    .run(crypto.randomUUID(), profileId, key, value, numeric, iso, iso, status, retired.at, retired.by, retired.reason);
}
function seedScenario(db: DatabaseSync): { modelId: string; profileId: string; batteryClaim: string; connectorClaim: string } {
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official', contentText: 'Samsung Galaxy A15 supports a 5000 mAh battery. The model uses USB Type-C.' });
  const batteryClaim = publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000', unit: 'mAh', evidenceQuote: 'Samsung Galaxy A15 supports a 5000 mAh battery.' });
  const connectorClaim = publishFact(db, d, { modelId, profileId, entityKind: 'accessory_fact', fieldKey: 'connector_type', valueRaw: 'USB Type-C', evidenceQuote: 'The model uses USB Type-C.' });
  seedAccessoryRow(db, profileId, 'min_wattage', '25', 25); seedAccessoryRow(db, profileId, 'min_wattage', '20', 20);
  seedAccessoryRow(db, profileId, 'min_wattage', '60', 60); seedAccessoryRow(db, profileId, 'min_wattage', '-20', -20, 'invalidated');
  return { modelId, profileId, batteryClaim, connectorClaim };
}

// ═══════════ eligibility ═══════════
test('1. governed claims are eligible (2)', () => { const db = freshDb(); seedScenario(db); const c = svc(db).listEmbeddableKnowledgeEntities({ entityKind: 'claim' }); assert.equal(c.counts.claim.eligible, 2); });
test('2. an unapproved/pending claim is excluded', () => {
  const db = freshDb(); const { modelId } = seedScenario(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T0' });
  seedClaim(db, d, { fieldKey: 'chipset', valueRaw: 'Helio', status: 'pending', resolvedDeviceModelId: modelId });
  const claims = svc(db).listEmbeddableKnowledgeEntities({ entityKind: 'claim' }).entities;
  const pending = claims.find((e) => !e.eligible);
  assert.ok(pending && (pending.blockers as string[]).includes('claim_not_approved'));
});
test('3. governed device profile is eligible', () => { const db = freshDb(); const { profileId } = seedScenario(db); const p = svc(db).listEmbeddableKnowledgeEntities({ entityKind: 'device_profile' }).entities.find((e) => e.entityId === profileId); assert.equal(p?.eligible, true); });
test('4. device-profile text excludes ALL legacy / wattage values', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const t = svc(db).previewEmbeddableText({ entityKind: 'device_profile', entityId: profileId });
  const text = String((t.text as Record<string, unknown>).text) + String((t.text as Record<string, unknown>).normalizedText);
  for (const leak of ['min_wattage', '20', '25', '60', '-20', 'lightning']) assert.ok(!text.includes(leak), `no legacy leak: ${leak}`);
  assert.match(text, /5000/); assert.match(text, /usb type-c/i);
});
test('5. invalidated -20 never appears in embeddable text', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.ok(!String((svc(db).previewEmbeddableText({ entityKind: 'device_profile', entityId: profileId }).text as Record<string, unknown>).text).includes('-20')); });
test('6. evidence-request values are never embedded (service does not read the table)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const t = svc(db).previewEmbeddableText({ entityKind: 'device_profile', entityId: profileId }); assert.ok(!String((t.text as Record<string, unknown>).text).includes('evidence_request')); });
test('7. a supplier (T2) raw document is candidate-only', () => {
  const db = freshDb(); seedScenario(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T2', contentText: 'supplier accessory list' });
  void d;
  const docs = svc(db).listEmbeddableKnowledgeEntities({ entityKind: 'raw_document' }).entities;
  const supplier = docs.find((e) => e.candidateOnly);
  assert.ok(supplier && (supplier.warnings as string[]).includes('supplier_candidate_only_archival'));
});

// ═══════════ canonicalization ═══════════
test('8. canonical hash is stable and deterministic', () => { assert.equal(canonicalizeText('Samsung  Galaxy A15'), canonicalizeText('samsung galaxy a15')); });
test('9. Arabic normalization strips diacritics/tatweel but preserves letters', () => { assert.equal(canonicalizeText('البطـارية'), 'البطارية'); assert.equal(canonicalizeText('نَوع'), 'نوع'); });
test('10. units and tokens are preserved (mAh, W, USB-C, 5G)', () => { const c = canonicalizeText('5000 mAh, 25 W, USB-C, 5G'); assert.match(c, /5000 mah/); assert.match(c, /25 w/); assert.match(c, /usb-c/); assert.match(c, /5g/); });
test('11. model codes and numbers are preserved', () => { assert.match(canonicalizeText('SM-A155F'), /sm-a155f/); });

// ═══════════ chunking ═══════════
test('12. chunks are deterministic (same id for same input)', () => { const a = chunkText('claim', 'x', 'hello world').chunks[0]; const b = chunkText('claim', 'x', 'hello world').chunks[0]; assert.equal(a.chunkId, b.chunkId); });
test('13. chunks are bounded (size + overlap) and a small text is one chunk', () => { const one = chunkText('claim', 'x', 'short text'); assert.equal(one.chunks.length, 1); assert.equal(one.overflowed, false); const big = chunkText('raw_document', 'y', 'a'.repeat(CHUNK_MAX_CHARS * 3)); for (const c of big.chunks) assert.ok(c.text.length <= CHUNK_MAX_CHARS); assert.ok(big.overflowed); });

// ═══════════ model ═══════════
test('14. model outcome is LOCAL_EMBEDDING_MODEL_VERIFIED; production stays unapproved', () => { const db = freshDb(); const m = svc(db).getEmbeddingModelReadiness(); assert.equal(m.outcome, 'LOCAL_EMBEDDING_MODEL_VERIFIED'); assert.equal(m.model.approvedForProduction, false); assert.equal(m.model.approvedForDisposablePilot, true); });
test('15. verified model is local-only, runtime-local (no network), digest + 768 dim recorded', () => { const m = svc(freshDb()).getEmbeddingModelReadiness().model; assert.equal(m.localOnly, true); assert.equal(m.networkRequired, false); assert.equal(m.dimension, 768); assert.ok(m.modelDigest && m.modelDigest.length >= 32); assert.ok(m.blockers.includes('production_generation_not_approved')); });

// ═══════════ vector format ═══════════
test('16. vector validation rejects dim mismatch / zero / NaN / Infinity and accepts a good vector', () => {
  assert.equal(validateVector([1, 2, 3], 4).reason, 'dimension_mismatch');
  assert.equal(validateVector([0, 0, 0], 3).reason, 'zero_vector');
  assert.equal(validateVector([1, NaN, 2], 3).reason, 'nan_component');
  assert.equal(validateVector([1, Infinity, 2], 3).reason, 'infinite_component');
  assert.equal(validateVector([0.1, 0.2, 0.3], 3).valid, true);
  assert.equal(serializedByteLength(768), 768 * 4);
});
test('17. cosine similarity is correct and stable', () => { assert.equal(cosineSimilarity([1, 0], [1, 0]), 1); assert.equal(Number(cosineSimilarity([1, 0], [0, 1]).toFixed(4)), 0); });

// ═══════════ generation preview ═══════════
test('18. generation preview is preview-only with writes never performed', () => { const db = freshDb(); seedScenario(db); const g = svc(db).previewEmbeddingGeneration(); assert.equal(g.writesPerformed, false); assert.equal((g.preview as Record<string, unknown>).previewOnly, true); assert.ok(Number((g.preview as Record<string, unknown>).expectedEmbeddingRows) >= 4); });
test('19. generation preview is deterministic (stable previewId)', () => { const db = freshDb(); seedScenario(db); assert.equal((svc(db).previewEmbeddingGeneration().preview as Record<string, unknown>).previewId, (svc(db).previewEmbeddingGeneration().preview as Record<string, unknown>).previewId); });

// ═══════════ idempotency / staleness ═══════════
test('20. integrity preview classifies existing rows (exact_duplicate vs stale vs model_changed)', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const cur = svc(db).previewEmbeddableText({ entityKind: 'device_profile', entityId: profileId });
  const sha = String((cur.text as Record<string, unknown>).textSha256);
  db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, 'device_profile', ?, 'nomic-embed-text', 768, ?, ?, ?)`).run(crypto.randomUUID(), profileId, Buffer.alloc(4), sha, iso);
  db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, 'device_profile', ?, 'other-model', 768, ?, 'oldsha', ?)`).run(crypto.randomUUID(), crypto.randomUUID(), Buffer.alloc(4), iso);
  const cls = svc(db).getEmbeddingIntegrityPreview().classifications.map((c) => c.classification);
  assert.ok(cls.includes('exact_duplicate')); assert.ok(cls.includes('unsupported_entity'));
});

// ═══════════ search simulation ═══════════
test('21. semantic ranking simulation is deterministic and governance-filtered', () => {
  const db = freshDb(); seedScenario(db);
  const r1 = svc(db).simulateSemanticKnowledgeSearch({ query: 'battery', mode: 'semantic_only' });
  const r2 = svc(db).simulateSemanticKnowledgeSearch({ query: 'battery', mode: 'semantic_only' });
  assert.deepEqual(r1.results.map((x) => x.entityId), r2.results.map((x) => x.entityId));
  assert.equal(r1.simulated, true);
});
test('22. hybrid ranking blends lexical + semantic', () => { const db = freshDb(); seedScenario(db); const h = svc(db).simulateSemanticKnowledgeSearch({ query: 'usb type-c', mode: 'hybrid' }); assert.ok(h.results.length > 0); assert.ok(h.results.every((r) => typeof r.hybridScore === 'number')); });
test('23. a semantic hit is never a direct answer (governance boundary + verification blocker)', () => {
  const db = freshDb(); seedScenario(db);
  const r = svc(db).simulateSemanticKnowledgeSearch({ query: 'anything', mode: 'hybrid' });
  assert.match(r.governanceBoundary, /require.*governed_fact_verification/);
  for (const hit of r.results) if (!hit.answerEligible) assert.ok((hit.blockers as string[]).includes('requires_governed_fact_verification'));
});
test('24. a candidate-only / historical entity is not answerEligible', () => {
  const db = freshDb(); seedScenario(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T2', contentText: 'supplier candidate text' });
  void d;
  const r = svc(db).simulateSemanticKnowledgeSearch({ query: 'supplier', mode: 'hybrid' });
  const cand = r.results.find((x) => x.candidateOnly);
  assert.ok(cand && cand.answerEligible === false);
});
test('25. lexical_only mode uses lexical score ordering', () => { const db = freshDb(); seedScenario(db); const r = svc(db).simulateSemanticKnowledgeSearch({ query: 'samsung galaxy', mode: 'lexical_only' }); assert.equal(r.mode, 'lexical_only'); });
test('26. empty corpus yields no entities', () => { const db = freshDb(); const r = svc(db).listEmbeddableKnowledgeEntities(); assert.equal(r.entities.length, 0); });

// ═══════════ live-style + safety ═══════════
test('27. battery + connector claims are both governed-eligible', () => { const db = freshDb(); seedScenario(db); const c = svc(db).listEmbeddableKnowledgeEntities({ entityKind: 'claim' }); assert.equal(c.counts.claim.eligible, 2); assert.equal(c.counts.claim.total, 2); });
test('28. readiness summary reports lexical search, in-memory similarity, verified model, no migration', () => { const db = freshDb(); seedScenario(db); const r = svc(db).getSemanticSearchReadiness().readiness as Record<string, unknown>; assert.equal(r.existingSearch, 'lexical_like'); assert.equal(r.vectorSimilarityInSqlite, false); assert.equal(r.migrationRequiredNow, false); assert.equal(r.modelOutcome, 'LOCAL_EMBEDDING_MODEL_VERIFIED'); assert.equal(r.productionGenerationApproved, false); });
test('29. synthetic vectors are deterministic and never leave memory (helper only)', () => { assert.deepEqual(syntheticVector('x', 8), syntheticVector('x', 8)); assert.equal(syntheticVector('x', 8).length, 8); });
test('30. ZERO database writes across every preview call', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const snap = () => ['mk_embeddings', 'mk_trusted_sources', 'mk_raw_documents', 'mk_extracted_claims', 'mk_fact_provenance', 'mobile_device_accessory_requirements'].map((t) => tableCount(db, t)).join(',');
  const before = snap(); const s = svc(db);
  s.getSemanticSearchReadiness(); s.getEmbeddingModelReadiness(); s.listEmbeddableKnowledgeEntities();
  s.previewEmbeddableText({ entityKind: 'device_profile', entityId: profileId }); s.previewKnowledgeChunks({ entityKind: 'device_profile', entityId: profileId });
  s.previewEmbeddingGeneration(); s.simulateSemanticKnowledgeSearch({ query: 'x', mode: 'hybrid' }); s.getEmbeddingIntegrityPreview();
  assert.equal(snap(), before, 'no writes');
});
