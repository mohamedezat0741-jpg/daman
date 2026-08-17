// MKI-16O: semantic corpus expansion governance — read-only tests over a seeded governed corpus in a DISPOSABLE DB.
// Proves classification/admission (governed_production vs test_only / candidate / historical / blocked / unsupported),
// candidate discovery (no new production candidates), chunking/schema/capacity/index/staleness readiness, a stable
// corpus fingerprint, the risk matrix, and ZERO writes — nothing is admitted, promoted, or generated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeCorpusGovernanceService } from '../mobile-knowledge-corpus-governance.service.js';
import { MobileKnowledgeSemanticReadinessService, serializeVectorFloat32LE, syntheticVector } from '../mobile-knowledge-semantic-readiness.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const DIM = 768, MODEL = 'nomic-embed-text';
const svc = (db: DatabaseSync) => new MobileKnowledgeCorpusGovernanceService({ db: db as unknown as SqliteHandle });
const readiness = (db: DatabaseSync) => new MobileKnowledgeSemanticReadinessService({ db: db as unknown as SqliteHandle });
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;

function seedGoverned(db: DatabaseSync): { profileId: string; batteryClaim: string; connectorClaim: string; docId: string; modelId: string } {
  const brandId = crypto.randomUUID(), modelId = crypto.randomUUID(), profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  const d = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official', contentText: 'Samsung Galaxy A15 supports a 5000 mAh battery. The model uses USB Type-C. Synthetic local test fixture.' });
  const pub = (fieldKey: string, entityKind: 'device_profile' | 'accessory_fact', valueRaw: string, unit: string | null, quote: string): string => {
    const claimId = seedClaim(db, d, { fieldKey, valueRaw, valueNormalized: valueRaw, unit, status: 'approved', resolvedDeviceModelId: modelId, evidenceQuote: quote });
    db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), entityKind, profileId, fieldKey, claimId, iso);
    return claimId;
  };
  const batteryClaim = pub('battery_mah', 'device_profile', '5000', 'mAh', 'Samsung Galaxy A15 supports a 5000 mAh battery.');
  const connectorClaim = pub('connector_type', 'accessory_fact', 'USB Type-C', null, 'The model uses USB Type-C.');
  const acc = (v: string, n: number, ls: string) => { const retired = ls === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u1', reason: 'legacy' }; db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, retired_at, retired_by, retirement_reason) VALUES (?, ?, 'charger', 'min_wattage', ?, ?, 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), profileId, v, n, iso, iso, ls, retired.at, retired.by, retired.reason); };
  acc('25', 25, 'active'); acc('20', 20, 'active'); acc('60', 60, 'active'); acc('-20', -20, 'invalidated');
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, retired_at, retired_by, retirement_reason) VALUES (?, ?, 'charger', 'connector_type', 'lightning', 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, 'retired', ?, 'u1', 'legacy')`).run(crypto.randomUUID(), profileId, iso, iso, iso);
  // one evidence request
  db.prepare(`INSERT INTO mk_evidence_requests (id, profile_id, field_key, semantic_group, legacy_row_ids_json, requested_source_tier, reason, status, status_version, request_fingerprint, requested_by, created_at, updated_at) VALUES (?, ?, 'min_wattage', 'unknown_numeric_requirement', '[]', 'T1', 'r', 'requested', 1, ?, 'u1', ?, ?)`).run(crypto.randomUUID(), profileId, `fp${crypto.randomUUID().slice(0, 8)}`, iso, iso);
  return { profileId, batteryClaim, connectorClaim, docId: d.documentId, modelId };
}
function storeEmb(db: DatabaseSync, kind: string, id: string): void {
  const cur = readiness(db).previewEmbeddableText({ entityKind: kind, entityId: id }).text as Record<string, unknown>;
  db.prepare(`INSERT INTO mk_embeddings (id, entity_kind, entity_id, model, dim, vector, text_sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), kind, id, MODEL, DIM, serializeVectorFloat32LE(syntheticVector(String(cur.normalizedText), DIM).map((x) => x + 0.5)), String(cur.textSha256), iso);
}
function seedCorpus(db: DatabaseSync) { const s = seedGoverned(db); storeEmb(db, 'claim', s.batteryClaim); storeEmb(db, 'claim', s.connectorClaim); storeEmb(db, 'device_profile', s.profileId); return s; }

// ═══════════ current corpus ═══════════
test('1. summary reports 3 current rows (2 claim + 1 device_profile); no new production candidates', () => {
  const db = freshDb(); seedCorpus(db); const sum = svc(db).getSemanticCorpusSummary().summary as Record<string, unknown>;
  assert.equal(sum.currentRows, 3); assert.deepEqual(sum.byKind, { claim: 2, device_profile: 1 });
  assert.equal(sum.newProductionCandidates, 0); assert.equal(sum.outcome, 'NO_NEW_PRODUCTION_CORPUS_CANDIDATES');
});
test('2. corpus entities are governed_production and answer-eligible; 0 raw_document rows', () => {
  const db = freshDb(); seedCorpus(db); const ents = svc(db).listSemanticCorpusEntities().entities;
  assert.equal(ents.length, 3); assert.ok(ents.every((e) => e.classification === 'governed_production' && e.answerEligible));
  assert.ok(!ents.some((e) => e.entityKind === 'raw_document'));
});
test('3. corpus fingerprint is stable and deterministic', () => {
  const db = freshDb(); seedCorpus(db);
  assert.equal((svc(db).getSemanticCorpusVersion().version as Record<string, unknown>).corpusFingerprint, (svc(db).getSemanticCorpusVersion().version as Record<string, unknown>).corpusFingerprint);
  assert.equal((svc(db).getSemanticCorpusVersion().version as Record<string, unknown>).entityCount, 3);
});

// ═══════════ admission ═══════════
test('4. a current approved claim is production-eligible / already embedded', () => { const db = freshDb(); const s = seedCorpus(db); const d = svc(db).getCorpusAdmissionDecision({ entityKind: 'claim', entityId: s.batteryClaim }).decision as Record<string, unknown>; assert.equal(d.classification, 'governed_production'); assert.equal(d.eligibleForProductionCorpus, true); assert.equal(d.recommendation, 'already_embedded'); });
test('5. a governed device profile is production-eligible', () => { const db = freshDb(); const s = seedCorpus(db); assert.equal((svc(db).getCorpusAdmissionDecision({ entityKind: 'device_profile', entityId: s.profileId }).decision as Record<string, unknown>).classification, 'governed_production'); });
test('6. the synthetic raw document is test_only, never production', () => { const db = freshDb(); const s = seedCorpus(db); const d = svc(db).getCorpusAdmissionDecision({ entityKind: 'raw_document', entityId: s.docId }).decision as Record<string, unknown>; assert.equal(d.classification, 'test_only'); assert.equal(d.eligibleForProductionCorpus, false); assert.equal(d.recommendation, 'keep_test_only'); });
test('7. an unapproved claim is review-only, not production', () => {
  const db = freshDb(); const s = seedCorpus(db);
  const c = seedClaim(db, { jobId: (db.prepare('SELECT id FROM mk_acquisition_jobs LIMIT 1').get() as { id: string }).id, documentId: s.docId }, { fieldKey: 'chipset', valueRaw: 'Helio', status: 'pending', resolvedDeviceModelId: s.modelId });
  const d = svc(db).getCorpusAdmissionDecision({ entityKind: 'claim', entityId: c }).decision as Record<string, unknown>;
  assert.equal(d.eligibleForProductionCorpus, false); assert.ok(['candidate_review_only', 'blocked_missing_provenance'].includes(String(d.classification)));
});
test('8. an approved claim WITHOUT provenance is blocked (missing provenance)', () => {
  const db = freshDb(); const s = seedCorpus(db);
  const c = seedClaim(db, { jobId: (db.prepare('SELECT id FROM mk_acquisition_jobs LIMIT 1').get() as { id: string }).id, documentId: s.docId }, { fieldKey: 'chipset', valueRaw: 'Helio', status: 'approved', resolvedDeviceModelId: s.modelId });
  const d = svc(db).getCorpusAdmissionDecision({ entityKind: 'claim', entityId: c }).decision as Record<string, unknown>;
  assert.equal(d.classification, 'blocked_missing_provenance'); assert.equal(d.provenanceSatisfied, false);
});
test('9. an unknown entity is not found', () => { const db = freshDb(); seedCorpus(db); assert.equal(svc(db).getCorpusAdmissionDecision({ entityKind: 'claim', entityId: 'nope' }).found, false); });

// ═══════════ candidates / exclusions ═══════════
test('10. discovery: synthetic doc test_only, evidence request unsupported, legacy historical/blocked; 0 new production', () => {
  const db = freshDb(); seedCorpus(db); const r = svc(db).listSemanticCorpusCandidates();
  assert.equal(r.summary.newProductionCandidates, 0); assert.equal(r.summary.outcome, 'NO_NEW_PRODUCTION_CORPUS_CANDIDATES');
  assert.ok(r.candidates.some((c) => c.entityKind === 'raw_document' && c.classification === 'test_only'));
  assert.ok(r.candidates.some((c) => c.entityKind === 'evidence_request' && c.classification === 'unsupported'));
  assert.ok(r.candidates.some((c) => c.entityKind === 'legacy_row' && c.classification === 'historical_archive'));
});
test('11. no candidate ever carries a raw min_wattage / legacy value as production', () => {
  const db = freshDb(); seedCorpus(db);
  for (const c of svc(db).listSemanticCorpusCandidates().candidates) if (c.entityKind === 'legacy_row') assert.equal(c.productionEligible, false);
});

// ═══════════ chunking / schema ═══════════
test('12. every governed entity is single-chunk; no migration required', () => { const db = freshDb(); seedCorpus(db); const r = svc(db).getSemanticChunkingReadiness(); assert.equal(r.migrationRequired, false); assert.ok(r.decisions.every((d) => d.decision === 'single_chunk_supported')); });
test('13. a large document requires explicit chunk-identity migration (never silent truncation)', () => {
  const db = freshDb(); seedCorpus(db);
  seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Long Source', contentText: 'x '.repeat(700) });
  const r = svc(db).getSemanticChunkingReadiness();
  assert.ok(r.decisions.some((d) => d.decision === 'multi_chunk_requires_schema')); assert.equal(r.migrationRequired, true);
});
test('14. schema is sufficient for the current single-chunk scale; no migration now', () => { const db = freshDb(); seedCorpus(db); const s = svc(db).getSemanticSchemaReadiness(); assert.ok(s.currentColumns.includes('text_sha256')); assert.equal(s.sufficientForCurrentScale, true); assert.equal(s.migrationRequiredNow, false); });

// ═══════════ capacity / index ═══════════
test('15. capacity: 3 rows, safe_small_corpus, index not required, deterministic', () => {
  const db = freshDb(); seedCorpus(db); const c = svc(db).getSemanticCorpusCapacity().capacity as Record<string, unknown>;
  assert.equal(c.currentRows, 3); assert.equal(c.estimatedVectorBytes, 3 * 3072); assert.equal(c.currentStrategy, 'safe_small_corpus'); assert.equal(c.vectorIndexRequired, false);
  assert.deepEqual(svc(db).getSemanticCorpusCapacity().capacity, c);
});
test('16. index readiness is in_memory_cosine_sufficient for the current scale', () => { const db = freshDb(); seedCorpus(db); assert.equal(svc(db).getSemanticIndexReadiness().decision, 'in_memory_cosine_sufficient'); });

// ═══════════ staleness ═══════════
test('17. staleness: 3 exact_duplicate, 0 stale; no auto-update/delete/background rebuild', () => {
  const db = freshDb(); seedCorpus(db); const f = svc(db).getSemanticStalenessPolicy().liveFindings as Record<string, unknown>;
  assert.equal(f.exactDuplicate, 3); assert.equal(f.staleText, 0); assert.equal(f.autoUpdate, false); assert.equal(f.autoDelete, false); assert.equal(f.backgroundRebuild, false);
});
test('18. mutating a governed value marks the profile embedding stale (rebuild approval, never auto)', () => {
  const db = freshDb(); const s = seedCorpus(db);
  db.prepare(`UPDATE mk_extracted_claims SET field_value_raw='5001', field_value_normalized='5001' WHERE id=?`).run(s.batteryClaim);
  assert.equal((svc(db).getSemanticStalenessPolicy().liveFindings as Record<string, unknown>).staleText, 1);
  const d = svc(db).getCorpusAdmissionDecision({ entityKind: 'device_profile', entityId: s.profileId }).decision as Record<string, unknown>;
  assert.equal(d.recommendation, 'stale_rebuild_required'); assert.equal(d.answerEligible, false);
});

// ═══════════ expansion preview / version ═══════════
test('19. expansion preview: 0 new embeddings, 0 deletes, writes never performed, deterministic previewId', () => {
  const db = freshDb(); seedCorpus(db); const p = svc(db).previewSemanticCorpusExpansion();
  assert.equal(p.writesPerformed, false); const preview = p.preview as Record<string, unknown>;
  assert.equal(preview.expectedNewEmbeddings, 0); assert.equal(preview.expectedDeletes, 0);
  assert.ok((preview.warnings as string[]).includes('NO_NEW_PRODUCTION_CORPUS_CANDIDATES'));
  assert.equal(preview.previewId, (svc(db).previewSemanticCorpusExpansion().preview as Record<string, unknown>).previewId);
});

// ═══════════ sources / risk ═══════════
test('20. a T0 source is production-eligible; a T2 supplier source is review/archive only', () => {
  const db = freshDb(); seedCorpus(db);
  seedSourceJobDoc(db, { trustTier: 'T2', sourceName: 'Supplier Co', contentText: 'supplier data' });
  const sources = svc(db).getSemanticCorpusSummary().summary as Record<string, unknown>;
  const list = sources.sources as Array<Record<string, unknown>>;
  assert.ok(list.find((x) => x.sourceTier === 'T0')?.productionEligible === true);
  assert.ok(list.find((x) => x.sourceTier === 'T2')?.productionEligible === false);
});
test('21. the risk matrix flags synthetic content and keeps assistant_bypass a blocking critical risk', () => {
  const db = freshDb(); seedCorpus(db); const risks = svc(db).getSemanticCorpusRiskMatrix().risks;
  assert.equal(risks.find((r) => r.risk === 'synthetic_content')?.detected, true);
  const ab = risks.find((r) => r.risk === 'assistant_bypass'); assert.equal(ab?.severity, 'critical'); assert.equal(ab?.blocker, true);
  assert.equal(risks.find((r) => r.risk === 'circular_evidence')?.detected, false);
});

// ═══════════ safety ═══════════
test('22. ZERO writes across every governance call', () => {
  const db = freshDb(); const s = seedCorpus(db);
  const snap = () => ['mk_embeddings', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_knowledge_audit_events', 'mk_trusted_sources', 'mobile_device_accessory_requirements'].map((t) => count(db, t)).join(',');
  const before = snap(); const g = svc(db);
  g.getSemanticCorpusSummary(); g.listSemanticCorpusEntities(); g.listSemanticCorpusCandidates(); g.getCorpusAdmissionDecision({ entityKind: 'claim', entityId: s.batteryClaim });
  g.previewSemanticCorpusExpansion(); g.getSemanticCorpusCapacity(); g.getSemanticChunkingReadiness(); g.getSemanticIndexReadiness();
  g.getSemanticCorpusVersion(); g.getSemanticCorpusRiskMatrix(); g.getSemanticSchemaReadiness(); g.getSemanticStalenessPolicy(); g.summarizeCorpusGovernance();
  assert.equal(snap(), before, 'no writes');
});
test('23. the assistant boundary summary never answers a fact and keeps MKI-16L authority', () => {
  const db = freshDb(); seedCorpus(db); const r = svc(db).summarizeCorpusGovernance();
  assert.match(r.boundary, /mki16l_remains_final_answer_authority/); assert.equal(r.previewOnly, true);
});
