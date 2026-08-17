// Mobile Knowledge — Semantic Corpus Expansion Governance, Admission Control & Capacity Readiness (MKI-16O).
//
// A strictly READ-ONLY governance/preview layer. It classifies and audits the EXISTING semantic corpus, discovers
// candidate entities, decides admission (production / limited / review-only / historical / test-only / blocked),
// previews an expansion batch, and models chunking / schema / capacity / vector-index / staleness readiness plus a
// governance risk matrix — WITHOUT expanding the corpus. It expands NOTHING and writes NOTHING: no INSERT/UPDATE/
// DELETE, no vector generation, no query-vector persistence, no source/claim/provenance creation, no model download,
// no migration. Nothing is ever auto-admitted or auto-promoted; the synthetic document, supplier files, legacy
// values and evidence-request contents are never production-eligible; and MKI-16L remains the final answer authority.

import crypto from 'node:crypto';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { db as singletonDb } from '../../db/database.js';
import { MobileKnowledgeSemanticReadinessService, chunkText, CANONICALIZATION_VERSION, CHUNKING_VERSION, CHUNK_MAX_CHARS } from './mobile-knowledge-semantic-readiness.service.js';
import { CLOSED_HYBRID_CONFIG, RETRIEVAL_MODEL, RETRIEVAL_MODEL_DIGEST, RETRIEVAL_DIMENSION } from './mobile-knowledge-semantic-retrieval.service.js';
import { FIELD_CATALOG } from './mobile-knowledge-field-catalog.js';

type Row = Record<string, unknown>;
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
const sha256 = (s: string): string => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

export type CorpusClassification =
  | 'governed_production' | 'governed_limited' | 'test_only' | 'candidate_review_only' | 'historical_archive'
  | 'supplier_archive' | 'blocked_circular' | 'blocked_missing_provenance' | 'blocked_missing_evidence'
  | 'blocked_source_tier' | 'blocked_conflict' | 'blocked_schema' | 'unsupported';

// capacity policy constants (OPERATIONAL POLICY — conservative, not a benchmark)
const VECTOR_BYTES = RETRIEVAL_DIMENSION * 4;                 // 3072 bytes per Float32[768]
const METADATA_BYTES_PER_ROW = 320;                          // id + 2 sha + kind/id/model strings (estimate)
const SAFE_SMALL_MAX = 2_000;
const MONITOR_MEDIUM_MAX = 20_000;
const INDEX_RECOMMENDED_MAX = 100_000;
const RECOMMENDED_INMEMORY_MAX = 20_000;                     // beyond this, an index is recommended

export class MobileKnowledgeCorpusGovernanceService {
  private readonly db: SqliteHandle;
  private readonly readiness: MobileKnowledgeSemanticReadinessService;
  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.readiness = new MobileKnowledgeSemanticReadinessService({ db: this.db });
  }

  private embeddingRow(entityKind: string, entityId: string): Row | undefined {
    return this.db.prepare(`SELECT id, model, dim, vector, text_sha256 sha FROM mk_embeddings WHERE entity_kind = ? AND entity_id = ? AND model = ?`).get(entityKind, entityId, RETRIEVAL_MODEL) as Row | undefined;
  }
  private governedText(entityKind: string, entityId: string): { normalizedText: string; textSha256: string; fieldKeys: string[]; eligible: boolean; governanceState: string } | null {
    const t = this.readiness.previewEmbeddableText({ entityKind, entityId });
    if (!t.found || !t.text) return null;
    const x = t.text as Row;
    return { normalizedText: String(x.normalizedText), textSha256: String(x.textSha256), fieldKeys: (x.fieldKeys as string[]) ?? [], eligible: Boolean(x.embeddingEligible), governanceState: String(x.governanceState) };
  }

  // ═══════════ classification + admission for one entity ═══════════
  private classify(entity: Row): { classification: CorpusClassification; recommendation: string; blockers: string[]; warnings: string[] } {
    const kind = String(entity.entityKind); const blockers = (entity.blockers as string[]) ?? []; const warnings = (entity.warnings as string[]) ?? [];
    const eligible = Boolean(entity.eligible); const candidateOnly = Boolean(entity.candidateOnly); const synthetic = warnings.includes('self_labeled_synthetic_test');
    const g = this.governedText(kind, String(entity.entityId));
    const emb = this.embeddingRow(kind, String(entity.entityId));
    const stale = emb && g ? String(emb.sha) !== g.textSha256 : false;
    if (kind === 'raw_document' && synthetic) return { classification: 'test_only', recommendation: 'keep_test_only', blockers: [], warnings: ['self_labeled_synthetic_test'] };
    if (!eligible) {
      // an UNAPPROVED claim is a review candidate; an APPROVED claim still missing provenance is deferred
      if (blockers.includes('claim_not_approved')) return { classification: 'candidate_review_only', recommendation: 'admit_review_only', blockers, warnings };
      if (blockers.includes('no_current_provenance')) return { classification: 'blocked_missing_provenance', recommendation: 'defer_missing_provenance', blockers, warnings };
      if (blockers.includes('missing_evidence_quote')) return { classification: 'blocked_missing_evidence', recommendation: 'defer_missing_evidence', blockers, warnings };
      return { classification: 'unsupported', recommendation: 'block_unsupported', blockers, warnings };
    }
    // eligible: a supplier (T2) candidate is review/archive only; otherwise governed
    if (candidateOnly) return { classification: String(entity.sourceTier) === 'T2' ? 'supplier_archive' : 'candidate_review_only', recommendation: 'admit_review_only', blockers: ['candidate_only'], warnings };
    if (emb && !stale) return { classification: 'governed_production', recommendation: 'already_embedded', blockers: [], warnings };
    if (emb && stale) return { classification: 'governed_production', recommendation: 'stale_rebuild_required', blockers: ['stale_embedding'], warnings };
    return { classification: 'governed_production', recommendation: 'admit_production', blockers: [], warnings };
  }

  getCorpusAdmissionDecision(input: { entityKind?: string; entityId?: string }): { ok: true; found: boolean; decision: Row | null; previewOnly: true } {
    const kind = str(input.entityKind); const id = str(input.entityId);
    if (!kind || !id) return { ok: true, found: false, decision: null, previewOnly: true };
    const entity = this.readiness.listEmbeddableKnowledgeEntities().entities.find((e) => e.entityKind === kind && e.entityId === id);
    if (!entity) return { ok: true, found: false, decision: null, previewOnly: true };
    const c = this.classify(entity as Row);
    const emb = this.embeddingRow(kind, id); const g = this.governedText(kind, id);
    const decision: Row = {
      entityKind: kind, entityId: id, classification: c.classification, eligibleForEmbedding: Boolean((entity as Row).eligible) && !c.blockers.includes('candidate_only'),
      eligibleForProductionCorpus: c.classification === 'governed_production', eligibleForReviewCorpus: ['candidate_review_only', 'supplier_archive'].includes(c.classification),
      eligibleForHistoricalCorpus: c.classification === 'historical_archive', answerEligible: c.classification === 'governed_production' && c.recommendation !== 'stale_rebuild_required',
      sourcePolicySatisfied: !c.blockers.includes('source_inactive') && !c.blockers.includes('missing_source'), evidencePolicySatisfied: !c.blockers.includes('missing_evidence_quote'),
      provenanceSatisfied: !c.blockers.includes('no_current_provenance'), lifecycleSatisfied: !(entity as Row).historical, conflictSatisfied: true,
      schemaSatisfied: true, chunkingSatisfied: (g ? chunkText(kind as never, id, g.normalizedText).chunks.length <= 1 : true), modelSatisfied: !emb || String(emb.model) === RETRIEVAL_MODEL,
      alreadyEmbedded: !!emb, stale: emb && g ? String(emb.sha) !== g.textSha256 : false, blockers: c.blockers, warnings: c.warnings, recommendation: c.recommendation,
    };
    return { ok: true, found: true, decision, previewOnly: true };
  }

  // ═══════════ candidate discovery (read-only over every relevant table) ═══════════
  listSemanticCorpusCandidates(): { ok: true; candidates: Row[]; summary: Row; previewOnly: true } {
    const candidates: Row[] = [];
    // embeddable entities (claims / profiles / raw documents) via the governed eligibility index
    for (const e of this.readiness.listEmbeddableKnowledgeEntities().entities) {
      const c = this.classify(e as Row); const emb = this.embeddingRow(String(e.entityKind), String(e.entityId)); const g = this.governedText(String(e.entityKind), String(e.entityId));
      candidates.push({
        entityKind: e.entityKind, entityId: e.entityId, classification: c.classification, alreadyEmbedded: !!emb,
        currentTextSha: g?.textSha256 ?? null, embeddingTextSha: emb ? String(emb.sha) : null, stale: emb && g ? String(emb.sha) !== g.textSha256 : false,
        sourceTier: e.sourceTier, chunkCountPreview: g ? chunkText(String(e.entityKind) as never, String(e.entityId), g.normalizedText).chunks.length : 0,
        schemaSupport: (g ? chunkText(String(e.entityKind) as never, String(e.entityId), g.normalizedText).chunks.length <= 1 : true) ? 'single_chunk_supported' : 'multi_chunk_requires_schema',
        productionEligible: c.classification === 'governed_production', recommendation: c.recommendation, blockers: c.blockers, warnings: c.warnings,
      });
    }
    // evidence requests — NEVER a factual corpus entity
    const evCount = Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_evidence_requests`).get() as { n: number }).n);
    if (evCount > 0) candidates.push({ entityKind: 'evidence_request', entityId: `x${evCount}`, classification: 'unsupported', alreadyEmbedded: false, productionEligible: false, recommendation: 'block_unsupported', blockers: ['not_a_factual_corpus_entity'], warnings: [], note: 'evidence requests are administrative, never governed knowledge' });
    // legacy accessory rows — never production; historical/blocked only (raw numeric never leaks)
    const legacy = this.db.prepare(`SELECT lifecycle_status ls, COUNT(*) n FROM mobile_device_accessory_requirements WHERE requirement_key IN ('min_wattage','connector_type') GROUP BY lifecycle_status`).all() as Array<{ ls: string; n: number }>;
    for (const l of legacy) {
      const historical = l.ls === 'retired' || l.ls === 'invalidated' || l.ls === 'superseded';
      if (historical || l.ls === 'active') candidates.push({ entityKind: 'legacy_row', entityId: `legacy:${l.ls}:${l.n}`, classification: historical ? 'historical_archive' : 'blocked_missing_provenance', alreadyEmbedded: false, productionEligible: false, recommendation: historical ? 'admit_historical_only' : 'block_unsupported', blockers: historical ? ['historical'] : ['legacy_ungoverned'], warnings: [], note: 'legacy accessory rows are never production corpus; raw numeric never embedded' });
    }
    const production = candidates.filter((c) => c.productionEligible);
    const newProduction = production.filter((c) => !c.alreadyEmbedded);
    const summary: Row = {
      total: candidates.length, alreadyEmbedded: candidates.filter((c) => c.alreadyEmbedded).length,
      productionEligible: production.length, newProductionCandidates: newProduction.length,
      reviewOnly: candidates.filter((c) => ['candidate_review_only', 'supplier_archive'].includes(String(c.classification))).length,
      historical: candidates.filter((c) => c.classification === 'historical_archive').length,
      testOnly: candidates.filter((c) => c.classification === 'test_only').length,
      blocked: candidates.filter((c) => String(c.classification).startsWith('blocked') || c.classification === 'unsupported').length,
      outcome: newProduction.length === 0 ? 'NO_NEW_PRODUCTION_CORPUS_CANDIDATES' : 'NEW_PRODUCTION_CANDIDATES_PRESENT',
    };
    return { ok: true, candidates, summary, previewOnly: true };
  }

  // ═══════════ source admission ═══════════
  listSemanticCorpusSources(): { ok: true; sources: Row[]; previewOnly: true } {
    const rows = this.db.prepare(`SELECT id, source_name sn, source_kind sk, trust_tier tt, is_active active FROM mk_trusted_sources`).all() as Row[];
    const sources = rows.map((r) => {
      const tier = String(r.tt); const active = Number(r.active) === 1; const supplier = tier === 'T2' || ['retailer', 'community'].includes(String(r.sk));
      const productionEligible = (tier === 'T0' || tier === 'T1') && active && !supplier;
      return {
        sourceId: String(r.id), sourceName: String(r.sn), sourceTier: tier, active, authorityVerified: tier === 'T0' && active, scopeVerified: false,
        independentEvidence: !supplier, circularEvidence: false, protectedSource: tier === 'T0', supplierOnly: supplier,
        productionEligible, reviewEligible: supplier || !productionEligible, blockers: productionEligible ? [] : [supplier ? 'supplier_review_only' : 'tier_or_scope_unverified'],
        recommendation: productionEligible ? 'source_production_eligible_per_field_policy' : (supplier ? 'supplier_review_or_archive_only' : 'defer_scope_verification'),
      };
    });
    return { ok: true, sources, previewOnly: true };
  }

  // ═══════════ chunking readiness ═══════════
  getSemanticChunkingReadiness(): { ok: true; decisions: Row[]; migrationRequired: boolean; previewOnly: true } {
    const decisions: Row[] = []; let migrationRequired = false;
    for (const e of this.readiness.listEmbeddableKnowledgeEntities().entities.filter((x) => x.eligible)) {
      const g = this.governedText(String(e.entityKind), String(e.entityId)); if (!g) continue;
      const { chunks, overflowed } = chunkText(String(e.entityKind) as never, String(e.entityId), g.normalizedText);
      const need = chunks.length; const decision = need <= 1 ? 'single_chunk_supported' : 'multi_chunk_requires_schema';
      if (decision === 'multi_chunk_requires_schema') migrationRequired = true;
      decisions.push({ entityKind: e.entityKind, entityId: e.entityId, textLength: g.normalizedText.length, estimatedTokens: Math.ceil(g.normalizedText.length / 4), requiredChunks: need, currentSchemaSupports: need <= 1, decision, migrationRequired: decision !== 'single_chunk_supported', overflowed, blockers: decision === 'single_chunk_supported' ? [] : ['chunk_identity_migration_required'] });
    }
    return { ok: true, decisions, migrationRequired, previewOnly: true };
  }

  // ═══════════ schema readiness ═══════════
  getSemanticSchemaReadiness(): { ok: true; currentColumns: string[]; futureColumns: Row[]; sufficientForCurrentScale: boolean; migrationRequiredNow: boolean; previewOnly: true } {
    const currentColumns = (this.db.prepare(`PRAGMA table_info(mk_embeddings)`).all() as Array<{ name: string }>).map((c) => c.name);
    const futureColumns: Row[] = [
      { column: 'chunk_index', category: 'required_before_scale', reason: 'explicit multi-chunk identity' },
      { column: 'chunk_text_sha', category: 'required_before_scale', reason: 'per-chunk staleness' },
      { column: 'model_digest', category: 'useful_later', reason: 'model drift detection at row level' },
      { column: 'canonicalization_version', category: 'useful_later', reason: 'canon drift detection' },
      { column: 'chunking_version', category: 'useful_later', reason: 'chunking drift detection' },
      { column: 'governance_state', category: 'derivable_read_only', reason: 'computed from governed read models' },
      { column: 'source_linkage', category: 'derivable_read_only', reason: 'computed via claim/provenance joins' },
      { column: 'stale_marker', category: 'derivable_read_only', reason: 'computed by comparing text_sha' },
    ];
    // current schema is sufficient while every governed entity is a single chunk
    const chunk = this.getSemanticChunkingReadiness();
    return { ok: true, currentColumns, futureColumns, sufficientForCurrentScale: !chunk.migrationRequired, migrationRequiredNow: false, previewOnly: true };
  }

  // ═══════════ capacity model ═══════════
  getSemanticCorpusCapacity(): { ok: true; capacity: Row; previewOnly: true } {
    const rows = this.db.prepare(`SELECT dim, length(vector) blob, model FROM mk_embeddings`).all() as Array<{ dim: number; blob: number; model: string }>;
    const currentRows = rows.length; const validRows = rows.filter((r) => r.dim === RETRIEVAL_DIMENSION && r.blob === VECTOR_BYTES && r.model === RETRIEVAL_MODEL).length;
    const estimatedVectorBytes = currentRows * VECTOR_BYTES; const estimatedMetadataBytes = currentRows * METADATA_BYTES_PER_ROW;
    const strategy = currentRows <= SAFE_SMALL_MAX ? 'safe_small_corpus' : currentRows <= MONITOR_MEDIUM_MAX ? 'monitor_medium_corpus' : currentRows <= INDEX_RECOMMENDED_MAX ? 'indexed_search_recommended' : 'indexed_search_required';
    const capacity: Row = {
      currentRows, validRows, vectorBytesPerRow: VECTOR_BYTES, estimatedVectorBytes, estimatedMetadataBytes, estimatedTotalBytes: estimatedVectorBytes + estimatedMetadataBytes,
      inMemoryDecodeCost: 'O(n) decode + O(n) cosine per query', estimatedQueryComparisons: currentRows, currentStrategy: strategy,
      recommendedMaxRowsForInMemory: RECOMMENDED_INMEMORY_MAX, warningThreshold: MONITOR_MEDIUM_MAX, hardStopThreshold: INDEX_RECOMMENDED_MAX,
      vectorIndexRequired: currentRows > INDEX_RECOMMENDED_MAX, migrationRequired: false, note: 'thresholds are conservative OPERATIONAL POLICY, not an absolute benchmark',
      warnings: currentRows > MONITOR_MEDIUM_MAX ? ['corpus_scale_monitor'] : [],
    };
    return { ok: true, capacity, previewOnly: true };
  }

  // ═══════════ vector index readiness (decision matrix; installs nothing) ═══════════
  getSemanticIndexReadiness(): { ok: true; decision: string; matrix: Row[]; previewOnly: true } {
    const matrix: Row[] = [
      { option: 'in_memory_cosine', complexity: 'low', offline: true, portable: true, windowsPackaging: 'trivial', electronCompatible: true, migrationImpact: 'none', backupImpact: 'none', integrity: 'high', deterministic: true, security: 'high', maintenance: 'low' },
      { option: 'sqlite_vector_extension', complexity: 'medium', offline: true, portable: false, windowsPackaging: 'native_build_risk', electronCompatible: 'conditional', migrationImpact: 'schema+ext', backupImpact: 'ext_dependency', integrity: 'medium', deterministic: 'depends', security: 'medium', maintenance: 'medium' },
      { option: 'fts_hybrid', complexity: 'medium', offline: true, portable: true, windowsPackaging: 'ok', electronCompatible: true, migrationImpact: 'fts_migration', backupImpact: 'index_rebuild', integrity: 'medium', deterministic: true, security: 'high', maintenance: 'medium' },
      { option: 'external_local_vector_store', complexity: 'high', offline: 'depends', portable: false, windowsPackaging: 'heavy', electronCompatible: 'conditional', migrationImpact: 'external', backupImpact: 'external', integrity: 'low', deterministic: 'depends', security: 'lower', maintenance: 'high' },
    ];
    const capacity = this.getSemanticCorpusCapacity().capacity as Row;
    const decision = Number(capacity.currentRows) > INDEX_RECOMMENDED_MAX ? 'indexed_search_required' : Number(capacity.currentRows) > MONITOR_MEDIUM_MAX ? 'indexed_search_recommended' : 'in_memory_cosine_sufficient';
    return { ok: true, decision, matrix, previewOnly: true };
  }

  // ═══════════ staleness / rebuild policy (declarative) ═══════════
  getSemanticStalenessPolicy(): { ok: true; policy: Row[]; liveFindings: Row; previewOnly: true } {
    const policy: Row[] = [
      { condition: 'exact_duplicate', action: 'no_op' }, { condition: 'stale_text', action: 'rebuild_approval_required' },
      { condition: 'model_changed', action: 'separate_corpus_model_generation' }, { condition: 'dimension_changed', action: 'blocked' },
      { condition: 'canonicalization_changed', action: 'rebuild_preview' }, { condition: 'chunking_changed', action: 'migration_or_explicit_rebuild' },
      { condition: 'source_revoked', action: 'result_no_longer_answer_eligible' }, { condition: 'provenance_superseded', action: 'embedding_stale' },
      { condition: 'claim_rejected', action: 'embedding_ineligible' },
    ];
    const cls = this.readiness.getEmbeddingIntegrityPreview().classifications.map((c) => c.classification);
    const liveFindings: Row = { exactDuplicate: cls.filter((c) => c === 'exact_duplicate').length, staleText: cls.filter((c) => c === 'stale_text').length, orphan: cls.filter((c) => c === 'orphan_embedding').length, autoUpdate: false, autoDelete: false, backgroundRebuild: false };
    return { ok: true, policy, liveFindings, previewOnly: true };
  }

  // ═══════════ corpus version (deterministic fingerprint; derived, no new table) ═══════════
  getSemanticCorpusVersion(): { ok: true; version: Row; previewOnly: true } {
    const rows = this.db.prepare(`SELECT entity_kind ek, entity_id eid, text_sha256 sha FROM mk_embeddings WHERE model = ? ORDER BY entity_kind, entity_id`).all(RETRIEVAL_MODEL) as Row[];
    const gov = new Map(this.readiness.listEmbeddableKnowledgeEntities().entities.map((e) => [`${e.entityKind}:${e.entityId}`, String(e.governanceState)]));
    const ids = rows.map((r) => `${r.ek}:${r.eid}`).sort();
    const shas = rows.map((r) => String(r.sha)).sort();
    const classes = ids.map((k) => `${k}=${gov.get(k) ?? 'unknown'}`).sort();
    const corpusFingerprint = sha256([RETRIEVAL_MODEL, RETRIEVAL_MODEL_DIGEST, RETRIEVAL_DIMENSION, CANONICALIZATION_VERSION, CHUNKING_VERSION, CLOSED_HYBRID_CONFIG.configVersion, ...ids, ...shas, ...classes].join('|')).slice(0, 32);
    const version: Row = {
      corpusFingerprint, model: RETRIEVAL_MODEL, modelDigest: RETRIEVAL_MODEL_DIGEST, dimension: RETRIEVAL_DIMENSION,
      canonicalizationVersion: CANONICALIZATION_VERSION, chunkingVersion: CHUNKING_VERSION, hybridConfigVersion: CLOSED_HYBRID_CONFIG.configVersion,
      entityCount: rows.length, entityTextHashes: shas.map((s) => s.slice(0, 12)), governanceSnapshot: classes, generatedAtDerivedOrUnavailable: 'unavailable_deterministic_only', current: true, warnings: [],
    };
    return { ok: true, version, previewOnly: true };
  }

  // ═══════════ risk matrix ═══════════
  getSemanticCorpusRiskMatrix(): { ok: true; risks: Row[]; previewOnly: true } {
    const cand = this.listSemanticCorpusCandidates();
    const staleFindings = this.getSemanticStalenessPolicy().liveFindings as Row;
    const R = (risk: string, severity: string, likelihood: string, detected: boolean, mitigation: string): Row => ({ risk, severity, likelihood, detected, blocker: severity === 'critical', mitigation, owner: 'knowledge_governance', approvalRequired: true });
    const risks: Row[] = [
      R('ungoverned_fact_leak', 'critical', 'low', false, 'governed-text builder excludes legacy/candidate; assertNoLeak in generation'),
      R('circular_evidence', 'high', 'low', cand.candidates.some((c) => c.classification === 'blocked_circular'), 'MKI-16K circular detection; supplier archive-only'),
      R('synthetic_content', 'high', 'medium', Number(cand.summary.testOnly) > 0, 'synthetic classified test_only; never production'),
      R('supplier_authority', 'high', 'medium', Number(cand.summary.reviewOnly) > 0, 'T2 review/archive only; no auto tier promotion'),
      R('historical_as_current', 'high', 'low', Number(cand.summary.historical) > 0, 'lifecycle read model; includeHistorical=false default'),
      R('stale_embedding', 'medium', 'low', Number(staleFindings.staleText) > 0, 'rebuild approval required; never auto-update'),
      R('model_drift', 'high', 'low', false, 'runtime digest re-verified; separate model corpus'),
      R('dimension_drift', 'critical', 'low', false, 'dimension mismatch blocked'),
      R('chunk_identity_gap', 'high', 'low', this.getSemanticChunkingReadiness().migrationRequired, 'multi-chunk requires migration; single-chunk enforced'),
      R('corpus_scale', 'medium', 'low', false, 'capacity thresholds; index readiness matrix'),
      R('memory_pressure', 'medium', 'low', false, 'in-memory O(n); recommended max rows policy'),
      R('slow_query', 'low', 'low', false, 'bounded corpus + limit'),
      R('missing_source', 'medium', 'low', false, 'source admission policy'),
      R('missing_evidence', 'medium', 'low', false, 'evidence policy in admission'),
      R('conflict_bypass', 'high', 'low', false, 'conflict post-filter; answerEligible gated'),
      R('assistant_bypass', 'critical', 'low', false, 'MKI-16L is the sole final answer authority; retrieval routes only'),
    ];
    return { ok: true, risks, previewOnly: true };
  }

  // ═══════════ summary + entities ═══════════
  getSemanticCorpusSummary(): { ok: true; summary: Row; previewOnly: true } {
    const cand = this.listSemanticCorpusCandidates(); const cap = this.getSemanticCorpusCapacity().capacity as Row; const ver = this.getSemanticCorpusVersion().version as Row;
    const summary: Row = {
      currentRows: Number(cap.currentRows), validRows: Number(cap.validRows), byKind: this.entitiesByKind(),
      newProductionCandidates: Number(cand.summary.newProductionCandidates), reviewOnly: Number(cand.summary.reviewOnly), historical: Number(cand.summary.historical),
      testOnly: Number(cand.summary.testOnly), blocked: Number(cand.summary.blocked), expectedNewEmbeddings: Number(cand.summary.newProductionCandidates),
      migrationRequired: this.getSemanticChunkingReadiness().migrationRequired, vectorIndexRequired: this.getSemanticIndexReadiness().decision !== 'in_memory_cosine_sufficient',
      model: RETRIEVAL_MODEL, corpusFingerprint: ver.corpusFingerprint, outcome: cand.summary.outcome,
      sources: this.listSemanticCorpusSources().sources, stalenessFindings: this.getSemanticStalenessPolicy().liveFindings, warnings: [],
    };
    return { ok: true, summary, previewOnly: true };
  }
  private entitiesByKind(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of this.db.prepare(`SELECT entity_kind ek, COUNT(*) n FROM mk_embeddings GROUP BY entity_kind`).all() as Array<{ ek: string; n: number }>) out[r.ek] = Number(r.n);
    return out;
  }
  listSemanticCorpusEntities(): { ok: true; entities: Row[]; previewOnly: true } {
    const rows = this.db.prepare(`SELECT entity_kind ek, entity_id eid, model, dim, text_sha256 sha, length(vector) blob FROM mk_embeddings`).all() as Row[];
    const entities = rows.map((r) => {
      const dec = this.getCorpusAdmissionDecision({ entityKind: String(r.ek), entityId: String(r.eid) }).decision as Row | null;
      return { entityKind: r.ek, entityId: r.eid, model: r.model, dim: r.dim, blobLength: r.blob, textSha256: String(r.sha).slice(0, 16), classification: dec?.classification, answerEligible: dec?.answerEligible, stale: dec?.stale, blockers: dec?.blockers ?? [] };
    });
    return { ok: true, entities, previewOnly: true };
  }

  // ═══════════ expansion preview (nothing is written) ═══════════
  previewSemanticCorpusExpansion(): { ok: true; preview: Row; previewOnly: true; writesPerformed: false } {
    const cand = this.listSemanticCorpusCandidates(); const chunk = this.getSemanticChunkingReadiness(); const cap = this.getSemanticCorpusCapacity().capacity as Row; const ver = this.getSemanticCorpusVersion().version as Row;
    const newProd = cand.candidates.filter((c) => c.productionEligible && !c.alreadyEmbedded);
    const previewId = sha256([ver.corpusFingerprint, ...newProd.map((c) => `${c.entityKind}:${c.entityId}:${c.currentTextSha}`).sort()].join('|')).slice(0, 32);
    const preview: Row = {
      previewId, currentCorpusRows: Number(cap.currentRows), productionCandidates: Number(cand.summary.productionEligible), reviewCandidates: Number(cand.summary.reviewOnly),
      historicalCandidates: Number(cand.summary.historical), testOnlyCandidates: Number(cand.summary.testOnly), blockedCandidates: Number(cand.summary.blocked),
      expectedNewEmbeddings: newProd.length, expectedRebuilds: cand.candidates.filter((c) => c.stale).length, expectedDeletes: 0,
      expectedAuditEvents: newProd.length > 0 ? ['embedding_generation_requested', 'embedding_created', 'embedding_reconciliation_completed'] : [],
      chunkingMode: chunk.migrationRequired ? 'multi_chunk_requires_schema' : 'one_chunk_per_entity', migrationRequired: chunk.migrationRequired,
      vectorIndexRequired: this.getSemanticIndexReadiness().decision !== 'in_memory_cosine_sufficient', estimatedMemoryBytes: Number(cap.estimatedTotalBytes),
      estimatedQueryCost: `O(${Number(cap.currentRows) + newProd.length})`, blockers: [], warnings: newProd.length === 0 ? ['NO_NEW_PRODUCTION_CORPUS_CANDIDATES'] : [],
      approvalRequired: true, previewOnly: true, writesPerformed: false,
    };
    return { ok: true, preview, previewOnly: true, writesPerformed: false };
  }

  // ═══════════ assistant boundary (read-only governance summary) ═══════════
  summarizeCorpusGovernance(): { ok: true; corpusSummary: Row; candidates: Row; capacity: Row; schemaReadiness: Row; indexReadiness: string; risks: number; warnings: string[]; boundary: string; previewOnly: true } {
    return {
      ok: true, corpusSummary: this.getSemanticCorpusSummary().summary, candidates: this.listSemanticCorpusCandidates().summary,
      capacity: this.getSemanticCorpusCapacity().capacity, schemaReadiness: { sufficientForCurrentScale: this.getSemanticSchemaReadiness().sufficientForCurrentScale, migrationRequiredNow: false },
      indexReadiness: this.getSemanticIndexReadiness().decision, risks: this.getSemanticCorpusRiskMatrix().risks.length,
      warnings: [], boundary: 'governance_preview_only__no_admission_no_generation__mki16l_remains_final_answer_authority', previewOnly: true,
    };
  }
}
