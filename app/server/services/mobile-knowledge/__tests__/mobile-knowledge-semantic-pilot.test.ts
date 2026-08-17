// MKI-16M-R1: disposable local embedding pilot. The PURE vector-format tests always run (offline). The REAL
// embedding-generation pilot runs ONLY when the local Ollama runtime + nomic-embed-text are reachable; otherwise it
// SKIPS with SKIPPED_NO_LOCAL_EMBEDDING_MODEL (never a failure, never a false pilot-success). All generation happens
// in an in-memory DISPOSABLE DB — the Dev DB is never touched, and there is no renderer-callable generation path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import {
  MobileKnowledgeSemanticReadinessService, serializeVectorFloat32LE, deserializeVectorFloat32LE, validateVector,
  cosineSimilarity, serializedByteLength,
} from '../mobile-knowledge-semantic-readiness.service.js';
import { MobileKnowledgeAssistantService } from '../mobile-knowledge-assistant.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const MODEL = 'nomic-embed-text';
const OLLAMA = 'http://127.0.0.1:11434';

// ── local runtime probe (localhost only; short timeout; no download) ──
async function probe(): Promise<{ ready: boolean; reason: string }> {
  try {
    const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 2500);
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: ac.signal }); clearTimeout(to);
    if (!r.ok) return { ready: false, reason: 'ollama_unreachable' };
    const j = await r.json() as { models?: Array<{ name?: string; capabilities?: string[] }> };
    const m = (j.models ?? []).find((x) => (x.name ?? '').startsWith(MODEL));
    if (!m) return { ready: false, reason: 'nomic_model_absent' };
    return { ready: true, reason: 'ready' };
  } catch { return { ready: false, reason: 'ollama_unreachable' }; }
}
async function embed(text: string): Promise<number[]> {
  const ac = new AbortController(); const to = setTimeout(() => ac.abort(), 15000);
  const r = await fetch(`${OLLAMA}/api/embeddings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: MODEL, prompt: text }), signal: ac.signal });
  clearTimeout(to);
  const j = await r.json() as { embedding?: number[] };
  return j.embedding ?? [];
}

const { ready, reason } = await probe();
const skip = ready ? false : `SKIPPED_NO_LOCAL_EMBEDDING_MODEL (${reason})`;

// ═══════════ pure vector-format helpers — ALWAYS run (offline) ═══════════
test('P1. Float32 LE serialize/deserialize round-trips and has dim*4 byte length', () => {
  const v = [0.5, -1.25, 2.0, -0.0009765625];
  const bytes = serializeVectorFloat32LE(v);
  assert.equal(bytes.byteLength, serializedByteLength(v.length));
  const back = deserializeVectorFloat32LE(bytes, v.length);
  for (let i = 0; i < v.length; i += 1) assert.ok(Math.abs(back[i] - v[i]) < 1e-6, `component ${i}`);
});
test('P2. vector validation rejects zero / NaN / Infinity / dim mismatch', () => {
  assert.equal(validateVector([0, 0], 2).reason, 'zero_vector');
  assert.equal(validateVector([1, NaN], 2).reason, 'nan_component');
  assert.equal(validateVector([1, Infinity], 2).reason, 'infinite_component');
  assert.equal(validateVector([1, 2, 3], 4).reason, 'dimension_mismatch');
  assert.equal(validateVector([0.1, 0.2], 2).valid, true);
});
test('P3. the model contract reports LOCAL_EMBEDDING_MODEL_VERIFIED with production unapproved', () => {
  const m = new MobileKnowledgeSemanticReadinessService({ db: freshDb() as unknown as SqliteHandle }).getEmbeddingModelReadiness();
  assert.equal(m.outcome, 'LOCAL_EMBEDDING_MODEL_VERIFIED');
  assert.equal(m.model.approvedForProduction, false);
  assert.equal(m.model.networkRequired, false);
  assert.equal(m.model.dimension, 768);
});

// ═══════════ REAL disposable pilot — skip when no local model ═══════════
function seedPilot(db: DatabaseSync): { profileId: string; batteryClaim: string; connectorClaim: string; docId: string } {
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

test('R1. disposable pilot: 4 governed entities embed to 768-dim vectors; no legacy leak; Dev DB untouched', { skip }, async () => {
  const db = freshDb();   // in-memory DISPOSABLE DB
  const { profileId, batteryClaim, connectorClaim, docId } = seedPilot(db);
  const svc = new MobileKnowledgeSemanticReadinessService({ db: db as unknown as SqliteHandle });
  // device-profile text excludes ALL legacy values
  const pText = svc.previewEmbeddableText({ entityKind: 'device_profile', entityId: profileId }).text as Record<string, unknown>;
  const blob = String(pText.text) + String(pText.normalizedText);
  for (const leak of ['min_wattage', '20', '25', '60', '-20', 'lightning', 'supplier']) assert.ok(!blob.includes(leak), `no leak: ${leak}`);

  const entities = [{ k: 'claim', id: batteryClaim }, { k: 'claim', id: connectorClaim }, { k: 'device_profile', id: profileId }, { k: 'raw_document', id: docId }];
  const stored: Array<{ k: string; id: string; vec: number[]; sha: string }> = [];
  let dim = 0;
  for (const e of entities) {
    const t = svc.previewEmbeddableText({ entityKind: e.k, entityId: e.id }).text as Record<string, unknown>;
    const vec = await embed(String(t.normalizedText));
    if (dim === 0) dim = vec.length;
    assert.equal(vec.length, 768, 'runtime dimension is 768');
    assert.equal(vec.length, dim, 'dimension is consistent');
    assert.equal(validateVector(vec, dim).valid, true, 'vector is valid');
    const bytes = serializeVectorFloat32LE(vec);
    assert.equal(bytes.byteLength, dim * 4, 'BLOB length = dim*4');
    assert.deepEqual(deserializeVectorFloat32LE(bytes, dim).map((x) => Math.fround(x)), vec.map((x) => Math.fround(x)));
    db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), e.k, e.id, MODEL, dim, bytes, String(t.textSha256), iso);
    stored.push({ k: e.k, id: e.id, vec, sha: String(t.textSha256) });
  }
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_embeddings').get() as { n: number }).n, 4, 'exactly 4 rows in disposable DB');

  // idempotency: re-classification is exact_duplicate for all 4
  const dup = svc.getEmbeddingIntegrityPreview().classifications.map((c) => c.classification);
  assert.deepEqual(dup, ['exact_duplicate', 'exact_duplicate', 'exact_duplicate', 'exact_duplicate']);

  // stale: mutate a governed value so the device-profile text SHA no longer matches its stored embedding
  db.prepare(`UPDATE mk_extracted_claims SET field_value_raw='5001', field_value_normalized='5001' WHERE id=?`).run(batteryClaim);
  const stale = svc.getEmbeddingIntegrityPreview().classifications.find((c) => c.entityKind === 'device_profile');
  assert.equal(stale?.classification, 'stale_text');
  db.prepare(`UPDATE mk_extracted_claims SET field_value_raw='5000', field_value_normalized='5000' WHERE id=?`).run(batteryClaim);

  // model_changed: a stored row for a KNOWN entity but a different model id
  db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, 'device_profile', ?, 'other-model', 768, ?, ?, ?)`).run(crypto.randomUUID(), profileId, serializeVectorFloat32LE(stored[0].vec), stored[2].sha, iso);
  assert.ok(svc.getEmbeddingIntegrityPreview().classifications.some((c) => c.classification === 'model_changed'), 'model_changed detected');
  db.prepare(`DELETE FROM mk_embeddings WHERE model='other-model'`).run();

  // semantic ranking (governed, not fragile): connector query ranks the connector claim highest
  const qConnector = await embed('منفذ USB Type-C connector');
  const rankC = stored.map((s) => ({ id: s.id, score: cosineSimilarity(qConnector, s.vec) })).sort((a, b) => b.score - a.score);
  assert.equal(rankC[0].id, connectorClaim, 'connector query surfaces the connector claim first');
  // battery query ranks battery-bearing entities (profile or battery claim) in the top two
  const qBattery = await embed('ما سعة بطارية الجهاز؟ battery capacity mAh');
  const rankB = stored.map((s) => ({ id: s.id, score: cosineSimilarity(qBattery, s.vec) })).sort((a, b) => b.score - a.score);
  assert.ok([profileId, batteryClaim].includes(rankB[0].id), 'battery query surfaces a battery-bearing entity first');

  // GOVERNANCE BOUNDARY: the wattage answer is never a fact, regardless of retrieval
  const assistant = new MobileKnowledgeAssistantService({ db: db as unknown as SqliteHandle });
  const watt = assistant.answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' });
  assert.equal(watt.found, false); assert.equal(watt.confidence, 'unavailable'); assert.equal(watt.facts.length, 0);
  assert.ok(!watt.answerText.includes('25') && !watt.answerText.includes('20') && !watt.answerText.includes('60'));
  const compat = assistant.assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'charger', connector: 'usb_c', wattage: 25 } });
  assert.equal(compat.result, 'unknown'); assert.equal(compat.humanReviewRequired, true); assert.ok(compat.missingFacts.includes('charging_watts'));

  // integrity holds for all stored rows
  const rows = db.prepare(`SELECT vector, dim FROM mk_embeddings`).all() as Array<{ vector: Uint8Array; dim: number }>;
  assert.ok(rows.every((r) => validateVector(deserializeVectorFloat32LE(r.vector, r.dim), r.dim).valid && r.vector.byteLength === r.dim * 4));
});
