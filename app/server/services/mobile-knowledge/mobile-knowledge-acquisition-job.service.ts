// Mobile Knowledge — Acquisition Jobs & Immutable Raw Documents (MKI-16A). Backend service only.
//
// Owns ALL writes to mk_acquisition_jobs and mk_raw_documents. 16A capture modes are manual_paste / local_file
// ONLY — controlled_online is schema-ready but hard-rejected here until its own approved phase. Documents are
// EVIDENCE: content is immutable (migration-124 trigger aborts evidential updates); capture is idempotent by
// (source_id, content_sha256). Purge in 16A is evaluate + markPurgeable ONLY — no physical delete exists anywhere.
// Every lifecycle event lands in mk_knowledge_audit_events with correlation_id = job id and the session actor.
// No network, no scraping, no Ollama, no claims, no fact publishing in this service.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { CAPTURE_PARSER_VERSION, EVIDENCE_NORMALIZATION_VERSION } from './mobile-knowledge-evidence.js';

const TARGET_KINDS = new Set(['device_model', 'brand_family', 'topic']);
const MKI16A_MODES = new Set(['manual_paste', 'local_file']);   // controlled_online is NOT enabled in 16A
const MAX_DOCUMENT_CHARS = 2_000_000;                            // mirrors the section-wide text limit
export const DOCUMENT_RETENTION_DAYS = 30;
// target_ref is a short LABEL (device/topic name) — never document content. Single line, bounded.
export const MAX_TARGET_REF_CHARS = 160;
export function normalizeTargetRef(raw: unknown): string { return String(raw ?? '').replace(/\s+/g, ' ').trim(); }

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
function sha256(s: string): string { return crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex'); }

type Row = Record<string, unknown>;

const JOB_SELECT = `SELECT id, source_id AS sourceId, target_kind AS targetKind, target_ref AS targetRef, mode,
  status, error, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt FROM mk_acquisition_jobs`;
const DOC_SELECT = `SELECT id, job_id AS jobId, source_id AS sourceId, source_ref AS sourceRef, source_title AS sourceTitle,
  canonical_source_ref AS canonicalSourceRef, content_sha256 AS contentSha256, char_count AS charCount, language, region,
  mime_type AS mimeType, character_encoding AS characterEncoding, published_at AS publishedAt, retrieved_at AS retrievedAt,
  capture_mode AS captureMode, parser_version AS parserVersion, normalization_version AS normalizationVersion,
  license_note AS licenseNote, retention_state AS retentionState, created_at AS createdAt FROM mk_raw_documents`;

export interface CreateJobInput { sourceId?: string; targetKind?: string; targetRef?: string; mode?: string; actorId?: string; nowMs?: number }
export interface CaptureDocumentInput {
  jobId?: string; contentText?: string; sourceRef?: string; sourceTitle?: string; canonicalSourceRef?: string;
  language?: string; region?: string; mimeType?: string; characterEncoding?: string; publishedAt?: string;
  licenseNote?: string; actorId?: string; nowMs?: number;
}

export class MobileKnowledgeAcquisitionJobService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;

  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }
  private clock(nowMs?: number): number { return typeof nowMs === 'number' ? nowMs : Date.now(); }

  // ---- jobs ----
  createAcquisitionJob(input: CreateJobInput): { ok: true; id: string } {
    const sourceId = str(input.sourceId);
    if (!sourceId) throw new Error('sourceId is required');
    const targetKind = String(input.targetKind ?? '');
    if (!TARGET_KINDS.has(targetKind)) throw new Error(`invalid targetKind: ${targetKind}`);
    // single-line bounded label: newlines/whitespace runs collapse, and pasted document bodies are rejected.
    const targetRef = normalizeTargetRef(input.targetRef);
    if (!targetRef) throw new Error('targetRef is required');
    if (targetRef.length > MAX_TARGET_REF_CHARS) throw new Error(`targetRef exceeds ${MAX_TARGET_REF_CHARS} characters — write the device/topic NAME, not the document text`);
    const mode = String(input.mode ?? '');
    if (!MKI16A_MODES.has(mode)) throw new Error(`mode not enabled in MKI-16A: ${mode || '(empty)'} (allowed: manual_paste, local_file)`);
    const actorId = str(input.actorId);
    if (!actorId) throw new Error('actorId is required');
    const src = this.db.prepare('SELECT id, is_active AS isActive FROM mk_trusted_sources WHERE id = ? LIMIT 1').get(sourceId) as Row | undefined;
    if (!src) throw new Error('unknown sourceId');
    if (Number(src.isActive) !== 1) throw new Error('source is deactivated — activate it before creating jobs');
    const ts = this.now(input.nowMs);
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO mk_acquisition_jobs (id, source_id, target_kind, target_ref, mode, status, created_by, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?)`)
      .run(id, sourceId, targetKind, targetRef, mode, actorId, ts, ts);
    this.audit.record({ entityKind: 'acquisition_job', entityId: id, eventType: 'job_created', actorId, details: { sourceId, targetKind, targetRef, mode }, correlationId: id, atIso: ts });
    return { ok: true, id };
  }

  private getJobRow(jobId: string): Row {
    const row = this.db.prepare(`${JOB_SELECT} WHERE id = ? LIMIT 1`).get(jobId) as Row | undefined;
    if (!row) throw new Error('unknown jobId');
    return row;
  }
  private setJobStatus(jobId: string, from: string[], to: string, actorId: string, ts: string, error?: string | null): void {
    const row = this.getJobRow(jobId);
    if (!from.includes(String(row.status))) throw new Error(`illegal job transition from '${row.status}' to '${to}'`);
    this.db.prepare('UPDATE mk_acquisition_jobs SET status = ?, error = ?, updated_at = ? WHERE id = ?').run(to, error ?? null, ts, jobId);
    this.audit.record({ entityKind: 'acquisition_job', entityId: jobId, eventType: `job_${to}`, actorId, details: error ? { error } : undefined, correlationId: jobId, atIso: ts });
  }

  // MKI-16B: extraction lifecycle transitions — kept HERE because this service is the sole owner of
  // mk_acquisition_jobs writes. Legal: captured|extracted -> extracting -> extracted (re-extraction with another
  // model/prompt is allowed from 'extracted'); failures go through failAcquisitionJob (extracting -> failed).
  beginExtraction(input: { jobId?: string; actorId?: string; nowMs?: number }): { ok: true } {
    const jobId = str(input.jobId); const actorId = str(input.actorId);
    if (!jobId || !actorId) throw new Error('jobId and actorId are required');
    this.setJobStatus(jobId, ['captured', 'extracted'], 'extracting', actorId, this.now(input.nowMs));
    return { ok: true };
  }
  completeExtraction(input: { jobId?: string; actorId?: string; nowMs?: number }): { ok: true } {
    const jobId = str(input.jobId); const actorId = str(input.actorId);
    if (!jobId || !actorId) throw new Error('jobId and actorId are required');
    this.setJobStatus(jobId, ['extracting'], 'extracted', actorId, this.now(input.nowMs));
    return { ok: true };
  }
  // MKI-16B-R1: the ONLY path out of 'failed' — an explicit extraction retry (never a general status update).
  // Eligibility (retryable error category, no partial claims, no matching successful result) is decided by the
  // extraction service BEFORE calling this; this owner only enforces the legal transition itself.
  retryExtractionTransition(input: { jobId?: string; actorId?: string; nowMs?: number }): { ok: true } {
    const jobId = str(input.jobId); const actorId = str(input.actorId);
    if (!jobId || !actorId) throw new Error('jobId and actorId are required');
    this.setJobStatus(jobId, ['failed'], 'extracting', actorId, this.now(input.nowMs));
    return { ok: true };
  }

  // MKI-16B-R3: state reconciliation. A job can be knocked back to 'failed' (or sit at 'captured') by a LATER
  // unrelated attempt while a matching SUCCESSFUL extraction already exists for (document, model, promptSha) —
  // e.g. a stale app instance retried with an old prompt version after a new-version success. This is the ONLY
  // path that heals such a job to 'extracted', and it is evidence-driven: it requires the matching claims AND the
  // extraction_completed audit proof of that exact attempt identity. It never calls Ollama, never touches claims,
  // and never reconciles from draft/extracting/closed/extracted. Naturally idempotent: once healed, the status
  // leaves the reconcilable set, so repeated idempotent calls can never duplicate the reconciliation event.
  reconcileSuccessfulExtraction(input: {
    jobId?: string; documentId?: string; model?: string; promptSha?: string; actorId?: string;
    correlationId?: string | null; nowMs?: number;
  }): { ok: true; reconciled: boolean; previousStatus: string | null; reason: string; reconciliationCorrelationId: string | null } {
    const jobId = str(input.jobId); const documentId = str(input.documentId);
    const model = str(input.model); const promptSha = str(input.promptSha); const actorId = str(input.actorId);
    if (!jobId || !documentId || !model || !promptSha || !actorId) {
      throw new Error('jobId, documentId, model, promptSha and actorId are required');
    }
    const job = this.getJobRow(jobId);
    const previousStatus = String(job.status);
    // hard transition wall: ONLY failed|captured may heal to extracted
    if (!['failed', 'captured'].includes(previousStatus)) {
      return { ok: true, reconciled: false, previousStatus, reason: `status_not_reconcilable:${previousStatus}`, reconciliationCorrelationId: null };
    }
    // the document must belong to THIS job
    const doc = this.db.prepare('SELECT id FROM mk_raw_documents WHERE id = ? AND job_id = ? LIMIT 1').get(documentId, jobId) as Row | undefined;
    if (!doc) return { ok: true, reconciled: false, previousStatus, reason: 'document_not_in_job', reconciliationCorrelationId: null };
    // matching successful claims for the EXACT attempt identity (a success of another model/prompt never counts)
    const claims = this.db.prepare(
      'SELECT COUNT(*) n FROM mk_extracted_claims WHERE raw_document_id = ? AND extractor_model = ? AND extractor_prompt_sha = ?'
    ).get(documentId, model, promptSha) as Row;
    const matchingClaimsCount = Number(claims.n ?? 0);
    if (matchingClaimsCount === 0) return { ok: true, reconciled: false, previousStatus, reason: 'no_matching_claims', reconciliationCorrelationId: null };
    // completed-extraction PROOF for the same identity — claims without their completion event are integrity
    // doubt (partial writes are impossible by design, so absence of the proof blocks reconciliation)
    const proofRows = this.db.prepare(
      `SELECT details_json AS d, correlation_id AS c FROM mk_knowledge_audit_events
       WHERE entity_kind = 'acquisition_job' AND entity_id = ? AND event_type = 'extraction_completed'
       ORDER BY created_at DESC LIMIT 50`
    ).all(jobId) as Row[];
    let sourceCorrelationId: string | null = null;
    for (const row of proofRows) {
      try {
        const d = JSON.parse(String(row.d ?? '{}')) as Row;
        if (String(d.documentId ?? '') === documentId && str(d.model) === model && str(d.promptSha) === promptSha) {
          sourceCorrelationId = str(row.c); break;
        }
      } catch { /* skip malformed rows */ }
    }
    if (!sourceCorrelationId) return { ok: true, reconciled: false, previousStatus, reason: 'no_completed_extraction_proof', reconciliationCorrelationId: null };

    const ts = this.now(input.nowMs);
    // guarded write: the status must STILL be in the reconcilable set at write time
    const res = this.db.prepare(
      `UPDATE mk_acquisition_jobs SET status = 'extracted', error = NULL, updated_at = ? WHERE id = ? AND status IN ('failed', 'captured')`
    ).run(ts, jobId) as { changes?: number };
    if (Number(res?.changes ?? 0) === 0) {
      return { ok: true, reconciled: false, previousStatus, reason: 'status_changed_concurrently', reconciliationCorrelationId: null };
    }
    const reconciliationCorrelationId = `${jobId}:reconcile:${crypto.randomUUID().slice(0, 8)}`;
    this.audit.record({
      entityKind: 'acquisition_job', entityId: jobId, eventType: 'extraction_state_reconciled', actorId,
      details: {
        documentId, model, promptSha, previousStatus, newStatus: 'extracted',
        reason: 'matching_successful_extraction_exists', matchingClaimsCount,
        sourceCorrelationId, reconciliationCorrelationId, requestCorrelationId: str(input.correlationId),
      },
      correlationId: reconciliationCorrelationId, atIso: ts,
    });
    return { ok: true, reconciled: true, previousStatus, reason: 'matching_successful_extraction_exists', reconciliationCorrelationId };
  }

  closeAcquisitionJob(input: { jobId?: string; actorId?: string; nowMs?: number }): { ok: true } {
    const jobId = str(input.jobId); const actorId = str(input.actorId);
    if (!jobId || !actorId) throw new Error('jobId and actorId are required');
    this.setJobStatus(jobId, ['draft', 'captured'], 'closed', actorId, this.now(input.nowMs));
    return { ok: true };
  }
  failAcquisitionJob(input: { jobId?: string; error?: string; actorId?: string; nowMs?: number }): { ok: true } {
    const jobId = str(input.jobId); const actorId = str(input.actorId);
    if (!jobId || !actorId) throw new Error('jobId and actorId are required');
    this.setJobStatus(jobId, ['draft', 'captured', 'extracting'], 'failed', actorId, this.now(input.nowMs), str(input.error) ?? 'unspecified');
    return { ok: true };
  }

  listAcquisitionJobs(input?: { status?: string; sourceId?: string; limit?: number }): { ok: true; jobs: Row[] } {
    const limit = Math.max(1, Math.min(200, Number(input?.limit ?? 50)));
    const clauses: string[] = []; const params: unknown[] = [];
    if (str(input?.status)) { clauses.push('status = ?'); params.push(str(input?.status)); }
    if (str(input?.sourceId)) { clauses.push('source_id = ?'); params.push(str(input?.sourceId)); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return { ok: true, jobs: this.db.prepare(`${JOB_SELECT} ${where} ORDER BY updated_at DESC LIMIT ?`).all(...params, limit) as Row[] };
  }
  getAcquisitionJob(id: string): { ok: true; job: Row | null; documents: Row[] } {
    const job = this.db.prepare(`${JOB_SELECT} WHERE id = ? LIMIT 1`).get(String(id ?? '')) as Row | undefined;
    if (!job) return { ok: true, job: null, documents: [] };
    const documents = this.db.prepare(`${DOC_SELECT} WHERE job_id = ? ORDER BY created_at DESC`).all(String(id)) as Row[];
    return { ok: true, job, documents };
  }

  // ---- immutable raw documents ----
  captureDocument(input: CaptureDocumentInput): { ok: true; documentId: string; duplicate: boolean; contentSha256: string } {
    const jobId = str(input.jobId);
    if (!jobId) throw new Error('jobId is required');
    const actorId = str(input.actorId);
    if (!actorId) throw new Error('actorId is required');
    const content = String(input.contentText ?? '');
    if (!content.trim()) throw new Error('contentText is required');
    if (content.length > MAX_DOCUMENT_CHARS) throw new Error('document exceeds max text size');
    const job = this.getJobRow(jobId);
    if (!['draft', 'captured'].includes(String(job.status))) throw new Error(`cannot capture into a job in status '${job.status}'`);
    const sourceId = String(job.sourceId);
    const sha = sha256(content);
    const ts = this.now(input.nowMs);

    // idempotency: same source + same content = the SAME evidence document (never duplicated)
    const existing = this.db.prepare('SELECT id FROM mk_raw_documents WHERE source_id = ? AND content_sha256 = ? LIMIT 1').get(sourceId, sha) as Row | undefined;
    if (existing) {
      this.audit.record({ entityKind: 'raw_document', entityId: String(existing.id), eventType: 'document_capture_duplicate', actorId, details: { jobId, contentSha256: sha }, correlationId: jobId, atIso: ts });
      return { ok: true, documentId: String(existing.id), duplicate: true, contentSha256: sha };
    }

    const id = crypto.randomUUID();
    this.db.prepare(
      `INSERT INTO mk_raw_documents (id, job_id, source_id, source_ref, source_title, canonical_source_ref,
         content_text, content_sha256, char_count, language, region, mime_type, character_encoding, published_at,
         retrieved_at, capture_mode, parser_version, normalization_version, license_note, retention_state, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(
      id, jobId, sourceId, str(input.sourceRef), str(input.sourceTitle), str(input.canonicalSourceRef),
      content, sha, content.length, str(input.language), str(input.region), str(input.mimeType),
      str(input.characterEncoding), str(input.publishedAt), ts, String(job.mode),
      CAPTURE_PARSER_VERSION, EVIDENCE_NORMALIZATION_VERSION, str(input.licenseNote), ts,
    );
    if (String(job.status) === 'draft') this.setJobStatus(jobId, ['draft'], 'captured', actorId, ts);
    this.audit.record({ entityKind: 'raw_document', entityId: id, eventType: 'document_captured', actorId, details: { jobId, sourceId, contentSha256: sha, charCount: content.length, region: str(input.region), language: str(input.language) }, correlationId: jobId, atIso: ts });
    return { ok: true, documentId: id, duplicate: false, contentSha256: sha };
  }

  getRawDocument(id: string, opts?: { includeContent?: boolean }): { ok: true; document: Row | null; contentText?: string } {
    const row = this.db.prepare(`${DOC_SELECT} WHERE id = ? LIMIT 1`).get(String(id ?? '')) as Row | undefined;
    if (!row) return { ok: true, document: null };
    if (opts?.includeContent) {
      const c = this.db.prepare('SELECT content_text AS c FROM mk_raw_documents WHERE id = ?').get(String(id)) as Row;
      return { ok: true, document: row, contentText: String(c.c ?? '') };
    }
    return { ok: true, document: row };
  }

  // curation-only metadata update (evidential fields are trigger-protected anyway)
  updateDocumentCuration(input: { documentId?: string; sourceTitle?: string; canonicalSourceRef?: string; language?: string; region?: string; mimeType?: string; characterEncoding?: string; licenseNote?: string; actorId?: string; nowMs?: number }): { ok: true; updated: boolean } {
    const id = str(input.documentId); const actorId = str(input.actorId);
    if (!id || !actorId) throw new Error('documentId and actorId are required');
    const res = this.db.prepare(
      `UPDATE mk_raw_documents SET
         source_title = COALESCE(?, source_title), canonical_source_ref = COALESCE(?, canonical_source_ref),
         language = COALESCE(?, language), region = COALESCE(?, region), mime_type = COALESCE(?, mime_type),
         character_encoding = COALESCE(?, character_encoding), license_note = COALESCE(?, license_note)
       WHERE id = ?`
    ).run(str(input.sourceTitle), str(input.canonicalSourceRef), str(input.language), str(input.region), str(input.mimeType), str(input.characterEncoding), str(input.licenseNote), id) as { changes?: number };
    const updated = Number(res?.changes ?? 0) > 0;
    if (updated) this.audit.record({ entityKind: 'raw_document', entityId: id, eventType: 'document_curation_updated', actorId, atIso: this.now(input.nowMs) });
    return { ok: true, updated };
  }

  // ---- purge (16A: evaluate + mark ONLY — physical delete does not exist in this phase) ----
  evaluatePurgeEligibility(input: { documentId?: string; nowMs?: number }): {
    ok: true; eligible: boolean; reasons: string[]; retentionDays: number;
  } {
    const id = str(input.documentId);
    if (!id) throw new Error('documentId is required');
    const doc = this.db.prepare(`${DOC_SELECT} WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
    if (!doc) throw new Error('unknown documentId');
    const reasons: string[] = [];
    const job = this.db.prepare('SELECT status FROM mk_acquisition_jobs WHERE id = ? LIMIT 1').get(String(doc.jobId)) as Row | undefined;
    if (!job || !['draft', 'captured', 'closed', 'failed'].includes(String(job.status))) reasons.push('job_in_active_pipeline');
    const claims = this.db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims WHERE raw_document_id = ?').get(id) as Row;
    if (Number(claims.n) > 0) reasons.push('has_claims');
    // decision-type audit references block purge; self capture events do not
    const decisionEvents = this.db.prepare(
      `SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE entity_kind = 'raw_document' AND entity_id = ?
         AND event_type NOT IN ('document_captured','document_capture_duplicate','document_curation_updated','document_purge_evaluated','document_marked_purgeable')`
    ).get(id) as Row;
    if (Number(decisionEvents.n) > 0) reasons.push('referenced_by_decision_audit');
    const ageMs = this.clock(input.nowMs) - Date.parse(String(doc.retrievedAt));
    if (!(ageMs >= DOCUMENT_RETENTION_DAYS * 24 * 60 * 60 * 1000)) reasons.push('retention_period_not_elapsed');
    return { ok: true, eligible: reasons.length === 0, reasons, retentionDays: DOCUMENT_RETENTION_DAYS };
  }

  markPurgeable(input: { documentId?: string; actorId?: string; approve?: boolean; nowMs?: number }): { ok: true; marked: boolean; reasons: string[] } {
    const id = str(input.documentId); const actorId = str(input.actorId);
    if (!id || !actorId) throw new Error('documentId and actorId are required');
    if (input.approve !== true) throw new Error('markPurgeable requires approve===true');
    const ev = this.evaluatePurgeEligibility({ documentId: id, nowMs: input.nowMs });
    if (!ev.eligible) return { ok: true, marked: false, reasons: ev.reasons };
    const ts = this.now(input.nowMs);
    this.db.prepare(`UPDATE mk_raw_documents SET retention_state = 'purgeable' WHERE id = ?`).run(id);
    this.audit.record({ entityKind: 'raw_document', entityId: id, eventType: 'document_marked_purgeable', actorId, atIso: ts });
    return { ok: true, marked: true, reasons: [] };
  }

  // read-only audit listing for the platform history UI
  listKnowledgeAuditEvents(input?: { entityKind?: string; entityId?: string; eventType?: string; correlationId?: string; limit?: number }) {
    return this.audit.list(input);
  }
}
