// Mobile Knowledge — Governed Semantic Retrieval, Hybrid Search & Assistant Routing (MKI-16N).
//
// A strictly READ-ONLY retrieval layer over the EXISTING governed embeddings (mk_embeddings). It embeds a query in
// memory via the local Ollama runtime (localhost only; digest+dimension re-verified; lexical-only fallback on any
// mismatch/failure), reads the existing vectors (never writes/regenerates), ranks by lexical / semantic / hybrid
// (closed server-side weights — never renderer-supplied), applies a governance post-filter, and routes the FINAL
// answer through the MKI-16L assistant. A retrieved snippet is NEVER a fact: similarity is not confidence, a nearest
// neighbour is not provenance, and an embedding row is never a citation. It performs NO write of any kind — no
// INSERT/UPDATE/DELETE, no query-vector or search-history persistence, no audit, no generation, no migration.

import crypto from 'node:crypto';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { db as singletonDb } from '../../db/database.js';
import { MobileKnowledgeSemanticReadinessService, canonicalizeText, cosineSimilarity, deserializeVectorFloat32LE, validateVector } from './mobile-knowledge-semantic-readiness.service.js';
import { MobileKnowledgeAssistantService } from './mobile-knowledge-assistant.service.js';
import { FIELD_CATALOG, resolveCanonicalKey } from './mobile-knowledge-field-catalog.js';

type Row = Record<string, unknown>;
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
const sha256 = (s: string): string => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

// the stored corpus model identity (as written in MKI-16M-R2) — retrieval only ever compares within this identity
export const RETRIEVAL_MODEL = 'nomic-embed-text';
export const RETRIEVAL_MODEL_DIGEST = '0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f';
export const RETRIEVAL_DIMENSION = 768;
const MAX_QUERY_CHARS = 512;
const ALLOWED_ENTITY_KINDS = new Set(['claim', 'device_profile', 'raw_document']);

// CLOSED hybrid config — server-side only; a renderer can NEVER change these weights.
export const CLOSED_HYBRID_CONFIG = Object.freeze({ lexicalWeight: 0.5, semanticWeight: 0.5, minimumSemanticScore: 0, maximumResults: 20, configVersion: 'closed_hybrid_config_v1' });

export type SearchMode = 'lexical_only' | 'semantic_only' | 'hybrid';
export interface GovernedKnowledgeSearchQuery {
  query?: string; profileId?: string; deviceModelId?: string; fieldKey?: string; entityKinds?: string[];
  mode?: string; currentOnly?: boolean; includeCandidateOnly?: boolean; includeHistorical?: boolean; limit?: number; details?: boolean;
}
export interface GovernedKnowledgeRetrievalResult {
  resultId: string; entityKind: string; entityId: string; fieldKeys: string[]; lexicalScore: number; semanticScore: number;
  hybridScore: number; rank: number; snippet: string; governanceState: string; candidateOnly: boolean; historical: boolean;
  current: boolean; sourceIds: string[]; claimIds: string[]; provenanceIds: string[]; answerEligible: boolean; blockers: string[]; warnings: string[];
}
export type RuntimeCheck = () => Promise<{ valid: boolean; digest: string | null; dimension: number | null; reason: string }>;
export type EmbedFn = (text: string) => Promise<number[]>;

// This module NEVER reaches the network itself (a module-wide invariant). The localhost query-embedding runtime is
// INJECTED — the electron handler supplies the real local-Ollama adapter; tests inject deterministic fakes. Absent
// an injected runtime, semantic modes safely degrade to lexical_only.
const OFFLINE_RUNTIME: RuntimeCheck = async () => ({ valid: false, digest: null, dimension: null, reason: 'no_runtime_injected' });
const OFFLINE_EMBED: EmbedFn = async () => { throw new Error('no_embedder_injected'); };

export class MobileKnowledgeSemanticRetrievalService {
  private readonly db: SqliteHandle;
  private readonly readiness: MobileKnowledgeSemanticReadinessService;
  private readonly assistant: MobileKnowledgeAssistantService;
  private readonly embedFn: EmbedFn;
  private readonly runtimeCheck: RuntimeCheck;
  constructor(deps?: { db?: SqliteHandle; embedFn?: EmbedFn; runtimeCheck?: RuntimeCheck }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.readiness = new MobileKnowledgeSemanticReadinessService({ db: this.db });
    this.assistant = new MobileKnowledgeAssistantService({ db: this.db });
    this.embedFn = deps?.embedFn ?? OFFLINE_EMBED;
    this.runtimeCheck = deps?.runtimeCheck ?? OFFLINE_RUNTIME;
  }

  // ---- governance snapshot for the whole corpus (eligibility + state), keyed by entityKind:entityId ----
  private governanceIndex(): Map<string, Row> {
    const m = new Map<string, Row>();
    for (const e of this.readiness.listEmbeddableKnowledgeEntities().entities) m.set(`${e.entityKind}:${e.entityId}`, e);
    return m;
  }
  private governedText(entityKind: string, entityId: string): { normalizedText: string; textSha256: string; fieldKeys: string[]; sourceIds: string[]; claimIds: string[]; provenanceIds: string[] } | null {
    const t = this.readiness.previewEmbeddableText({ entityKind, entityId });
    if (!t.found || !t.text) return null;
    const x = t.text as Row;
    return { normalizedText: String(x.normalizedText), textSha256: String(x.textSha256), fieldKeys: (x.fieldKeys as string[]) ?? [], sourceIds: (x.sourceIds as string[]) ?? [], claimIds: (x.claimIds as string[]) ?? [], provenanceIds: (x.provenanceIds as string[]) ?? [] };
  }

  // ═══════════ main retrieval ═══════════
  async searchGovernedKnowledge(input: GovernedKnowledgeSearchQuery): Promise<{ ok: boolean; reason?: string; requestedMode: SearchMode; effectiveMode: SearchMode; hybridConfig: typeof CLOSED_HYBRID_CONFIG; results: GovernedKnowledgeRetrievalResult[]; runtime: Row; fallbackUsed: boolean; warnings: string[]; previewOnly: true }> {
    const warnings: string[] = [];
    const rawQuery = str(input.query);
    const requestedMode: SearchMode = (['lexical_only', 'semantic_only', 'hybrid'].includes(String(input.mode)) ? String(input.mode) : 'hybrid') as SearchMode;
    const empty = (reason: string): { ok: boolean; reason?: string; requestedMode: SearchMode; effectiveMode: SearchMode; hybridConfig: typeof CLOSED_HYBRID_CONFIG; results: GovernedKnowledgeRetrievalResult[]; runtime: Row; fallbackUsed: boolean; warnings: string[]; previewOnly: true } =>
      ({ ok: false, reason, requestedMode, effectiveMode: requestedMode, hybridConfig: CLOSED_HYBRID_CONFIG, results: [], runtime: {}, fallbackUsed: false, warnings, previewOnly: true });
    if (!rawQuery) return empty('empty_query');
    if (rawQuery.length > MAX_QUERY_CHARS) return empty('query_too_long');
    // registry-only field filter; allowlisted entity kinds only
    const fieldKey = input.fieldKey ? resolveCanonicalKey(String(input.fieldKey)) : null;
    if (input.fieldKey && (!fieldKey || !FIELD_CATALOG.has(fieldKey))) return empty('unknown_field');
    const entityKinds = (input.entityKinds ?? []).map(String).filter((k) => ALLOWED_ENTITY_KINDS.has(k));
    if ((input.entityKinds ?? []).some((k) => !ALLOWED_ENTITY_KINDS.has(String(k)))) return empty('unknown_entity_kind');

    const currentOnly = input.currentOnly !== false;   // default true
    const includeCandidateOnly = input.includeCandidateOnly === true;
    const includeHistorical = input.includeHistorical === true;
    const limit = Math.min(CLOSED_HYBRID_CONFIG.maximumResults, Math.max(1, Number(input.limit) || 10));
    const qNorm = canonicalizeText(rawQuery);
    const qTokens = new Set(qNorm.split(' ').filter(Boolean));

    // ── runtime lock + query embedding (semantic modes) with lexical fallback ──
    let effectiveMode = requestedMode; let fallbackUsed = false; let qVec: number[] | null = null;
    let runtime: Row = { checked: false };
    if (requestedMode !== 'lexical_only') {
      const rc = await this.runtimeCheck();
      runtime = { checked: true, valid: rc.valid, reason: rc.reason, digestShort: (rc.digest ?? '').slice(0, 12), dimension: rc.dimension };
      if (!rc.valid) { effectiveMode = 'lexical_only'; fallbackUsed = true; warnings.push(rc.reason === 'semantic_runtime_identity_mismatch' ? 'semantic_runtime_identity_mismatch' : 'semantic_unavailable_lexical_fallback'); }
      else {
        try {
          const v = await this.embedFn(qNorm);
          const val = validateVector(v, RETRIEVAL_DIMENSION);
          if (!val.valid) { effectiveMode = 'lexical_only'; fallbackUsed = true; warnings.push(`query_vector_invalid_${val.reason}`); }
          else qVec = v;
        } catch { effectiveMode = 'lexical_only'; fallbackUsed = true; warnings.push('query_embedding_failed_lexical_fallback'); }
      }
    }

    // ── read the EXISTING corpus (model + dim match only); decode; skip corrupt ──
    const rows = this.db.prepare(`SELECT id, entity_kind ek, entity_id eid, model, dim, vector, text_sha256 sha FROM mk_embeddings WHERE model = ? AND dim = ?`).all(RETRIEVAL_MODEL, RETRIEVAL_DIMENSION) as Row[];
    const gov = this.governanceIndex();
    const out: GovernedKnowledgeRetrievalResult[] = [];
    for (const r of rows) {
      const kind = String(r.ek); const id = String(r.eid); const key = `${kind}:${id}`;
      const bytes = r.vector as Uint8Array;
      if (!bytes || bytes.byteLength !== RETRIEVAL_DIMENSION * 4) { warnings.push('corrupt_embedding_skipped'); continue; }
      const g = this.governedText(kind, id);
      const govEntity = gov.get(key);
      const orphan = !g || !govEntity;
      const stale = g ? String(r.sha) !== g.textSha256 : true;
      // scores
      let semanticScore = 0;
      if (qVec && effectiveMode !== 'lexical_only' && !stale && g) semanticScore = cosineSimilarity(qVec, deserializeVectorFloat32LE(bytes, RETRIEVAL_DIMENSION));
      const tokens = new Set((g?.normalizedText ?? '').split(' ').filter(Boolean));
      const lexicalScore = qTokens.size ? [...qTokens].filter((x) => tokens.has(x)).length / qTokens.size : 0;
      const hybridScore = CLOSED_HYBRID_CONFIG.lexicalWeight * lexicalScore + CLOSED_HYBRID_CONFIG.semanticWeight * ((semanticScore + 1) / 2);
      const candidateOnly = Boolean(govEntity?.candidateOnly);
      const historical = Boolean(govEntity?.historical);
      const synthetic = ((govEntity?.warnings as string[]) ?? []).includes('self_labeled_synthetic_test');
      const governanceState = String(govEntity?.governanceState ?? 'unsupported');
      const current = !!govEntity && governanceState === 'governed_current' && !stale && !orphan;
      const blockers: string[] = [];
      if (orphan) blockers.push('orphan_embedding');
      if (stale) blockers.push('stale_embedding');
      if (candidateOnly) blockers.push('candidate_only');
      if (historical) blockers.push('historical');
      if (synthetic) blockers.push('synthetic_production_ineligible');
      if (!govEntity?.eligible) blockers.push('not_governed');
      // answerEligible per the closed contract — a synthetic (production-ineligible) document is never answer-eligible
      const answerEligible = current && !candidateOnly && !historical && !synthetic && Boolean(govEntity?.eligible) && governanceState === 'governed_current';
      out.push({
        resultId: sha256([kind, id, RETRIEVAL_MODEL, String(r.sha), 'canon-1'].join('|')).slice(0, 24), entityKind: kind, entityId: id,
        fieldKeys: g?.fieldKeys ?? [], lexicalScore: Number(lexicalScore.toFixed(4)), semanticScore: Number(semanticScore.toFixed(4)),
        hybridScore: Number(hybridScore.toFixed(4)), rank: 0, snippet: (g?.normalizedText ?? '').slice(0, 160),
        governanceState, candidateOnly, historical, current, sourceIds: g?.sourceIds ?? [], claimIds: g?.claimIds ?? [],
        provenanceIds: g?.provenanceIds ?? [], answerEligible, blockers, warnings: [],
      });
    }

    // ── filters ──
    let filtered = out;
    if (entityKinds.length) filtered = filtered.filter((r) => entityKinds.includes(r.entityKind));
    if (fieldKey) filtered = filtered.filter((r) => r.fieldKeys.includes(fieldKey));
    if (currentOnly) filtered = filtered.filter((r) => r.current);
    if (!includeCandidateOnly) filtered = filtered.filter((r) => !r.candidateOnly);
    if (!includeHistorical) filtered = filtered.filter((r) => !r.historical);
    if (CLOSED_HYBRID_CONFIG.minimumSemanticScore > 0 && effectiveMode === 'semantic_only') filtered = filtered.filter((r) => r.semanticScore >= CLOSED_HYBRID_CONFIG.minimumSemanticScore);

    // ── dedup by (entityKind, entityId), rank by mode score, stable tie-break ──
    const seen = new Set<string>(); const deduped = filtered.filter((r) => { const k = `${r.entityKind}:${r.entityId}`; if (seen.has(k)) return false; seen.add(k); return true; });
    const scoreKey: keyof GovernedKnowledgeRetrievalResult = effectiveMode === 'lexical_only' ? 'lexicalScore' : effectiveMode === 'semantic_only' ? 'semanticScore' : 'hybridScore';
    deduped.sort((a, b) => (Number(b[scoreKey]) - Number(a[scoreKey])) || a.entityId.localeCompare(b.entityId));
    const ranked = deduped.slice(0, limit).map((r, i) => ({ ...r, rank: i + 1 }));
    return { ok: true, requestedMode, effectiveMode, hybridConfig: CLOSED_HYBRID_CONFIG, results: ranked, runtime, fallbackUsed, warnings: [...new Set(warnings)], previewOnly: true };
  }

  // convenience wrappers (all view-only)
  searchGovernedKnowledgeLexical(input: GovernedKnowledgeSearchQuery) { return this.searchGovernedKnowledge({ ...input, mode: 'lexical_only' }); }
  searchGovernedKnowledgeSemantic(input: GovernedKnowledgeSearchQuery) { return this.searchGovernedKnowledge({ ...input, mode: 'semantic_only' }); }
  searchGovernedKnowledgeHybrid(input: GovernedKnowledgeSearchQuery) { return this.searchGovernedKnowledge({ ...input, mode: 'hybrid' }); }

  // ═══════════ observability (computed on demand; NO persistence) ═══════════
  getSemanticSearchHealth(): { ok: true; health: Row; previewOnly: true } {
    const rows = this.db.prepare(`SELECT entity_kind ek, entity_id eid, model, dim, vector, text_sha256 sha FROM mk_embeddings`).all() as Row[];
    const gov = this.governanceIndex();
    let valid = 0, stale = 0, orphan = 0, corrupt = 0, wrongModel = 0;
    for (const r of rows) {
      if (String(r.model) !== RETRIEVAL_MODEL || Number(r.dim) !== RETRIEVAL_DIMENSION) { wrongModel += 1; continue; }
      const bytes = r.vector as Uint8Array;
      if (!bytes || bytes.byteLength !== RETRIEVAL_DIMENSION * 4) { corrupt += 1; continue; }
      const g = this.governedText(String(r.ek), String(r.eid));
      if (!g || !gov.get(`${r.ek}:${r.eid}`)) { orphan += 1; continue; }
      if (String(r.sha) !== g.textSha256) { stale += 1; continue; }
      valid += 1;
    }
    const health: Row = {
      runtimeVerificationMethod: 'on_demand_localhost_probe', modelExpected: RETRIEVAL_MODEL, dimensionExpected: RETRIEVAL_DIMENSION,
      embeddingRows: rows.length, validRows: valid, staleRows: stale, orphanRows: orphan, corruptRows: corrupt, wrongModelRows: wrongModel,
      answerEligibleCount: valid, hybridConfig: CLOSED_HYBRID_CONFIG, queryHistoryPersisted: false, telemetryPersisted: false,
    };
    return { ok: true, health, previewOnly: true };
  }

  // ═══════════ intent routing (closed keyword map; never free-form) ═══════════
  private resolveIntent(qNorm: string): { questionType: string; fieldKey?: string } {
    const q = qNorm;
    // ORDER matters — most specific first. "مصدر" (source) beats the field it asks about; "شاحن/شحن" (charger/
    // charging) routes to the ungoverned wattage domain, never to a battery/connector fact.
    if (/مصدر|source|دليل|evidence/.test(q)) return { questionType: 'fact_source', fieldKey: 'battery_mah' };
    if (/تعارض|conflict/.test(q)) return { questionType: 'device_conflicts' };
    if (/تاريخ|history|نسخة|version/.test(q)) return { questionType: 'fact_history', fieldKey: 'battery_mah' };
    if (/شاحن|شحن|واط|watt|wattage|charg/.test(q)) return { questionType: 'charging_wattage' };
    if (/موصل|منفذ|connector|usb|port|type-c/.test(q)) return { questionType: 'connector_type' };
    if (/بطاري|battery|mah|سعة/.test(q)) return { questionType: 'battery_capacity' };
    if (/مواصف|spec|ناقص|missing|تغطية|coverage/.test(q)) return { questionType: 'missing_knowledge' };
    return { questionType: 'unsupported' };
  }

  // ═══════════ assistant integration — retrieval ASSISTS routing; the ANSWER is MKI-16L governed ═══════════
  async searchThenAnswerDeviceKnowledgeQuestion(input: GovernedKnowledgeSearchQuery): Promise<{ ok: true; retrieval: { effectiveMode: SearchMode; fallbackUsed: boolean; topResults: Array<{ entityKind: string; entityId: string; hybridScore: number; answerEligible: boolean }>; warnings: string[] }; intent: { questionType: string; fieldKey?: string }; answer: Row; boundary: string; previewOnly: true }> {
    const search = await this.searchGovernedKnowledge(input);
    const qNorm = canonicalizeText(str(input.query) ?? '');
    const intent = this.resolveIntent(qNorm);
    // the FINAL answer is composed by the MKI-16L assistant from GOVERNED facts only — never from a snippet/score
    const answer = this.assistant.answerDeviceKnowledgeQuestion({ profileId: str(input.profileId) ?? undefined, deviceModelId: str(input.deviceModelId) ?? undefined, questionType: intent.questionType, fieldKey: intent.fieldKey, details: input.details === true }) as unknown as Row;
    return {
      ok: true,
      retrieval: { effectiveMode: search.effectiveMode, fallbackUsed: search.fallbackUsed, topResults: search.results.slice(0, 5).map((r) => ({ entityKind: r.entityKind, entityId: r.entityId, hybridScore: r.hybridScore, answerEligible: r.answerEligible })), warnings: search.warnings },
      intent, answer, boundary: 'semantic_retrieval_assists_routing_only__final_answer_requires_governed_provenance', previewOnly: true,
    };
  }
}
