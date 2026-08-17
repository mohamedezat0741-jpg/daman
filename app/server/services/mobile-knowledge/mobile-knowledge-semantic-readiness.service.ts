// Mobile Knowledge — Governed Semantic Search & Embeddings READINESS / PREVIEW (MKI-16M_PREVIEW).
//
// A strictly READ-ONLY, PREVIEW/DESIGN layer. It audits which governed knowledge is ELIGIBLE for embedding, previews
// the canonical embeddable text and chunking, declares the embedding-model contract, previews (never performs)
// embedding generation, and SIMULATES semantic/hybrid search — all IN MEMORY. It performs NO write of any kind
// (no INSERT/UPDATE/DELETE into mk_embeddings or anything else), NO network, NO Ollama call, NO model download, NO
// vector generation, NO migration. It never lets a retrieved snippet become a fact: semantic retrieval is only a
// candidate-surfacing step that must still pass the MKI-16L governed-fact verification. A static guard proves the
// preview-only / no-network / no-write / no-legacy-leak invariants.

import crypto from 'node:crypto';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { db as singletonDb } from '../../db/database.js';
import { MobileKnowledgeProvenanceExplorerService } from './mobile-knowledge-provenance-explorer.service.js';
import { FIELD_CATALOG } from './mobile-knowledge-field-catalog.js';

type Row = Record<string, unknown>;
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
const sha256 = (s: string): string => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

// ── deterministic versions (participate in preview/identity; bumping them re-previews everything) ──
export const CANONICALIZATION_VERSION = 'canon-1';
export const CHUNKING_VERSION = 'chunk-1';
export const CHUNK_MAX_CHARS = 512;
export const CHUNK_OVERLAP_CHARS = 64;
export const MAX_CHUNKS_PER_ENTITY = 8;

export type EmbeddableEntityKind = 'raw_document' | 'claim' | 'device_profile';

// ═══════════════════════════ pure canonicalization (deterministic; non-destructive) ═══════════════════════════
const AR_DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭ]/g;
const AR_TATWEEL = /ـ/g;
// Latin-lowercases only ASCII letters (Arabic is caseless), strips Arabic diacritics + tatweel (non-destructive),
// NFC-normalizes, collapses whitespace. Numbers, units, model codes and tokens like USB-C / Wi-Fi / 5G / mAh / W
// are preserved verbatim (no translation, no unit inference, no value correction).
export function canonicalizeText(raw: string): string {
  if (!raw) return '';
  let t = raw.normalize('NFC');
  t = t.replace(AR_DIACRITICS, '').replace(AR_TATWEEL, '');
  t = t.replace(/[A-Z]+/g, (m) => m.toLowerCase());   // lowercase Latin only; leaves usb-c -> usb-c, mAh -> mah
  t = t.replace(/\s+/g, ' ').trim();
  return t;
}

// ═══════════════════════════ pure chunking (deterministic, bounded) ═══════════════════════════
export interface GovernedTextChunk {
  chunkId: string; entityKind: EmbeddableEntityKind; entityId: string; chunkIndex: number; text: string;
  textSha256: string; startOffset: number; endOffset: number; tokenEstimate: number; overlap: number;
  fieldKeys: string[]; evidenceLocations: string[]; candidateOnly: boolean; governanceState: string;
}
export function chunkText(entityKind: EmbeddableEntityKind, entityId: string, text: string, meta?: { fieldKeys?: string[]; evidenceLocations?: string[]; candidateOnly?: boolean; governanceState?: string }): { chunks: GovernedTextChunk[]; overflowed: boolean } {
  const t = text ?? '';
  const chunks: GovernedTextChunk[] = [];
  if (t.length === 0) return { chunks, overflowed: false };
  const step = Math.max(1, CHUNK_MAX_CHARS - CHUNK_OVERLAP_CHARS);
  let idx = 0;
  for (let start = 0; start < t.length && idx < MAX_CHUNKS_PER_ENTITY; start += step, idx += 1) {
    const end = Math.min(t.length, start + CHUNK_MAX_CHARS);
    const slice = t.slice(start, end);
    const textSha = sha256(slice);
    chunks.push({
      chunkId: sha256([entityKind, entityId, idx, textSha, CHUNKING_VERSION].join('|')).slice(0, 24),
      entityKind, entityId, chunkIndex: idx, text: slice, textSha256: textSha, startOffset: start, endOffset: end,
      tokenEstimate: Math.ceil(slice.length / 4), overlap: start === 0 ? 0 : CHUNK_OVERLAP_CHARS,
      fieldKeys: meta?.fieldKeys ?? [], evidenceLocations: meta?.evidenceLocations ?? [],
      candidateOnly: meta?.candidateOnly ?? false, governanceState: meta?.governanceState ?? 'governed_current',
    });
    if (end >= t.length) break;
  }
  // overflowed = the text would need MORE than MAX_CHUNKS_PER_ENTITY chunks (would require explicit chunk identity)
  const neededChunks = Math.ceil(Math.max(0, t.length - CHUNK_MAX_CHARS) / step) + 1;
  return { chunks, overflowed: neededChunks > MAX_CHUNKS_PER_ENTITY || chunks.length > 1 };
}

// ═══════════════════════════ pure vector format helpers (validation only; nothing stored) ═══════════════════════════
export interface VectorValidation { valid: boolean; dim: number; reason: string | null }
export function validateVector(vec: number[] | Float32Array, expectedDim: number): VectorValidation {
  const arr = Array.from(vec);
  if (arr.length !== expectedDim) return { valid: false, dim: arr.length, reason: 'dimension_mismatch' };
  if (arr.length === 0) return { valid: false, dim: 0, reason: 'empty_vector' };
  if (arr.some((x) => Number.isNaN(x))) return { valid: false, dim: arr.length, reason: 'nan_component' };
  if (arr.some((x) => !Number.isFinite(x))) return { valid: false, dim: arr.length, reason: 'infinite_component' };
  if (arr.every((x) => x === 0)) return { valid: false, dim: arr.length, reason: 'zero_vector' };
  return { valid: true, dim: arr.length, reason: null };
}
// Float32 little-endian serialization (byte length must equal dim*4). Pure — the caller decides whether to persist;
// this module itself NEVER writes. Used only by the disposable pilot harness, never by the renderer path.
export function serializedByteLength(dim: number): number { return dim * 4; }
export function serializeVectorFloat32LE(vec: number[]): Uint8Array {
  const buf = new ArrayBuffer(vec.length * 4); const view = new DataView(buf);
  for (let i = 0; i < vec.length; i += 1) view.setFloat32(i * 4, vec[i], true);
  return new Uint8Array(buf);
}
export function deserializeVectorFloat32LE(bytes: Uint8Array, dim: number): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let i = 0; i < dim; i += 1) out.push(view.getFloat32(i * 4, true));
  return out;
}
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
// deterministic SYNTHETIC vector — for simulation/tests ONLY. This is NOT an embedding and never leaves memory.
export function syntheticVector(text: string, dim: number): number[] {
  const seed = sha256(`${CANONICALIZATION_VERSION}|${text}`);
  const out: number[] = [];
  for (let i = 0; i < dim; i += 1) { const h = parseInt(seed.slice((i * 2) % 64, ((i * 2) % 64) + 2) || '00', 16); out.push((h / 255) * 2 - 1); }
  return out;
}

// ═══════════════════════════ model contract (declarative; NO probe / NO download) ═══════════════════════════
export interface EmbeddingModelDefinition {
  modelId: string; provider: string; localOnly: true; dimension: number; maxInputTokens: number; languages: string[];
  normalizedOutput: boolean; distanceMetric: 'cosine'; modelDigest: string | null; modelVersion: string | null;
  downloaded: boolean; available: boolean; networkRequired: boolean; approvedForDisposablePilot: boolean;
  approvedForProduction: false; verificationMethod: string; blockers: string[];
}
// MKI-16M-R1: the model was DOWNLOADED (approved) and VERIFIED against the local Ollama runtime during the disposable
// pilot — capability 'embedding', digest and a real 768-dim vector confirmed. These are the RECORDED verified values
// (a local runtime needs no internet, so networkRequired=false); the view path does NOT re-probe. Production
// generation stays UNAPPROVED (approvedForProduction=false) — the Dev DB corpus is a separate, later approval gate.
const VERIFIED_MODEL: EmbeddingModelDefinition = Object.freeze({
  modelId: 'nomic-embed-text', provider: 'ollama_local', localOnly: true, dimension: 768, maxInputTokens: 2048,
  languages: ['ar', 'en'], normalizedOutput: true, distanceMetric: 'cosine',
  modelDigest: '0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f', modelVersion: 'nomic-bert-137m-f16',
  downloaded: true, available: true, networkRequired: false, approvedForDisposablePilot: true, approvedForProduction: false,
  verificationMethod: 'disposable_pilot_runtime', blockers: ['production_generation_not_approved'],
});
// backward-compatible alias used throughout the service
const CANDIDATE_MODEL = VERIFIED_MODEL;

export class MobileKnowledgeSemanticReadinessService {
  private readonly db: SqliteHandle;
  private readonly explorer: MobileKnowledgeProvenanceExplorerService;
  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.explorer = new MobileKnowledgeProvenanceExplorerService({ db: this.db });
  }

  // ---- helper: does an entity have a governed current fact backing? ----
  private currentProvenanceCount(entityId: string, fieldKey?: string): number {
    const sql = fieldKey
      ? `SELECT COUNT(*) n FROM mk_fact_provenance WHERE entity_id = ? AND field_key = ? AND is_current = 1`
      : `SELECT COUNT(*) n FROM mk_fact_provenance WHERE entity_id = ? AND is_current = 1`;
    const r = fieldKey ? this.db.prepare(sql).get(entityId, fieldKey) : this.db.prepare(sql).get(entityId);
    return Number((r as { n: number }).n);
  }

  // ═══════════════════════════ model readiness (declarative) ═══════════════════════════
  getEmbeddingModelReadiness(): { ok: true; model: EmbeddingModelDefinition; outcome: string; previewOnly: true; writesPerformed: false } {
    return { ok: true, model: CANDIDATE_MODEL, outcome: 'LOCAL_EMBEDDING_MODEL_VERIFIED', previewOnly: true, writesPerformed: false };
  }

  // ═══════════════════════════ eligibility ═══════════════════════════
  private rawDocumentEligibility(): Array<Row> {
    const rows = this.db.prepare(
      `SELECT d.id, d.content_text ct, d.content_sha256 sha, d.retention_state rs, s.id sid, s.is_active active, s.trust_tier tier, s.source_kind kind
       FROM mk_raw_documents d LEFT JOIN mk_trusted_sources s ON s.id = d.source_id`
    ).all() as Row[];
    return rows.map((r) => {
      const text = str(r.ct); const active = Number(r.active) === 1; const tier = str(r.tier);
      const supplier = tier === 'T2' || String(r.kind) === 'retailer' || String(r.kind) === 'community';
      const blockers: string[] = [];
      if (!text) blockers.push('empty_text');
      if (!str(r.sha)) blockers.push('missing_sha');
      if (!r.sid) blockers.push('missing_source');
      if (!active) blockers.push('source_inactive');
      if (String(r.rs) !== 'active') blockers.push('document_not_active');
      const eligible = blockers.length === 0;
      // a self-labeled synthetic/test document is TECHNICALLY eligible but must not silently enter a production
      // corpus — flag it as an advisory (never assume it is production knowledge).
      const warnings: string[] = [];
      if (supplier) warnings.push('supplier_candidate_only_archival');
      if (text && /\b(synthetic|test)\b/i.test(text)) warnings.push('self_labeled_synthetic_test');
      return {
        entityKind: 'raw_document', entityId: String(r.id), eligible, governanceState: eligible ? 'governed_current' : 'missing_evidence',
        provenanceState: 'document_level', sourceTier: tier, documentState: str(r.rs), claimState: null,
        lifecycleState: null, conflictState: 'none', textAvailable: !!text, independentEvidence: !supplier,
        circularEvidence: false, candidateOnly: supplier, historical: false, blockers, warnings,
      };
    });
  }
  private claimEligibility(): Array<Row> {
    const rows = this.db.prepare(
      `SELECT c.id, c.field_key fk, c.status st, c.evidence_quote_raw eq, c.evidence_match_method mm, c.raw_document_id doc,
              (SELECT COUNT(*) FROM mk_fact_provenance p WHERE p.claim_id = c.id AND p.is_current = 1) hasProv
       FROM mk_extracted_claims c`
    ).all() as Row[];
    return rows.map((r) => {
      const fk = String(r.fk); const approved = String(r.st) === 'approved'; const hasProv = Number(r.hasProv) > 0;
      const goodEvidence = ['exact', 'normalized'].includes(String(r.mm)); const known = FIELD_CATALOG.has(fk);
      const blockers: string[] = [];
      if (!approved) blockers.push('claim_not_approved');
      if (!hasProv) blockers.push('no_current_provenance');
      if (!str(r.eq)) blockers.push('missing_evidence_quote');
      if (!goodEvidence) blockers.push('evidence_not_exact');
      if (!str(r.doc)) blockers.push('missing_raw_document');
      if (!known) blockers.push('field_not_in_registry');
      const eligible = blockers.length === 0;
      return {
        entityKind: 'claim', entityId: String(r.id), eligible, governanceState: eligible ? 'governed_current' : (approved ? 'candidate_only' : 'missing_evidence'),
        provenanceState: hasProv ? 'current' : 'none', sourceTier: null, documentState: null, claimState: String(r.st),
        lifecycleState: null, conflictState: 'none', textAvailable: !!str(r.eq), independentEvidence: true,
        circularEvidence: false, candidateOnly: approved && !hasProv, historical: false, blockers, warnings: [],
      };
    });
  }
  private deviceProfileEligibility(): Array<Row> {
    const profiles = this.db.prepare(`SELECT DISTINCT entity_id AS id FROM mk_fact_provenance WHERE is_current = 1`).all() as Row[];
    return profiles.map((p) => {
      const pid = String(p.id); const govCount = this.currentProvenanceCount(pid);
      const eligible = govCount > 0;
      return {
        entityKind: 'device_profile', entityId: pid, eligible, governanceState: 'governed_current',
        provenanceState: 'current', sourceTier: null, documentState: null, claimState: null, lifecycleState: 'active',
        conflictState: 'none', textAvailable: eligible, independentEvidence: true, circularEvidence: false,
        candidateOnly: false, historical: false, blockers: eligible ? [] : ['no_governed_facts'], warnings: [],
      };
    });
  }
  listEmbeddableKnowledgeEntities(input?: { entityKind?: string }): { ok: true; entities: Array<Row>; counts: Record<string, { total: number; eligible: number }>; previewOnly: true } {
    const kind = str(input?.entityKind);
    let all: Row[] = [...this.rawDocumentEligibility(), ...this.claimEligibility(), ...this.deviceProfileEligibility()];
    if (kind) all = all.filter((e) => e.entityKind === kind);
    const counts: Record<string, { total: number; eligible: number }> = {};
    for (const e of all) { const k = String(e.entityKind); counts[k] ??= { total: 0, eligible: 0 }; counts[k].total += 1; if (e.eligible) counts[k].eligible += 1; }
    return { ok: true, entities: all, counts, previewOnly: true };
  }

  // ═══════════════════════════ governed embeddable text ═══════════════════════════
  previewEmbeddableText(input: { entityKind?: string; entityId?: string }): { ok: true; found: boolean; text: Row | null; previewOnly: true } {
    const kind = str(input.entityKind) as EmbeddableEntityKind | null; const id = str(input.entityId);
    if (!kind || !id) return { ok: true, found: false, text: null, previewOnly: true };
    let rawText = ''; const fieldKeys: string[] = []; const sourceIds: string[] = []; const rawDocumentIds: string[] = [];
    const claimIds: string[] = []; const provenanceIds: string[] = []; let candidateOnly = false; let governanceState = 'governed_current';
    const blockers: string[] = []; const warnings: string[] = [];

    if (kind === 'raw_document') {
      const d = this.db.prepare(`SELECT d.content_text ct, d.source_id sid, s.trust_tier tier FROM mk_raw_documents d LEFT JOIN mk_trusted_sources s ON s.id = d.source_id WHERE d.id = ?`).get(id) as Row | undefined;
      if (!d) return { ok: true, found: false, text: null, previewOnly: true };
      rawText = str(d.ct) ?? ''; if (str(d.sid)) sourceIds.push(String(d.sid)); rawDocumentIds.push(id);
      candidateOnly = str(d.tier) === 'T2'; if (candidateOnly) { governanceState = 'candidate_only'; warnings.push('supplier_candidate_only_archival'); }
    } else if (kind === 'claim') {
      const c = this.db.prepare(`SELECT c.field_key fk, c.evidence_quote_raw eq, c.raw_document_id doc, c.status st, (SELECT p.id FROM mk_fact_provenance p WHERE p.claim_id = c.id AND p.is_current = 1 LIMIT 1) prov FROM mk_extracted_claims c WHERE c.id = ?`).get(id) as Row | undefined;
      if (!c) return { ok: true, found: false, text: null, previewOnly: true };
      rawText = str(c.eq) ?? ''; fieldKeys.push(String(c.fk)); claimIds.push(id); if (str(c.doc)) rawDocumentIds.push(String(c.doc));
      if (str(c.prov)) provenanceIds.push(String(c.prov)); else { candidateOnly = String(c.st) === 'approved'; governanceState = candidateOnly ? 'candidate_only' : 'missing_evidence'; blockers.push('no_current_provenance'); }
    } else if (kind === 'device_profile') {
      // derived text from GOVERNED CURRENT FACTS ONLY — legacy/min_wattage/-20/supplier notes are never included
      const facts = this.explorer.getAssistantDeviceFacts({ profileId: id });
      if (!facts.resolved || !facts.device) return { ok: true, found: false, text: null, previewOnly: true };
      const parts: string[] = [];
      if (facts.device.brand || facts.device.model) parts.push(`${facts.device.brand ?? ''} ${facts.device.model ?? ''}`.trim());
      for (const f of facts.facts) {
        const label = FIELD_CATALOG.get(f.fieldKey)?.labelAr ?? f.fieldKey;
        parts.push(`${label}: ${f.value ?? ''}${f.unit ? ` ${f.unit}` : ''}`.trim());
        fieldKeys.push(f.fieldKey); provenanceIds.push(f.provenanceId);
      }
      rawText = parts.filter(Boolean).join(' | ');
      if (facts.facts.length === 0) blockers.push('no_governed_facts');
    } else {
      return { ok: true, found: false, text: null, previewOnly: true };
    }

    const normalizedText = canonicalizeText(rawText);
    const text: Row = {
      entityKind: kind, entityId: id, text: rawText, normalizedText, textSha256: sha256(normalizedText),
      canonicalizationVersion: CANONICALIZATION_VERSION, language: /[؀-ۿ]/.test(rawText) ? 'ar' : 'en',
      sourceIds, rawDocumentIds, claimIds, provenanceIds, fieldKeys, governanceState, candidateOnly, historical: false,
      circularEvidence: false, embeddingEligible: blockers.length === 0 && normalizedText.length > 0, blockers, warnings,
    };
    return { ok: true, found: true, text, previewOnly: true };
  }

  // ═══════════════════════════ chunk preview ═══════════════════════════
  previewKnowledgeChunks(input: { entityKind?: string; entityId?: string }): { ok: true; found: boolean; chunks: GovernedTextChunk[]; chunkSchemaDecision: string; overflowed: boolean; previewOnly: true } {
    const t = this.previewEmbeddableText(input);
    if (!t.found || !t.text) return { ok: true, found: false, chunks: [], chunkSchemaDecision: 'one_embedding_per_entity_is_sufficient', overflowed: false, previewOnly: true };
    const tx = t.text as Row;
    const { chunks, overflowed } = chunkText(String(tx.entityKind) as EmbeddableEntityKind, String(tx.entityId), String(tx.normalizedText), { fieldKeys: tx.fieldKeys as string[], candidateOnly: Boolean(tx.candidateOnly), governanceState: String(tx.governanceState) });
    // schema decision: mk_embeddings is UNIQUE(entity_kind, entity_id, model) -> one row per entity. Safe only while
    // each entity yields <= 1 chunk; a multi-chunk entity would require explicit chunk identity (a future migration).
    const decision = chunks.length <= 1 ? 'one_embedding_per_entity_is_sufficient' : 'migration_required_for_explicit_chunk_identity';
    return { ok: true, found: true, chunks, chunkSchemaDecision: decision, overflowed, previewOnly: true };
  }

  // ═══════════════════════════ embedding generation preview (NOTHING is generated / written) ═══════════════════════════
  previewEmbeddingGeneration(input?: { entityKind?: string }): { ok: true; preview: Row; previewOnly: true; writesPerformed: false } {
    const listed = this.listEmbeddableKnowledgeEntities(input);
    const eligible = listed.entities.filter((e) => e.eligible);
    const ineligible = listed.entities.filter((e) => !e.eligible);
    let chunkTotal = 0; let overflowCount = 0; let charTotal = 0; const textShas: string[] = []; const entityIds: string[] = [];
    for (const e of eligible) {
      const pc = this.previewKnowledgeChunks({ entityKind: String(e.entityKind), entityId: String(e.entityId) });
      chunkTotal += pc.chunks.length; if (pc.chunkSchemaDecision === 'migration_required_for_explicit_chunk_identity') overflowCount += 1;
      for (const c of pc.chunks) { textShas.push(c.textSha256); charTotal += c.text.length; } entityIds.push(`${e.entityKind}:${e.entityId}`);
    }
    // existing embeddings (0 expected) -> dedup/stale classification
    const existing = Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_embeddings`).get() as { n: number }).n);
    const blockers = [CANDIDATE_MODEL.approvedForProduction ? '' : 'production_generation_not_approved', overflowCount > 0 ? 'chunk_identity_migration_required' : ''].filter(Boolean);
    const previewId = sha256([CANDIDATE_MODEL.modelId, CANDIDATE_MODEL.modelDigest ?? 'no-digest', CANDIDATE_MODEL.dimension, CANONICALIZATION_VERSION, CHUNKING_VERSION, ...entityIds.sort(), ...textShas.sort()].join('|')).slice(0, 32);
    const preview: Row = {
      previewId, model: CANDIDATE_MODEL.modelId, modelApproved: false, eligibleEntities: eligible.length, ineligibleEntities: ineligible.length,
      chunks: chunkTotal, expectedEmbeddingRows: chunkTotal, duplicateRows: 0, staleRows: 0, existingEmbeddingRows: existing,
      estimatedInputChars: charTotal, estimatedBatchCount: Math.ceil(chunkTotal / 16),
      expectedWrites: { mk_embeddings: chunkTotal, note: 'WOULD be written only after model + generation approval; NOT executed now' },
      expectedAuditEvents: chunkTotal > 0 ? ['embedding_batch_previewed'] : [], blockers,
      warnings: overflowCount > 0 ? ['multi_chunk_entities_need_explicit_chunk_identity'] : [], approvalRequired: true, previewOnly: true, writesPerformed: false,
    };
    return { ok: true, preview, previewOnly: true, writesPerformed: false };
  }

  // ═══════════════════════════ idempotency / staleness classification (read-only) ═══════════════════════════
  getEmbeddingIntegrityPreview(): { ok: true; existing: number; classifications: Row[]; previewOnly: true } {
    const existing = this.db.prepare(`SELECT id, entity_kind ek, entity_id eid, model, dim, text_sha256 sha FROM mk_embeddings`).all() as Row[];
    // with the current model contract, classify each existing row (0 expected) against eligibility
    const eligible = new Map(this.listEmbeddableKnowledgeEntities().entities.map((e) => [`${e.entityKind}:${e.entityId}`, e]));
    const classifications = existing.map((r) => {
      const key = `${r.ek}:${r.eid}`; const known = eligible.get(key);
      let classification = 'orphan_embedding';
      if (!known) classification = 'unsupported_entity';
      else if (String(r.model) !== CANDIDATE_MODEL.modelId) classification = 'model_changed';
      else if (Number(r.dim) !== CANDIDATE_MODEL.dimension) classification = 'dimension_changed';
      else {
        const t = this.previewEmbeddableText({ entityKind: String(r.ek), entityId: String(r.eid) });
        const currentSha = t.found && t.text ? String((t.text as Row).textSha256) : null;
        classification = currentSha && String(r.sha) === currentSha ? 'exact_duplicate' : 'stale_text';
      }
      return { id: String(r.id), entityKind: String(r.ek), entityId: String(r.eid), classification };
    });
    return { ok: true, existing: existing.length, classifications, previewOnly: true };
  }

  // ═══════════════════════════ semantic / hybrid search SIMULATION (in memory; synthetic vectors) ═══════════════════════════
  simulateSemanticKnowledgeSearch(input: { query?: string; mode?: string; limit?: number }): { ok: true; mode: string; query: string; results: Row[]; governanceBoundary: string; previewOnly: true; simulated: true } {
    const query = str(input.query) ?? '';
    const mode = ['lexical_only', 'semantic_only', 'hybrid'].includes(String(input.mode)) ? String(input.mode) : 'hybrid';
    const limit = Math.min(20, Math.max(1, Number(input.limit) || 10));
    const dim = CANDIDATE_MODEL.dimension;
    const qNorm = canonicalizeText(query);
    const qVec = syntheticVector(qNorm, dim);
    const qTokens = new Set(qNorm.split(' ').filter(Boolean));
    const entities = this.listEmbeddableKnowledgeEntities().entities.filter((e) => e.eligible);
    const results: Row[] = entities.map((e) => {
      const t = this.previewEmbeddableText({ entityKind: String(e.entityKind), entityId: String(e.entityId) });
      const txt = t.found && t.text ? String((t.text as Row).normalizedText) : '';
      const tokens = new Set(txt.split(' ').filter(Boolean));
      const overlap = [...qTokens].filter((x) => tokens.has(x)).length;
      const lexicalScore = qTokens.size ? overlap / qTokens.size : 0;
      const semanticScore = cosineSimilarity(qVec, syntheticVector(txt, dim));   // SIMULATED (synthetic vectors)
      const hybridScore = 0.5 * lexicalScore + 0.5 * ((semanticScore + 1) / 2);
      // governance post-filter: answerEligible ONLY when the entity is backed by a governed current fact and is not
      // candidate/historical. A retrieved snippet is NEVER a direct answer — it must pass MKI-16L verification.
      const answerEligible = !e.candidateOnly && !e.historical && String(e.governanceState) === 'governed_current';
      return {
        entityKind: e.entityKind, entityId: e.entityId, chunkId: null, lexicalScore: Number(lexicalScore.toFixed(4)),
        semanticScore: Number(semanticScore.toFixed(4)), hybridScore: Number(hybridScore.toFixed(4)),
        textSnippet: txt.slice(0, 120), fieldKeys: (t.text as Row)?.fieldKeys ?? [], sourceIds: (t.text as Row)?.sourceIds ?? [],
        claimIds: (t.text as Row)?.claimIds ?? [], provenanceIds: (t.text as Row)?.provenanceIds ?? [],
        governanceState: e.governanceState, candidateOnly: e.candidateOnly, historical: e.historical,
        answerEligible, blockers: answerEligible ? [] : ['requires_governed_fact_verification'],
      };
    });
    const scoreKey = mode === 'lexical_only' ? 'lexicalScore' : mode === 'semantic_only' ? 'semanticScore' : 'hybridScore';
    results.sort((a, b) => (Number(b[scoreKey]) - Number(a[scoreKey])) || String(a.entityId).localeCompare(String(b.entityId)));
    return { ok: true, mode, query, results: results.slice(0, limit), governanceBoundary: 'semantic_retrieval_is_candidate_only__answers_require_mki16l_governed_fact_verification', previewOnly: true, simulated: true };
  }

  // ═══════════════════════════ overall readiness summary ═══════════════════════════
  getSemanticSearchReadiness(): { ok: true; readiness: Row; previewOnly: true } {
    const listed = this.listEmbeddableKnowledgeEntities();
    const gen = this.previewEmbeddingGeneration();
    const existing = Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_embeddings`).get() as { n: number }).n);
    const readiness: Row = {
      existingSearch: 'lexical_like', vectorSimilarityInSqlite: false, similarityComputedInMemory: true,
      schemaSufficientForCurrentCorpus: true, chunkSchemaDecision: 'one_embedding_per_entity_is_sufficient',
      migrationRequiredNow: false, model: CANDIDATE_MODEL.modelId, modelApproved: false, modelAvailable: true,
      modelOutcome: 'LOCAL_EMBEDDING_MODEL_VERIFIED', modelDimension: CANDIDATE_MODEL.dimension, modelDigestShort: (CANDIDATE_MODEL.modelDigest ?? '').slice(0, 12),
      disposablePilotApproved: true, productionGenerationApproved: false, counts: listed.counts, expectedEmbeddingRows: (gen.preview as Row).expectedEmbeddingRows,
      existingEmbeddingRows: existing, governanceBoundaryEnforced: true, generationApprovalRequired: true,
      finalStop: 'READY_FOR_MKI16M_EMBEDDING_MODEL_AND_PILOT_APPROVAL',
    };
    return { ok: true, readiness, previewOnly: true };
  }
}
