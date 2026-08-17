// Mobile Knowledge — Structured Claim Extraction (MKI-16B). Backend service only.
//
// Orchestrates ONE extraction run over an immutable raw document through the EXISTING Ollama gateway's structured
// mode. Ollama is extractor/analyst ONLY: its output is contract-constrained JSON — it never writes facts, never
// picks tables/columns/SQL, never approves, never resolves conflicts, never acts. This service owns ALL writes to
// mk_extracted_claims; job-status transitions go through the jobs-table owner (AcquisitionJobService); every
// lifecycle event lands in the append-only knowledge audit with the session actor and one correlationId per run.
// Claims persist ONLY after parse + Zod + evidence verification (evnorm-1) + registry classification, inside ONE
// transaction — a failure anywhere writes ZERO claims and moves the job extracting -> failed. Idempotency: the
// same (document, model, promptSha) never re-extracts; the prior result is returned as 'already_extracted'.
// Out of scope by design: review/approve, conflict groups, provenance, embeddings, fact publishing.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { MobileKnowledgeAcquisitionJobService } from './mobile-knowledge-acquisition-job.service.js';
import { matchEvidence } from './mobile-knowledge-evidence.js';
import { isPublishableField } from './mobile-knowledge-field-registry.js';
import {
  buildExtractionSystemPrompt, buildExtractionUserPrompt, computeExtractionPromptSha,
  ExtractionResultZ, EXTRACTION_PROMPT_VERSION, MAX_EXTRACTION_CONTENT_CHARS, UNMAPPED_CLAIM_KEY,
  EXTRACTION_JSON_SCHEMA, EXTRACTION_SCHEMA_ID, EXTRACTION_SCHEMA_VERSION, EXTRACTION_SCHEMA_SHA,
  type ExtractionDocumentMeta, type ExtractionResult,
} from './mobile-knowledge-extraction-contract.js';
import type { StructuredGenerateInput, StructuredGenerateResult } from '../ai/ollama-gateway.service.js';

// the minimal gateway surface this service needs — injectable for tests (mock; CI never needs a live Ollama)
export interface StructuredGateway {
  generateStructured<T>(input: StructuredGenerateInput<T>): Promise<StructuredGenerateResult<T>>;
  checkHealth(): Promise<{ status: string; details: Record<string, unknown>; lastCheckedAt: string | null; latencyMs: number | null; model: string; enabled: boolean }>;
}

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

// MKI-16B-R1 (integrity fix): ONE canonical error-category map. Gateway/internal names are normalized here and
// retry decisions run on the CANONICAL value only (never free text, never raw aliases scattered around).
const CANONICAL_ERROR_CATEGORY: Record<string, string> = {
  connection: 'connection_refused', connection_refused: 'connection_refused',
  empty_response: 'empty_output', empty_output: 'empty_output',
  model_not_available: 'model_temporarily_unavailable', model_temporarily_unavailable: 'model_temporarily_unavailable',
  unavailable: 'model_temporarily_unavailable',
  timeout: 'timeout', aborted: 'aborted', invalid_json: 'invalid_json', schema_validation: 'schema_validation',
  non_local_base_url: 'non_local_base_url',
  blocked: 'safety_rejection', safety_rejection: 'safety_rejection',
  persist_failed: 'internal_integrity_error', internal_integrity_error: 'internal_integrity_error',
  source_inactive: 'source_inactive', illegal_job_state: 'illegal_job_state', content_too_large: 'content_too_large',
};
export function toCanonicalErrorCategory(category: string | null | undefined): string | null {
  const c = category == null ? null : String(category).trim();
  if (!c) return null;
  return CANONICAL_ERROR_CATEGORY[c] ?? c;
}
const RETRYABLE_CATEGORIES = new Set([
  'connection_refused', 'timeout', 'aborted', 'invalid_json', 'schema_validation', 'empty_output', 'model_temporarily_unavailable',
]);
const NON_RETRYABLE_AR: Record<string, string> = {
  non_local_base_url: 'عنوان المحرك غير محلي — صحح الإعداد أولًا.',
  safety_rejection: 'رفض أمان — هذا الطلب محظور بسياسة الأمان.',
  source_inactive: 'المصدر موقوف — فعّله ثم أعد المحاولة.',
  illegal_job_state: 'حالة المهمة لا تسمح — راجع دورة المهمة.',
  content_too_large: 'المستند أكبر من حد الاستخراج — المراجعة اليدوية هي المسار.',
  internal_integrity_error: 'خلل تكامل داخلي — يحتاج فحصًا فنيًا قبل أي إعادة.',
};
export function isRetryableCategory(category: string | null): boolean {
  const canonical = toCanonicalErrorCategory(category);
  return canonical != null && RETRYABLE_CATEGORIES.has(canonical);
}

export type ExtractionRunStatus = 'extracted' | 'already_extracted' | 'failed' | 'cancelled' | 'blocked';
export interface ExtractionRunResult {
  ok: true; status: ExtractionRunStatus; documentId: string; jobId: string; model: string | null;
  promptSha: string | null; promptVersion: string; correlationId: string | null;
  counts: { total: number; pending: number; technicalRejected: number; unmapped: number };
  errorCategory?: string; message: string;
}

export class MobileKnowledgeClaimExtractionService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly jobs: MobileKnowledgeAcquisitionJobService;
  private readonly gateway: StructuredGateway | null;
  // active runs by documentId — enables explicit user cancellation (no background jobs; one run per document)
  private readonly activeRuns = new Map<string, AbortController>();

  constructor(deps?: { db?: SqliteHandle; gateway?: StructuredGateway; jobs?: MobileKnowledgeAcquisitionJobService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.jobs = deps?.jobs ?? new MobileKnowledgeAcquisitionJobService({ db: this.db });
    this.gateway = deps?.gateway ?? null; // wired at the IPC layer with the real gateway singleton
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }

  private claimCounts(documentId: string, model: string, promptSha: string) {
    const rows = this.db.prepare(
      `SELECT status, field_key AS fieldKey, COUNT(*) n FROM mk_extracted_claims
       WHERE raw_document_id = ? AND extractor_model = ? AND extractor_prompt_sha = ? GROUP BY status, field_key`
    ).all(documentId, model, promptSha) as Array<{ status: string; fieldKey: string; n: number }>;
    const counts = { total: 0, pending: 0, technicalRejected: 0, unmapped: 0 };
    for (const r of rows) {
      counts.total += Number(r.n);
      if (r.status === 'pending') counts.pending += Number(r.n);
      if (r.status === 'technical_rejected') counts.technicalRejected += Number(r.n);
      if (r.fieldKey === UNMAPPED_CLAIM_KEY) counts.unmapped += Number(r.n);
    }
    return counts;
  }

  // MKI-16B-R1 (integrity fix): the last failure MATCHING the exact attempt identity. A job may hold several
  // documents / models / attempts — a generic per-job lookup would leak the wrong failure. Match on jobId +
  // documentId (+ model + promptSha when known), always from the STRUCTURED details_json — never free text.
  private lastExtractionFailure(jobId: string, documentId: string, model?: string | null, promptSha?: string | null): {
    errorCategory: string | null; at: string | null; correlationId: string | null; model: string | null; promptSha: string | null;
  } | null {
    const rows = this.db.prepare(
      `SELECT details_json AS d, created_at AS c, correlation_id AS corr FROM mk_knowledge_audit_events
       WHERE entity_kind = 'acquisition_job' AND entity_id = ? AND event_type = 'extraction_failed'
       ORDER BY created_at DESC LIMIT 50`
    ).all(jobId) as Row[];
    for (const row of rows) {
      let d: Row = {};
      try { d = JSON.parse(String(row.d ?? '{}')) as Row; } catch { continue; }
      if (String(d.documentId ?? '') !== documentId) continue;
      if (model != null && str(d.model) !== model) continue;
      if (promptSha != null && str(d.promptSha) !== promptSha) continue;
      return {
        errorCategory: toCanonicalErrorCategory(str(d.errorCategory)), at: str(row.c),
        correlationId: str(row.corr), model: str(d.model), promptSha: str(d.promptSha),
      };
    }
    return null;
  }

  async startExtraction(input: { documentId?: string; model?: string; actorId?: string; nowMs?: number }): Promise<ExtractionRunResult> {
    const documentId = str(input.documentId);
    const actorId = str(input.actorId);
    if (!documentId) throw new Error('documentId is required');
    if (!actorId) throw new Error('actorId is required');
    if (!this.gateway) throw new Error('extraction gateway is not configured');
    const promptVersion = EXTRACTION_PROMPT_VERSION;

    // ---- preconditions (all read-only) ----
    const doc = this.db.prepare(
      `SELECT d.id, d.job_id AS jobId, d.source_id AS sourceId, d.content_text AS contentText, d.char_count AS charCount,
              d.source_title AS sourceTitle, d.source_ref AS sourceRef, d.language, d.region, d.published_at AS publishedAt,
              j.status AS jobStatus, s.is_active AS sourceActive, s.trust_tier AS trustTier, s.source_name AS sourceName
       FROM mk_raw_documents d
       JOIN mk_acquisition_jobs j ON j.id = d.job_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE d.id = ? LIMIT 1`
    ).get(documentId) as Row | undefined;
    if (!doc) throw new Error('unknown documentId');
    const jobId = String(doc.jobId);
    const correlationId = jobId;

    const blocked = (reason: string, category: string): ExtractionRunResult => {
      this.audit.record({ entityKind: 'raw_document', entityId: documentId, eventType: 'extraction_requested', actorId, details: { blocked: reason }, correlationId, atIso: this.now(input.nowMs) });
      return { ok: true, status: 'blocked', documentId, jobId, model: str(input.model), promptSha: null, promptVersion, correlationId, counts: { total: 0, pending: 0, technicalRejected: 0, unmapped: 0 }, errorCategory: category, message: reason };
    };
    if (Number(doc.sourceActive) !== 1) return blocked('المصدر موقوف — فعّله قبل الاستخراج.', 'source_inactive');
    const jobStatus = String(doc.jobStatus);
    // MKI-16B-R1: 'failed' is no longer a dead end — it may proceed ONLY as an explicit, server-decided retry.
    const isRetry = jobStatus === 'failed';
    if (!['captured', 'extracted', 'failed'].includes(jobStatus)) return blocked(`حالة المهمة '${doc.jobStatus}' لا تسمح بالاستخراج.`, 'illegal_job_state');
    const contentText = String(doc.contentText ?? '');
    if (contentText.length > MAX_EXTRACTION_CONTENT_CHARS) return blocked(`المستند أكبر من حد الاستخراج (${MAX_EXTRACTION_CONTENT_CHARS} حرفًا) — المراجعة اليدوية متاحة دائمًا.`, 'content_too_large');
    if (this.activeRuns.has(documentId)) return blocked('يوجد استخراج جارٍ لهذا المستند بالفعل.', 'already_running');

    // engine availability + model policy (renderer-sent model names are validated against the LOCAL list)
    const health = await this.gateway.checkHealth();
    const models = Array.isArray(health.details?.models) ? (health.details.models as string[]) : [];
    const model = str(input.model) ?? String(health.model ?? '');
    if (health.status === 'offline' || !health.enabled) return blocked('محرك الذكاء المحلي غير متاح. يمكنك متابعة الالتقاط والمراجعة اليدوية.', 'ollama_unavailable');
    if (!model || !models.includes(model)) return blocked(`الموديل '${model || '-'}' غير موجود في قائمة الموديلات المحلية.`, 'model_not_available');

    // prompt contract (fixed, versioned) + idempotency on (document, model, promptSha)
    const meta: ExtractionDocumentMeta = {
      sourceTitle: str(doc.sourceTitle), sourceRef: str(doc.sourceRef), language: str(doc.language),
      region: str(doc.region), publishedAt: str(doc.publishedAt), trustTier: String(doc.trustTier), sourceName: String(doc.sourceName),
    };
    const systemPrompt = buildExtractionSystemPrompt();
    const userPrompt = buildExtractionUserPrompt(meta, contentText);
    const promptSha = computeExtractionPromptSha(systemPrompt, userPrompt);
    const existing = this.claimCounts(documentId, model, promptSha);
    if (existing.total > 0) {
      // a matching SUCCESSFUL result exists — return it; this also blocks retry (idempotency wins, rule 11).
      // MKI-16B-R3: if a LATER unrelated attempt knocked the job to failed (or it sits at captured) while THIS
      // matching success exists, heal the status through the jobs-table owner (evidence-driven, no Ollama call,
      // no claim writes). Once healed the status leaves the reconcilable set — no duplicate reconciliation.
      let reconciled = false;
      if (['failed', 'captured'].includes(jobStatus)) {
        const rec = this.jobs.reconcileSuccessfulExtraction({ jobId, documentId, model, promptSha, actorId, correlationId, nowMs: input.nowMs });
        reconciled = rec.reconciled;
      }
      this.audit.record({ entityKind: 'raw_document', entityId: documentId, eventType: 'extraction_requested', actorId, details: { idempotent: true, model, promptSha, wasRetry: isRetry, reconciled }, correlationId, atIso: this.now(input.nowMs) });
      return { ok: true, status: 'already_extracted', documentId, jobId, model, promptSha, promptVersion, correlationId, counts: existing, message: 'نفس المستند والموديل والعقد استُخرجا سابقًا — النتيجة السابقة معتمدة للاستخدام في المراجعة (idempotent).' };
    }

    // ---- MKI-16B-R1: explicit failed-state retry gate (server-decided; never a renderer flag) ----
    // Attempt identity for ALL extraction events (integrity fix): documentId + model + promptSha + attemptKind.
    const attemptKind = isRetry ? 'retry' : 'initial';
    // R2: the schema identity travels with the attempt identity on every extraction event (id/version/sha only)
    const attemptIdentity = {
      documentId, model, promptSha, attemptKind,
      schemaId: EXTRACTION_SCHEMA_ID, schemaVersion: EXTRACTION_SCHEMA_VERSION, schemaSha: EXTRACTION_SCHEMA_SHA,
    };
    let runCorrelationId = correlationId;
    if (isRetry) {
      // eligibility is decided by the failure MATCHING this exact (document, model, promptSha) — a failure of
      // another document or another model never controls this retry. No matching failure => a fresh legitimate
      // attempt on a failed job (e.g., first try of model B after model A failed).
      const last = this.lastExtractionFailure(jobId, documentId, model, promptSha);
      const category = last?.errorCategory ?? null;
      if (last && !isRetryableCategory(category)) {
        const reasonAr = category && NON_RETRYABLE_AR[category] ? NON_RETRYABLE_AR[category] : 'سبب الفشل السابق غير قابل لإعادة المحاولة تلقائيًا — يحتاج معالجة السبب أولًا.';
        this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_retry_blocked', actorId, details: { ...attemptIdentity, lastErrorCategory: category }, correlationId, atIso: this.now(input.nowMs) });
        return { ok: true, status: 'blocked', documentId, jobId, model, promptSha, promptVersion, correlationId, counts: { total: 0, pending: 0, technicalRejected: 0, unmapped: 0 }, errorCategory: 'retry_not_allowed', message: `لا يمكن إعادة المحاولة: ${reasonAr}` };
      }
      // failed attempts must have written ZERO claims — any partial rows mean integrity trouble: block hard
      const partial = this.db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims WHERE raw_document_id = ? AND extractor_model = ? AND extractor_prompt_sha = ?').get(documentId, model, promptSha) as Row;
      if (Number(partial.n) > 0) {
        return blocked('توجد ادعاءات جزئية من محاولة سابقة — خلل تكامل يمنع إعادة المحاولة.', 'partial_claims_integrity');
      }
      // NEW unique correlation id; previousCorrelationId = the REAL correlation of the matching failed attempt
      // (jobId only ever appears here because the very first attempt ran under correlation=jobId).
      runCorrelationId = `${jobId}:retry:${crypto.randomUUID().slice(0, 8)}`;
      this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_retry_requested', actorId, details: { ...attemptIdentity, lastErrorCategory: category, previousCorrelationId: last?.correlationId ?? null }, correlationId: runCorrelationId, atIso: this.now(input.nowMs) });
    }

    // ---- run ----
    this.audit.record({ entityKind: 'raw_document', entityId: documentId, eventType: 'extraction_requested', actorId, details: { ...attemptIdentity, promptVersion }, correlationId: runCorrelationId, atIso: this.now(input.nowMs) });
    if (isRetry) this.jobs.retryExtractionTransition({ jobId, actorId, nowMs: input.nowMs });
    else this.jobs.beginExtraction({ jobId, actorId, nowMs: input.nowMs });
    this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_started', actorId, details: attemptIdentity, correlationId: runCorrelationId, atIso: this.now(input.nowMs) });

    const controller = new AbortController();
    this.activeRuns.set(documentId, controller);
    let result: StructuredGenerateResult<ExtractionResult>;
    try {
      result = await this.gateway.generateStructured<ExtractionResult>({
        purpose: 'mobile_knowledge_extraction', model, systemPrompt, userPrompt,
        schema: ExtractionResultZ, correlationId: runCorrelationId, signal: controller.signal,
        // R2: native structured mode — the fixed server-owned JSON Schema is Ollama's `format` (never from IPC)
        jsonSchema: EXTRACTION_JSON_SCHEMA as Record<string, unknown>,
        schemaId: EXTRACTION_SCHEMA_ID, schemaVersion: EXTRACTION_SCHEMA_VERSION, schemaSha: EXTRACTION_SCHEMA_SHA,
        userId: actorId, role: 'knowledge_curator', inputChars: contentText.length,
      });
    } finally {
      this.activeRuns.delete(documentId);
    }

    if (!result.ok) {
      const canonical = toCanonicalErrorCategory(result.errorCategory) ?? result.errorCategory;
      const cancelled = canonical === 'aborted';
      this.jobs.failAcquisitionJob({ jobId, error: `extraction:${canonical}`, actorId, nowMs: input.nowMs });
      this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_failed', actorId, details: { ...attemptIdentity, errorCategory: canonical, gatewayCategory: result.errorCategory, error: result.errorMessage.slice(0, 200), retried: result.retried }, correlationId: runCorrelationId, atIso: this.now(input.nowMs) });
      return {
        ok: true, status: cancelled ? 'cancelled' : 'failed', documentId, jobId, model, promptSha, promptVersion, correlationId: runCorrelationId,
        counts: { total: 0, pending: 0, technicalRejected: 0, unmapped: 0 }, errorCategory: result.errorCategory,
        message: cancelled ? 'أُلغي الاستخراج بطلبك — لم يُكتب أي ادعاء.' : `فشل الاستخراج (${result.errorCategory}) — لم يُكتب أي ادعاء، والمسار اليدوي متاح.`,
      };
    }

    // ---- verify + persist (ONE transaction; zero partial writes) ----
    const ts = this.now(input.nowMs);
    const rows = result.data.claims.map((c) => {
      const ev = matchEvidence(contentText, c.evidenceQuote);
      const decisive = ev.method === 'exact' || ev.method === 'normalized';
      const status = decisive ? 'pending' : 'technical_rejected';
      const technicalReason = decisive ? null
        : ev.method === 'not_found' ? 'evidence_not_found_in_document' : 'evidence_ambiguous_in_document';
      // registry classification: unmapped/registry keys reach pending (publishing eligibility is decided in 16C
      // by the registry — an unmapped claim can NEVER be published); the closed enum already blocked everything else
      const fieldKey = c.fieldKey;
      const note = fieldKey === UNMAPPED_CLAIM_KEY || isPublishableField(fieldKey) ? c.extractionNote ?? null : 'field_key_not_in_registry';
      return {
        id: crypto.randomUUID(),
        fingerprint: crypto.createHash('sha256').update(`${documentId}|${fieldKey}|${c.valueRaw}|${c.evidenceQuote}|${promptSha}`, 'utf8').digest('hex'),
        fieldKey, valueRaw: c.valueRaw, valueNorm: c.valueNormalizedSuggestion ?? null, unit: c.unit ?? null,
        quoteRaw: c.evidenceQuote, quoteNorm: ev.quoteNormalized,
        start: decisive ? ev.startOffset : null, end: decisive ? ev.endOffset : null,
        method: ev.method, confidence: c.confidence, status, technicalReason,
        brandHint: c.brandHint ?? null, modelHint: c.modelHint ?? null, regionHint: c.regionHint ?? null, note,
      };
    });

    this.db.exec('BEGIN');
    try {
      const insert = this.db.prepare(
        `INSERT OR IGNORE INTO mk_extracted_claims (
           id, raw_document_id, job_id, claim_fingerprint, device_brand_hint, device_model_hint, region_hint,
           field_key, field_value_raw, field_value_normalized, unit,
           evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset,
           evidence_match_method, extractor_kind, extractor_model, extractor_prompt_sha, extractor_confidence,
           status, technical_reject_reason, review_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ollama', ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of rows) {
        insert.run(r.id, documentId, jobId, r.fingerprint, r.brandHint, r.modelHint, r.regionHint,
          r.fieldKey, r.valueRaw, r.valueNorm, r.unit, r.quoteRaw, r.quoteNorm, r.start, r.end,
          r.method, model, promptSha, r.confidence, r.status, r.technicalReason, r.note, ts);
        if (r.status === 'technical_rejected') {
          this.audit.record({ entityKind: 'claim', entityId: r.id, eventType: 'claim_technically_rejected', actorId, details: { fieldKey: r.fieldKey, reason: r.technicalReason, method: r.method }, correlationId: runCorrelationId, atIso: ts });
        }
      }
      // status transition through the jobs-table owner, inside the same transaction
      this.jobs.completeExtraction({ jobId, actorId, nowMs: input.nowMs });
      this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_completed', actorId, details: { ...attemptIdentity, claims: rows.length, durationMs: result.durationMs, retried: result.retried }, correlationId: runCorrelationId, atIso: ts });
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      this.jobs.failAcquisitionJob({ jobId, error: `extraction_persist:${(e as Error).message.slice(0, 120)}`, actorId, nowMs: input.nowMs });
      this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_failed', actorId, details: { ...attemptIdentity, errorCategory: 'internal_integrity_error', error: (e as Error).message.slice(0, 200) }, correlationId: runCorrelationId, atIso: this.now(input.nowMs) });
      return { ok: true, status: 'failed', documentId, jobId, model, promptSha, promptVersion, correlationId: runCorrelationId, counts: { total: 0, pending: 0, technicalRejected: 0, unmapped: 0 }, errorCategory: 'persist_failed', message: 'فشل حفظ النتيجة — أُلغيت العملية كاملة بلا كتابات جزئية.' };
    }

    const counts = this.claimCounts(documentId, model, promptSha);
    return { ok: true, status: 'extracted', documentId, jobId, model, promptSha, promptVersion, correlationId: runCorrelationId, counts, message: `اكتمل الاستخراج: ${counts.pending} ادعاء للمراجعة و${counts.technicalRejected} مرفوض تقنيًا.` };
  }

  cancelExtraction(input: { documentId?: string; actorId?: string }): { ok: true; cancelled: boolean; message: string } {
    const documentId = str(input.documentId);
    const actorId = str(input.actorId);
    if (!documentId || !actorId) throw new Error('documentId and actorId are required');
    const controller = this.activeRuns.get(documentId);
    if (!controller) return { ok: true, cancelled: false, message: 'لا يوجد استخراج جارٍ لهذا المستند.' };
    controller.abort();
    this.audit.record({ entityKind: 'raw_document', entityId: documentId, eventType: 'extraction_cancel_requested', actorId });
    return { ok: true, cancelled: true, message: 'أُرسل طلب الإلغاء — ستنتهي العملية بلا أي كتابة.' };
  }

  // ---- read-only queries for the UI ----
  listDocumentClaims(input: { documentId?: string; status?: string; method?: string; limit?: number; model?: string }): {
    ok: true; documentId: string; claims: Row[];
    state: {
      lastModel: string | null; lastPromptSha: string | null; lastExtractedAt: string | null; running: boolean;
      jobStatus: string | null;
      lastFailure: { errorCategory: string | null; at: string | null; retryable: boolean; blockedReasonAr: string | null; model: string | null; promptSha: string | null } | null;
    };
    counts: { total: number; pending: number; technicalRejected: number; unmapped: number; exact: number; normalized: number };
  } {
    const documentId = str(input.documentId);
    if (!documentId) throw new Error('documentId is required');
    const limit = Math.max(1, Math.min(200, Number(input.limit ?? 200)));
    const clauses = ['raw_document_id = ?']; const params: unknown[] = [documentId];
    if (str(input.status)) { clauses.push('status = ?'); params.push(str(input.status)); }
    if (str(input.method)) { clauses.push('evidence_match_method = ?'); params.push(str(input.method)); }
    const claims = this.db.prepare(
      `SELECT id, field_key AS fieldKey, field_value_raw AS valueRaw, field_value_normalized AS valueNormalized, unit,
              evidence_quote_raw AS evidenceQuote, evidence_start_offset AS startOffset, evidence_end_offset AS endOffset,
              evidence_match_method AS matchMethod, extractor_model AS model, extractor_prompt_sha AS promptSha,
              extractor_confidence AS confidence, status, technical_reject_reason AS technicalReason,
              device_brand_hint AS brandHint, device_model_hint AS modelHint, region_hint AS regionHint,
              review_note AS note, created_at AS createdAt
       FROM mk_extracted_claims WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, field_key LIMIT ?`
    ).all(...params, limit) as Row[];
    const all = this.db.prepare(
      `SELECT status, evidence_match_method AS m, field_key AS f, extractor_model AS model, extractor_prompt_sha AS sha, MAX(created_at) AS at, COUNT(*) n
       FROM mk_extracted_claims WHERE raw_document_id = ? GROUP BY status, m, f, model, sha`
    ).all(documentId) as Array<Row>;
    const counts = { total: 0, pending: 0, technicalRejected: 0, unmapped: 0, exact: 0, normalized: 0 };
    let lastModel: string | null = null; let lastPromptSha: string | null = null; let lastExtractedAt: string | null = null;
    for (const r of all) {
      const n = Number(r.n); counts.total += n;
      if (r.status === 'pending') counts.pending += n;
      if (r.status === 'technical_rejected') counts.technicalRejected += n;
      if (r.f === UNMAPPED_CLAIM_KEY) counts.unmapped += n;
      if (r.m === 'exact') counts.exact += n;
      if (r.m === 'normalized') counts.normalized += n;
      const at = String(r.at ?? '');
      if (!lastExtractedAt || at > lastExtractedAt) { lastExtractedAt = at; lastModel = String(r.model ?? '') || null; lastPromptSha = String(r.sha ?? '') || null; }
    }
    // MKI-16B-R1 (integrity fix): surface the failure MATCHING this document — and, when the caller supplies the
    // current model, matching (document, model, current promptSha) exactly. Never the job's generic last failure.
    const jobRow = this.db.prepare('SELECT j.id AS jobId, j.status AS s FROM mk_raw_documents d JOIN mk_acquisition_jobs j ON j.id = d.job_id WHERE d.id = ? LIMIT 1').get(documentId) as Row | undefined;
    const jobStatus = jobRow ? String(jobRow.s) : null;
    let lastFailure: { errorCategory: string | null; at: string | null; retryable: boolean; blockedReasonAr: string | null; model: string | null; promptSha: string | null } | null = null;
    if (jobRow && jobStatus === 'failed') {
      const currentModel = str(input.model);
      let currentPromptSha: string | null = null;
      if (currentModel) {
        const docRow = this.db.prepare(
          `SELECT d.content_text AS c, d.source_title AS t, d.source_ref AS r, d.language AS l, d.region AS g,
                  d.published_at AS p, s.trust_tier AS tier, s.source_name AS sn
           FROM mk_raw_documents d JOIN mk_trusted_sources s ON s.id = d.source_id WHERE d.id = ? LIMIT 1`
        ).get(documentId) as Row;
        const sys = buildExtractionSystemPrompt();
        const usr = buildExtractionUserPrompt({ sourceTitle: str(docRow.t), sourceRef: str(docRow.r), language: str(docRow.l), region: str(docRow.g), publishedAt: str(docRow.p), trustTier: String(docRow.tier), sourceName: String(docRow.sn) }, String(docRow.c ?? ''));
        currentPromptSha = computeExtractionPromptSha(sys, usr);
      }
      const f = this.lastExtractionFailure(String(jobRow.jobId), documentId, currentModel, currentPromptSha);
      if (f) {
        const retryable = isRetryableCategory(f.errorCategory);
        lastFailure = {
          errorCategory: f.errorCategory, at: f.at, retryable, model: f.model, promptSha: f.promptSha,
          blockedReasonAr: retryable ? null : (f.errorCategory && NON_RETRYABLE_AR[f.errorCategory]) || 'سبب الفشل السابق غير قابل لإعادة المحاولة تلقائيًا — يحتاج معالجة السبب أولًا.',
        };
      }
    }
    return { ok: true, documentId, claims, counts, state: { lastModel, lastPromptSha, lastExtractedAt, running: this.activeRuns.has(documentId), jobStatus, lastFailure } };
  }

  getExtractionSummary(): { ok: true; totals: { claims: number; pending: number; technicalRejected: number; unmapped: number; documentsWithClaims: number; failedRuns: number; lastExtractionAt: string | null } } {
    const agg = this.db.prepare(
      `SELECT COUNT(*) total,
              SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) pending,
              SUM(CASE WHEN status='technical_rejected' THEN 1 ELSE 0 END) rejected,
              SUM(CASE WHEN field_key = ? THEN 1 ELSE 0 END) unmapped,
              COUNT(DISTINCT raw_document_id) docs,
              MAX(created_at) lastAt
       FROM mk_extracted_claims WHERE extractor_kind = 'ollama'`
    ).get(UNMAPPED_CLAIM_KEY) as Row;
    const failed = this.db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type = 'extraction_failed'`).get() as Row;
    return {
      ok: true,
      totals: {
        claims: Number(agg.total ?? 0), pending: Number(agg.pending ?? 0), technicalRejected: Number(agg.rejected ?? 0),
        unmapped: Number(agg.unmapped ?? 0), documentsWithClaims: Number(agg.docs ?? 0),
        failedRuns: Number(failed.n ?? 0), lastExtractionAt: str(agg.lastAt),
      },
    };
  }
}
