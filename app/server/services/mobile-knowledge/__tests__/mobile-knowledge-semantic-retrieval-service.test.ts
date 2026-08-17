// MKI-16N: governed semantic retrieval — tests. Offline mechanics use an injected deterministic embedder + runtime
// check over an in-memory DISPOSABLE DB (no network, no Dev DB). A skip-guarded real block runs the five live queries
// against the local Ollama runtime when present. Proves the query contract, the runtime lexical-fallback, semantic
// decode / corrupt / stale / orphan / model-mismatch handling, closed hybrid weights, the governance post-filter,
// and that the FINAL answer is always MKI-16L-governed — with ZERO writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeSemanticRetrievalService, CLOSED_HYBRID_CONFIG, type EmbedFn, type RuntimeCheck } from '../mobile-knowledge-semantic-retrieval.service.js';
import { MobileKnowledgeSemanticReadinessService, serializeVectorFloat32LE, syntheticVector } from '../mobile-knowledge-semantic-readiness.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const DIM = 768, MODEL = 'nomic-embed-text';
const fakeEmbed: EmbedFn = async (t) => syntheticVector(t, DIM).map((x) => x + 0.5);
const okRuntime: RuntimeCheck = async () => ({ valid: true, digest: 'a'.repeat(64), dimension: DIM, reason: 'ok' });
const svc = (db: DatabaseSync, over?: { embedFn?: EmbedFn; runtimeCheck?: RuntimeCheck }) => new MobileKnowledgeSemanticRetrievalService({ db: db as unknown as SqliteHandle, embedFn: over?.embedFn ?? fakeEmbed, runtimeCheck: over?.runtimeCheck ?? okRuntime });
const readiness = (db: DatabaseSync) => new MobileKnowledgeSemanticReadinessService({ db: db as unknown as SqliteHandle });
const embCount = (db: DatabaseSync): number => (db.prepare(`SELECT COUNT(*) n FROM mk_embeddings`).get() as { n: number }).n;

function seedGoverned(db: DatabaseSync): { profileId: string; batteryClaim: string; connectorClaim: string; docId: string } {
  const brandId = crypto.randomUUID(), modelId = crypto.randomUUID(), profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  const d = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official', contentText: 'Samsung Galaxy A15 supports a 5000 mAh battery. The model uses USB Type-C.' });
  const pub = (fieldKey: string, entityKind: 'device_profile' | 'accessory_fact', valueRaw: string, unit: string | null, quote: string): string => {
    const claimId = seedClaim(db, d, { fieldKey, valueRaw, valueNormalized: valueRaw, unit, status: 'approved', resolvedDeviceModelId: modelId, evidenceQuote: quote });
    db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), entityKind, profileId, fieldKey, claimId, iso);
    return claimId;
  };
  const batteryClaim = pub('battery_mah', 'device_profile', '5000', 'mAh', 'Samsung Galaxy A15 supports a 5000 mAh battery.');
  const connectorClaim = pub('connector_type', 'accessory_fact', 'USB Type-C', null, 'The model uses USB Type-C.');
  for (const [v, n] of [['25', 25], ['20', 20], ['60', 60]] as Array<[string, number]>) db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status) VALUES (?, ?, 'charger', 'min_wattage', ?, ?, 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, 'active')`).run(crypto.randomUUID(), profileId, v, n, iso, iso);
  return { profileId, batteryClaim, connectorClaim, docId: d.documentId };
}
function storeEmb(db: DatabaseSync, kind: string, id: string, opts?: { sha?: string; model?: string; blobLen?: number; vec?: number[] }): void {
  const cur = readiness(db).previewEmbeddableText({ entityKind: kind, entityId: id }).text as Record<string, unknown> | null;
  const sha = opts?.sha ?? String(cur?.textSha256 ?? 'nosha');
  const bytes = opts?.blobLen != null ? new Uint8Array(opts.blobLen) : serializeVectorFloat32LE(opts?.vec ?? syntheticVector(String(cur?.normalizedText ?? id), DIM).map((x) => x + 0.5));
  db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), kind, id, opts?.model ?? MODEL, DIM, bytes, sha, iso);
}
function seedFullCorpus(db: DatabaseSync) { const s = seedGoverned(db); storeEmb(db, 'claim', s.batteryClaim); storeEmb(db, 'claim', s.connectorClaim); storeEmb(db, 'device_profile', s.profileId); return s; }

// ═══════════ query contract ═══════════
test('1. empty query is rejected', async () => { const db = freshDb(); seedFullCorpus(db); assert.equal((await svc(db).searchGovernedKnowledge({ query: '  ' })).reason, 'empty_query'); });
test('2. an over-long query is rejected', async () => { const db = freshDb(); seedFullCorpus(db); assert.equal((await svc(db).searchGovernedKnowledge({ query: 'x'.repeat(600) })).reason, 'query_too_long'); });
test('3. an unknown field is rejected', async () => { const db = freshDb(); seedFullCorpus(db); assert.equal((await svc(db).searchGovernedKnowledge({ query: 'q', fieldKey: 'quantum' })).reason, 'unknown_field'); });
test('4. an unknown entity kind is rejected', async () => { const db = freshDb(); seedFullCorpus(db); assert.equal((await svc(db).searchGovernedKnowledge({ query: 'q', entityKinds: ['product'] })).reason, 'unknown_entity_kind'); });

// ═══════════ runtime / fallback ═══════════
test('5. a valid runtime runs hybrid retrieval', async () => { const db = freshDb(); seedFullCorpus(db); const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' }); assert.equal(r.effectiveMode, 'hybrid'); assert.equal(r.fallbackUsed, false); assert.ok(r.results.length > 0); });
test('6. a runtime identity mismatch falls back to lexical_only with a warning', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const r = await svc(db, { runtimeCheck: async () => ({ valid: false, digest: 'bad', dimension: null, reason: 'semantic_runtime_identity_mismatch' }) }).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' });
  assert.equal(r.effectiveMode, 'lexical_only'); assert.equal(r.fallbackUsed, true); assert.ok(r.warnings.includes('semantic_runtime_identity_mismatch'));
});
test('7. an unreachable runtime falls back to lexical_only', async () => { const db = freshDb(); seedFullCorpus(db); const r = await svc(db, { runtimeCheck: async () => ({ valid: false, digest: null, dimension: null, reason: 'runtime_unreachable' }) }).searchGovernedKnowledge({ query: 'battery', mode: 'semantic_only' }); assert.equal(r.effectiveMode, 'lexical_only'); assert.equal(r.fallbackUsed, true); });
test('8. a failing embedder falls back to lexical_only', async () => { const db = freshDb(); seedFullCorpus(db); const r = await svc(db, { embedFn: async () => { throw new Error('down'); } }).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' }); assert.equal(r.effectiveMode, 'lexical_only'); assert.ok(r.warnings.includes('query_embedding_failed_lexical_fallback')); });
test('9. an invalid query vector (zeros) falls back to lexical_only', async () => { const db = freshDb(); seedFullCorpus(db); const r = await svc(db, { embedFn: async () => new Array(DIM).fill(0) }).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' }); assert.equal(r.effectiveMode, 'lexical_only'); assert.ok(r.warnings.some((w) => w.includes('query_vector_invalid'))); });
test('10. lexical_only never probes the runtime', async () => { const db = freshDb(); seedFullCorpus(db); let probed = false; const r = await svc(db, { runtimeCheck: async () => { probed = true; return { valid: true, digest: 'x', dimension: DIM, reason: 'ok' }; } }).searchGovernedKnowledge({ query: 'battery', mode: 'lexical_only' }); assert.equal(r.effectiveMode, 'lexical_only'); assert.equal(probed, false); });

// ═══════════ semantic decode / integrity ═══════════
test('11. a corrupt BLOB is skipped with a warning', async () => {
  const db = freshDb(); const s = seedGoverned(db); storeEmb(db, 'claim', s.batteryClaim); storeEmb(db, 'device_profile', s.profileId, { blobLen: 100 });
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid', currentOnly: false });
  assert.ok(r.warnings.includes('corrupt_embedding_skipped'));
  assert.ok(!r.results.some((x) => x.entityKind === 'device_profile'));
});
test('12. a stale embedding is not answer-eligible', async () => {
  const db = freshDb(); const s = seedGoverned(db); storeEmb(db, 'claim', s.batteryClaim, { sha: 'stale-sha' });
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid', currentOnly: false });
  const row = r.results.find((x) => x.entityId === s.batteryClaim);
  assert.ok(row && row.answerEligible === false && row.blockers.includes('stale_embedding'));
});
test('13. an orphan embedding (unknown entity) is excluded / not eligible', async () => {
  const db = freshDb(); seedGoverned(db); storeEmb(db, 'claim', crypto.randomUUID(), { sha: 'x' });
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid', currentOnly: false });
  const orphan = r.results.find((x) => x.blockers.includes('orphan_embedding'));
  if (orphan) assert.equal(orphan.answerEligible, false);
  assert.ok(!r.results.some((x) => x.answerEligible && x.blockers.includes('orphan_embedding')));
});
test('14. a different-model row is excluded from the corpus', async () => {
  const db = freshDb(); const s = seedGoverned(db); storeEmb(db, 'claim', s.batteryClaim, { model: 'other-model' });
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid', currentOnly: false });
  assert.equal(r.results.length, 0, 'the wrong-model row is not read');
});
test('15. ranking is deterministic and bounded', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const a = await svc(db).searchGovernedKnowledge({ query: 'device', mode: 'hybrid', limit: 2 });
  const b = await svc(db).searchGovernedKnowledge({ query: 'device', mode: 'hybrid', limit: 2 });
  assert.deepEqual(a.results.map((x) => x.entityId), b.results.map((x) => x.entityId));
  assert.ok(a.results.length <= 2);
  a.results.forEach((x, i) => assert.equal(x.rank, i + 1));
});

// ═══════════ hybrid ═══════════
test('16. hybrid score blends lexical + normalized semantic; weights are the closed config', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' });
  assert.equal(r.hybridConfig.configVersion, 'closed_hybrid_config_v1');
  for (const x of r.results) assert.ok(Math.abs(x.hybridScore - (0.5 * x.lexicalScore + 0.5 * ((x.semanticScore + 1) / 2))) < 1e-3);
});
test('17. a renderer cannot change the weights', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid', lexicalWeight: 0.9, semanticWeight: 0.1 } as never);
  assert.equal(r.hybridConfig.lexicalWeight, 0.5); assert.equal(r.hybridConfig.semanticWeight, 0.5);
});
test('18. results are deduped by entity', async () => {
  const db = freshDb(); const s = seedGoverned(db); storeEmb(db, 'claim', s.batteryClaim);
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid', currentOnly: false });
  const keys = r.results.map((x) => `${x.entityKind}:${x.entityId}`);
  assert.equal(keys.length, new Set(keys).size);
});

// ═══════════ governance post-filter ═══════════
test('19. a current governed claim is answer-eligible', async () => {
  const db = freshDb(); const s = seedFullCorpus(db);
  const r = await svc(db).searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' });
  assert.ok(r.results.find((x) => x.entityId === s.batteryClaim)?.answerEligible);
});
test('20. a candidate-only (supplier T2) doc is excluded by default and never answer-eligible', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const d2 = seedSourceJobDoc(db, { trustTier: 'T2', contentText: 'supplier candidate content' });
  storeEmb(db, 'raw_document', d2.documentId);
  const def = await svc(db).searchGovernedKnowledge({ query: 'supplier', mode: 'hybrid' });
  assert.ok(!def.results.some((x) => x.entityId === d2.documentId), 'excluded by default');
  const inc = await svc(db).searchGovernedKnowledge({ query: 'supplier', mode: 'hybrid', includeCandidateOnly: true, currentOnly: false });
  const row = inc.results.find((x) => x.entityId === d2.documentId);
  assert.ok(row && row.answerEligible === false && row.blockers.includes('candidate_only'));
});
test('21. a synthetic (self-labeled test) document is never answer-eligible', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const d2 = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official', contentText: 'This is a synthetic local test document.' });
  storeEmb(db, 'raw_document', d2.documentId);
  const r = await svc(db).searchGovernedKnowledge({ query: 'synthetic document', mode: 'hybrid' });
  const row = r.results.find((x) => x.entityId === d2.documentId);
  assert.ok(row && row.answerEligible === false && row.blockers.includes('synthetic_production_ineligible'));
});
test('22. no Legacy/min_wattage entity ever appears in the corpus', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const r = await svc(db).searchGovernedKnowledge({ query: '25 watt charger', mode: 'hybrid', currentOnly: false });
  assert.ok(r.results.every((x) => !x.fieldKeys.includes('min_wattage')));
  assert.ok(r.results.every((x) => !x.snippet.includes('25') && !x.snippet.includes('-20')));
});

// ═══════════ observability + safety ═══════════
test('23. health reports valid rows and never persists query history', async () => {
  const db = freshDb(); seedFullCorpus(db);
  const h = svc(db).getSemanticSearchHealth().health as Record<string, unknown>;
  assert.equal(h.embeddingRows, 3); assert.equal(h.validRows, 3); assert.equal(h.staleRows, 0); assert.equal(h.orphanRows, 0);
  assert.equal(h.queryHistoryPersisted, false); assert.equal(h.telemetryPersisted, false);
});
test('24. ZERO writes across search / health / answer', async () => {
  const db = freshDb(); const s = seedFullCorpus(db);
  const snap = () => ['mk_embeddings', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_knowledge_audit_events', 'mobile_device_accessory_requirements'].map((t) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n).join(',');
  const before = snap(); const service = svc(db);
  await service.searchGovernedKnowledge({ query: 'battery', mode: 'hybrid' });
  await service.searchGovernedKnowledgeLexical({ query: 'connector' });
  service.getSemanticSearchHealth();
  await service.searchThenAnswerDeviceKnowledgeQuestion({ query: 'ما سعة البطارية؟', profileId: s.profileId, mode: 'hybrid' });
  assert.equal(snap(), before, 'no writes');
});
test('25. assistant routing: the final answer is MKI-16L-governed, never a snippet/score', async () => {
  const db = freshDb(); const s = seedFullCorpus(db);
  const r = await svc(db).searchThenAnswerDeviceKnowledgeQuestion({ query: 'ما سعة بطارية الجهاز؟', profileId: s.profileId, mode: 'hybrid' });
  const a = r.answer as Record<string, unknown>;
  assert.equal(a.answerType, 'governed_fact');
  assert.equal((a.facts as Array<Record<string, unknown>>)[0].displayValue, '5000 mAh');
  assert.equal(r.intent.questionType, 'battery_capacity');
  assert.match(r.boundary, /governed_provenance/);
});
test('26. wattage routing stays governed-unavailable (no fact from retrieval)', async () => {
  const db = freshDb(); const s = seedFullCorpus(db);
  const r = await svc(db).searchThenAnswerDeviceKnowledgeQuestion({ query: 'هل الجهاز يدعم شاحن 25W؟', profileId: s.profileId, mode: 'hybrid' });
  const a = r.answer as Record<string, unknown>;
  assert.equal(a.found, false); assert.equal(a.confidence, 'unavailable'); assert.equal((a.facts as unknown[]).length, 0);
});

// ═══════════ live (real runtime) — skips when Ollama is absent ═══════════
async function probeOllama(): Promise<boolean> { try { const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 2000); const r = await fetch('http://127.0.0.1:11434/api/tags', { signal: ac.signal }); clearTimeout(to); if (!r.ok) return false; const j = await r.json() as { models?: Array<{ name?: string; capabilities?: string[] }> }; return (j.models ?? []).some((m) => (m.name ?? '').startsWith('nomic-embed-text') && (m.capabilities ?? []).includes('embedding')); } catch { return false; } }
const live = await probeOllama();
const realEmbed: EmbedFn = async (t) => { const r = await fetch('http://127.0.0.1:11434/api/embeddings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL, prompt: t }) }); return ((await r.json()) as { embedding?: number[] }).embedding ?? []; };

test('27. LIVE: real embeddings answer battery/connector and keep wattage governed-unavailable', { skip: live ? false : 'SKIPPED_NO_LOCAL_EMBEDDING_MODEL' }, async () => {
  const db = freshDb(); const s = seedGoverned(db);
  // generate three REAL embeddings into the disposable DB
  for (const [kind, id] of [['claim', s.batteryClaim], ['claim', s.connectorClaim], ['device_profile', s.profileId]] as Array<[string, string]>) {
    const t = readiness(db).previewEmbeddableText({ entityKind: kind, entityId: id }).text as Record<string, unknown>;
    storeEmb(db, kind, id, { vec: await realEmbed(String(t.normalizedText)) });
  }
  const service = new MobileKnowledgeSemanticRetrievalService({ db: db as unknown as SqliteHandle, embedFn: realEmbed, runtimeCheck: async () => ({ valid: true, digest: 'a'.repeat(64), dimension: DIM, reason: 'ok' }) });
  const bat = (await service.searchThenAnswerDeviceKnowledgeQuestion({ query: 'ما سعة بطارية الجهاز؟', profileId: s.profileId, mode: 'hybrid' })).answer as Record<string, unknown>;
  assert.equal((bat.facts as Array<Record<string, unknown>>)[0].displayValue, '5000 mAh'); assert.equal(bat.confidence, 'verified');
  const con = (await service.searchThenAnswerDeviceKnowledgeQuestion({ query: 'منفذ USB Type-C', profileId: s.profileId, mode: 'hybrid' })).answer as Record<string, unknown>;
  assert.equal((con.facts as Array<Record<string, unknown>>)[0].canonicalValue, 'usb_c');
  const watt = (await service.searchThenAnswerDeviceKnowledgeQuestion({ query: 'هل الجهاز يدعم شاحن 25W؟', profileId: s.profileId, mode: 'hybrid' })).answer as Record<string, unknown>;
  assert.equal(watt.found, false); assert.ok(!watt.answerText || !String(watt.answerText).includes('25'));
  // real semantic ranking: a connector query surfaces the connector claim among the top results
  const search = await service.searchGovernedKnowledgeSemantic({ query: 'USB Type-C connector منفذ', profileId: s.profileId });
  assert.ok(search.results.slice(0, 2).some((x) => x.entityId === s.connectorClaim));
  assert.equal(embCount(db), 3);
});
