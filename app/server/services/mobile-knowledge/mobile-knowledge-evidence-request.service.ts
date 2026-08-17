// Mobile Knowledge — Governed Evidence Request Workflow (MKI-16F-R3).
//
// A governed workflow for REQUESTING a trusted source + document to resolve conflicting/unproven legacy facts
// (first use: min_wattage semantic groups). It NEVER creates a fact / provenance, NEVER approves/publishes a claim,
// NEVER changes an accessory-row lifecycle, NEVER reaches the network or scrapes. It only tracks the request
// lifecycle (mk_evidence_requests, migration 126) and LINKS an existing trusted source / immutable raw document /
// claim as the request progresses. Every write is one transaction with optimistic concurrency (status_version), a
// closed legal-transition contract (mirrored by DB triggers), a deterministic idempotency fingerprint, and an
// append-only audit trail; the actor is stamped from the session. Preview is READ-ONLY and writes nothing (no audit).

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { MobileKnowledgeNumericSemanticClassificationService } from './mobile-knowledge-numeric-semantic-classification.service.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

export const EVIDENCE_STATUSES = Object.freeze([
  'draft', 'requested', 'source_attached', 'document_ingested', 'extraction_ready', 'claim_created', 'under_review', 'resolved', 'deferred', 'cancelled',
] as const);
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];
export const OPEN_STATUSES: ReadonlySet<string> = new Set(['draft', 'requested', 'source_attached', 'document_ingested', 'extraction_ready', 'claim_created', 'under_review', 'deferred']);
// closed legal-transition graph (mirrors migration-126 trg_mk_evreq_transition)
export const LEGAL_TRANSITIONS: Readonly<Record<EvidenceStatus, readonly EvidenceStatus[]>> = Object.freeze({
  draft: ['requested', 'deferred', 'cancelled'], requested: ['source_attached', 'deferred', 'cancelled'],
  source_attached: ['document_ingested', 'deferred'], document_ingested: ['extraction_ready', 'deferred'],
  extraction_ready: ['claim_created', 'deferred'], claim_created: ['under_review', 'deferred'],
  under_review: ['resolved', 'deferred'], deferred: ['requested', 'cancelled'], resolved: [], cancelled: [],
});
export const EVIDENCE_REASON_CODES = Object.freeze(['legacy_value_unproven', 'semantic_ambiguity', 'conflicting_values'] as const);
export type EvidenceReasonCode = (typeof EVIDENCE_REASON_CODES)[number];
const SOURCE_TIERS = new Set(['T0', 'T1', 'T2', 'T3']);
const MAX_NOTE = 400;
const LIST_LIMIT = 100;

export interface EvidenceRequestProposal {
  proposedRequestFingerprint: string; semanticGroup: string; legacyRowIds: string[]; rawValues: string[];
  requestedSourceTier: string; reasonCode: EvidenceReasonCode; currentEvidenceCoverage: number;
  sourceAttachmentState: 'none'; duplicateOpenRequest: boolean; duplicateOpenRequestId: string | null;
  semanticallyAmbiguous: boolean; expectedDbEffect: { evidenceRequestsInserted: 1; factsCreated: 0; provenanceCreated: 0; lifecycleChanges: 0; claimsCreated: 0 };
}

export class MobileKnowledgeEvidenceRequestService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly classifier: MobileKnowledgeNumericSemanticClassificationService;

  constructor(deps?: { db?: SqliteHandle; classifier?: MobileKnowledgeNumericSemanticClassificationService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.classifier = deps?.classifier ?? new MobileKnowledgeNumericSemanticClassificationService({ db: this.db });
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }

  // deterministic idempotency fingerprint — excludes note / requestedBy / createdAt on purpose
  fingerprint(input: { profileId: string; fieldKey: string; semanticGroup: string; legacyRowIds: string[]; requestedSourceTier: string; reasonCode: string }): string {
    const sortedIds = [...new Set(input.legacyRowIds)].sort();
    return crypto.createHash('sha256')
      .update([input.profileId, input.fieldKey, input.semanticGroup, sortedIds.join(','), input.requestedSourceTier, input.reasonCode].join('|'), 'utf8')
      .digest('hex').slice(0, 40);
  }

  private openRequestByFingerprint(fp: string): Row | undefined {
    return this.db.prepare(`SELECT id, status FROM mk_evidence_requests WHERE request_fingerprint = ? AND status IN ('draft','requested','source_attached','document_ingested','extraction_ready','claim_created','under_review','deferred') LIMIT 1`).get(fp) as Row | undefined;
  }

  // validate a legacy row-id set against the closed rules (array, non-empty, unique, same profile+field, active only, exists)
  private validateLegacyRows(profileId: string, fieldKey: string, legacyRowIds: unknown): { ok: true; ids: string[] } | { ok: false; reason: string } {
    if (!Array.isArray(legacyRowIds) || legacyRowIds.length === 0) return { ok: false, reason: 'legacy_rows_required' };
    const ids = legacyRowIds.map((x) => String(x));
    if (ids.some((x) => !x.trim())) return { ok: false, reason: 'legacy_row_id_empty' };
    if (new Set(ids).size !== ids.length) return { ok: false, reason: 'legacy_rows_not_unique' };
    for (const id of ids) {
      const r = this.db.prepare(`SELECT mobile_device_profile_id AS p, requirement_key AS f, lifecycle_status AS ls FROM mobile_device_accessory_requirements WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
      if (!r) return { ok: false, reason: 'legacy_row_not_found' };
      if (String(r.p) !== profileId) return { ok: false, reason: 'legacy_row_wrong_profile' };
      if (String(r.f) !== fieldKey) return { ok: false, reason: 'legacy_row_wrong_field' };
      if (String(r.ls) !== 'active') return { ok: false, reason: 'legacy_row_not_active' };
    }
    return { ok: true, ids };
  }

  // ============================================================ READ-ONLY PREVIEW (writes nothing, no audit)
  createEvidenceRequestPreview(input: { profileId?: string; fieldKey?: string }): {
    ok: true; resolved: boolean; reason?: string; profileId: string; fieldKey: string; proposals: EvidenceRequestProposal[]; previewOnly: true;
  } {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey) ?? 'min_wattage';
    if (!profileId) throw new Error('profileId is required');
    const classification = this.classifier.getNumericSemanticClassification({ profileId, fieldKey });
    if (!classification.resolved) return { ok: true, resolved: false, reason: classification.reason, profileId, fieldKey, proposals: [], previewOnly: true };

    const proposals: EvidenceRequestProposal[] = [];
    const tier = 'T1';   // request an industry-DB / official tier source by default; the operator may raise it
    // clear groups (charger/power_bank/cable/…): ONE proposal per group. ambiguous 'other' rows: a SEPARATE proposal
    // per row (they are NOT one fact — never bundled into a single winner request).
    const byGroup = new Map<string, typeof classification.activeRows>();
    for (const c of classification.activeRows) { const g = byGroup.get(c.semanticGroup) ?? []; g.push(c); byGroup.set(c.semanticGroup, g); }
    for (const [group, rows] of byGroup) {
      const ambiguous = group === 'unknown_numeric_requirement';
      const buckets = ambiguous ? rows.map((r) => [r]) : [rows];   // per-row when ambiguous, per-group otherwise
      for (const bucket of buckets) {
        const legacyRowIds = bucket.map((r) => r.rowId);
        const reasonCode: EvidenceReasonCode = ambiguous ? 'semantic_ambiguity' : 'legacy_value_unproven';
        const fp = this.fingerprint({ profileId, fieldKey, semanticGroup: group, legacyRowIds, requestedSourceTier: tier, reasonCode });
        const dup = this.openRequestByFingerprint(fp);
        proposals.push({
          proposedRequestFingerprint: fp, semanticGroup: group, legacyRowIds, rawValues: bucket.map((r) => r.rawValue),
          requestedSourceTier: tier, reasonCode, currentEvidenceCoverage: 0, sourceAttachmentState: 'none',
          duplicateOpenRequest: !!dup, duplicateOpenRequestId: dup ? String(dup.id) : null, semanticallyAmbiguous: ambiguous,
          expectedDbEffect: { evidenceRequestsInserted: 1, factsCreated: 0, provenanceCreated: 0, lifecycleChanges: 0, claimsCreated: 0 },
        });
      }
    }
    return { ok: true, resolved: true, profileId, fieldKey, proposals, previewOnly: true };
  }

  // ============================================================ READ: get / list
  getEvidenceRequest(input: { id?: string }): { ok: true; found: boolean; request: Row | null } {
    const id = str(input.id);
    if (!id) throw new Error('id is required');
    const r = this.db.prepare(`SELECT * FROM mk_evidence_requests WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
    if (!r) return { ok: true, found: false, request: null };
    return { ok: true, found: true, request: { ...r, legacyRowIds: JSON.parse(String(r.legacy_row_ids_json)) } };
  }
  listEvidenceRequests(input?: { profileId?: string; fieldKey?: string; status?: string; limit?: number }): { ok: true; requests: Row[] } {
    const clauses: string[] = []; const params: unknown[] = [];
    if (str(input?.profileId)) { clauses.push('profile_id = ?'); params.push(str(input!.profileId)); }
    if (str(input?.fieldKey)) { clauses.push('field_key = ?'); params.push(str(input!.fieldKey)); }
    if (str(input?.status)) { clauses.push('status = ?'); params.push(str(input!.status)); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(LIST_LIMIT, Number(input?.limit ?? 50)));
    const rows = this.db.prepare(`SELECT id, profile_id AS profileId, field_key AS fieldKey, semantic_group AS semanticGroup, status, status_version AS statusVersion, requested_source_tier AS requestedSourceTier, reason, source_id AS sourceId, raw_document_id AS rawDocumentId, claim_id AS claimId, requested_by AS requestedBy, created_at AS createdAt, updated_at AS updatedAt FROM mk_evidence_requests ${where} ORDER BY created_at DESC LIMIT ?`).all(...params, limit) as Row[];
    return { ok: true, requests: rows };
  }

  // ============================================================ READ-ONLY: circular-evidence detection (MKI-16F-R3A)
  // A candidate source/document is CIRCULAR when it is the very import origin that produced the legacy value the
  // request is trying to prove — i.e. it adds no evidence independent of the row itself. This is READ-ONLY: it
  // proposes NO attachment and blocks attach/claim/publish eligibility whenever circularity is detected.
  private originFileOf(sourceRef: string | null): string | null {
    if (!sourceRef) return null;
    const m = sourceRef.match(/file:\s*([^|]+)/i);
    return m ? m[1].trim().toLowerCase() : null;
  }
  detectCircularEvidence(input: { requestId?: string; candidateSourceRef?: string; candidateContentSha?: string }): {
    ok: true; found: boolean; requestId: string; circular: boolean; blocker: 'circular_evidence' | null;
    attachmentEligible: boolean; claimCreationEligible: boolean; publishingEligible: boolean;
    matchedLegacyRowIds: string[]; legacyOriginFiles: string[]; candidateOriginFile: string | null; reason: string;
  } {
    const requestId = str(input.requestId);
    if (!requestId) throw new Error('requestId is required');
    const req = this.db.prepare(`SELECT legacy_row_ids_json AS ids FROM mk_evidence_requests WHERE id = ? LIMIT 1`).get(requestId) as Row | undefined;
    const notFound = { ok: true as const, found: false, requestId, circular: false, blocker: null, attachmentEligible: false, claimCreationEligible: false, publishingEligible: false, matchedLegacyRowIds: [], legacyOriginFiles: [], candidateOriginFile: null, reason: 'request_not_found' };
    if (!req) return notFound;
    const legacyRowIds: string[] = JSON.parse(String(req.ids));
    // each legacy row's import origin file
    const originByRow = new Map<string, string | null>();
    for (const id of legacyRowIds) {
      const r = this.db.prepare(`SELECT source_ref AS sr FROM mobile_device_accessory_requirements WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
      originByRow.set(id, this.originFileOf(str(r?.sr)));
    }
    const legacyOriginFiles = [...new Set([...originByRow.values()].filter((f): f is string => !!f))];
    const candidateOriginFile = this.originFileOf(str(input.candidateSourceRef));
    // circular if the candidate names the SAME import file as any legacy row origin, or a candidate SHA equals a raw
    // document that is itself only derived from that origin (approximated by file-origin identity here).
    const matchedLegacyRowIds = candidateOriginFile ? legacyRowIds.filter((id) => originByRow.get(id) === candidateOriginFile) : [];
    const circular = matchedLegacyRowIds.length > 0;
    return {
      ok: true, found: true, requestId, circular, blocker: circular ? 'circular_evidence' : null,
      attachmentEligible: !circular, claimCreationEligible: !circular, publishingEligible: false,
      matchedLegacyRowIds, legacyOriginFiles, candidateOriginFile,
      reason: circular ? 'circular_legacy_evidence_source' : (candidateOriginFile ? 'independent_candidate_origin' : 'no_candidate_provided'),
    };
  }

  // ============================================================ WRITE: create (draft or requested)
  createEvidenceRequest(input: {
    profileId?: string; fieldKey?: string; semanticGroup?: string; legacyRowIds?: unknown; requestedSourceTier?: string;
    reasonCode?: string; note?: string; status?: string; confirm?: boolean; actorId?: string; nowMs?: number;
  }): { ok: true; created: boolean; reason?: string; id?: string; requestFingerprint?: string; status?: string } {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey) ?? 'min_wattage';
    const actorId = str(input.actorId); const semanticGroup = str(input.semanticGroup);
    const tier = str(input.requestedSourceTier) ?? 'T1'; const reasonCode = str(input.reasonCode);
    const status = str(input.status) ?? 'requested';
    const block = (reason: string) => ({ ok: true as const, created: false, reason });
    if (!actorId) throw new Error('actorId is required');
    if (!profileId || !semanticGroup) return block('profile_and_group_required');
    if (input.confirm !== true) return block('confirm_required');
    if (!SOURCE_TIERS.has(tier)) return block('invalid_source_tier');
    if (!reasonCode || !(EVIDENCE_REASON_CODES as readonly string[]).includes(reasonCode)) return block('invalid_reason_code');
    if (status !== 'draft' && status !== 'requested') return block('initial_status_must_be_draft_or_requested');
    const v = this.validateLegacyRows(profileId, fieldKey, input.legacyRowIds);
    if (!v.ok) return block(v.reason);
    const fp = this.fingerprint({ profileId, fieldKey, semanticGroup, legacyRowIds: v.ids, requestedSourceTier: tier, reasonCode });
    if (this.openRequestByFingerprint(fp)) return block('duplicate_open_request');

    const id = crypto.randomUUID(); const ts = this.now(input.nowMs);
    const note = str(input.note)?.slice(0, MAX_NOTE) ?? null;
    const correlationId = `evreq:${id}`;
    this.db.exec('BEGIN');
    try {
      this.db.prepare(
        `INSERT INTO mk_evidence_requests (id, profile_id, field_key, semantic_group, legacy_row_ids_json, requested_source_tier, reason, note, status, status_version, request_fingerprint, requested_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      ).run(id, profileId, fieldKey, semanticGroup, JSON.stringify(v.ids), tier, reasonCode, note, status, fp, actorId, ts, ts);
      this.audit.record({ entityKind: 'platform', entityId: id, eventType: 'evidence_request_created', actorId, details: { profileId, fieldKey, semanticGroup, legacyRowIds: v.ids, requestedSourceTier: tier, reasonCode, status, requestFingerprint: fp }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
      return { ok: true, created: true, id, requestFingerprint: fp, status };
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      return block(`create_failed:${(e as Error).message.slice(0, 120)}`);
    }
  }

  // ============================================================ WRITE: governed transition (optimistic concurrency)
  transitionEvidenceRequest(input: {
    id?: string; toStatus?: string; expectedStatusVersion?: number; sourceId?: string; rawDocumentId?: string; claimId?: string;
    resolvedBy?: string; cancellationReason?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number;
  }): { ok: true; transitioned: boolean; reason?: string; id?: string; fromStatus?: string; toStatus?: string; newStatusVersion?: number } {
    const id = str(input.id); const actorId = str(input.actorId); const toStatus = str(input.toStatus);
    const block = (reason: string) => ({ ok: true as const, transitioned: false, reason });
    if (!actorId) throw new Error('actorId is required');
    if (!id) return block('id_required');
    if (input.confirm !== true) return block('confirm_required');
    if (!toStatus || !(EVIDENCE_STATUSES as readonly string[]).includes(toStatus)) return block('invalid_target_status');

    const cur = this.db.prepare(`SELECT * FROM mk_evidence_requests WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
    if (!cur) return block('request_not_found');
    const fromStatus = String(cur.status) as EvidenceStatus;
    const curVersion = Number(cur.status_version);
    if (typeof input.expectedStatusVersion !== 'number' || input.expectedStatusVersion !== curVersion) return block('stale_status_version');
    if (!(LEGAL_TRANSITIONS[fromStatus] ?? []).includes(toStatus as EvidenceStatus)) return block('illegal_transition');

    // per-target required attachments/metadata (mirrors the DB CHECKs; validated here for a clean error)
    const ts = this.now(input.nowMs);
    const sets: string[] = ['status = ?', 'status_version = ?', 'updated_at = ?'];
    const vals: unknown[] = [toStatus, curVersion + 1, ts];
    const need = (col: string, val: string | null, reason: string): string | null => { if (!val) return reason; sets.push(`${col} = ?`); vals.push(val); return null; };

    if (toStatus === 'source_attached') { const r = need('source_id', str(input.sourceId) ?? str(cur.source_id), 'source_id_required'); if (r) return block(r); if (str(input.sourceId) && !this.exists('mk_trusted_sources', str(input.sourceId)!)) return block('source_not_found'); }
    if (toStatus === 'document_ingested') { const r = need('raw_document_id', str(input.rawDocumentId) ?? str(cur.raw_document_id), 'raw_document_required'); if (r) return block(r); if (str(input.rawDocumentId) && !this.exists('mk_raw_documents', str(input.rawDocumentId)!)) return block('raw_document_not_found'); }
    if (toStatus === 'claim_created') { const r = need('claim_id', str(input.claimId) ?? str(cur.claim_id), 'claim_required'); if (r) return block(r); if (str(input.claimId) && !this.exists('mk_extracted_claims', str(input.claimId)!)) return block('claim_not_found'); }
    if (toStatus === 'resolved') { if (!str(cur.claim_id) && !str(input.claimId)) return block('claim_required_for_resolve'); if (str(input.claimId)) { sets.push('claim_id = ?'); vals.push(str(input.claimId)); } sets.push('resolved_at = ?', 'resolved_by = ?'); vals.push(ts, str(input.resolvedBy) ?? actorId); }
    if (toStatus === 'deferred') { sets.push('deferred_at = ?'); vals.push(ts); }
    if (toStatus === 'cancelled') { const reason = str(input.cancellationReason); if (!reason) return block('cancellation_reason_required'); sets.push('cancelled_at = ?', 'cancellation_reason = ?'); vals.push(ts, reason.slice(0, MAX_NOTE)); }

    const correlationId = `evreq:${id}`;
    const eventType = toStatus === 'source_attached' ? 'evidence_request_source_attached'
      : toStatus === 'document_ingested' ? 'evidence_request_document_attached'
      : toStatus === 'claim_created' ? 'evidence_request_claim_linked'
      : toStatus === 'deferred' ? 'evidence_request_deferred'
      : toStatus === 'cancelled' ? 'evidence_request_cancelled'
      : toStatus === 'resolved' ? 'evidence_request_resolved' : 'evidence_request_status_changed';

    this.db.exec('BEGIN');
    try {
      const res = this.db.prepare(`UPDATE mk_evidence_requests SET ${sets.join(', ')} WHERE id = ? AND status_version = ?`).run(...vals, id, curVersion) as { changes: number | bigint };
      if (Number(res.changes) !== 1) throw new Error('optimistic_lock_lost');
      this.audit.record({ entityKind: 'platform', entityId: id, eventType, actorId, details: { fromStatus, toStatus, priorStatusVersion: curVersion, newStatusVersion: curVersion + 1, sourceId: str(input.sourceId), rawDocumentId: str(input.rawDocumentId), claimId: str(input.claimId), note: str(input.note) }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
      return { ok: true, transitioned: true, id, fromStatus, toStatus, newStatusVersion: curVersion + 1 };
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      return block(`transition_failed:${(e as Error).message.slice(0, 120)}`);
    }
  }

  private exists(table: string, id: string): boolean {
    const allowed: Record<string, true> = { mk_trusted_sources: true, mk_raw_documents: true, mk_extracted_claims: true };
    if (!allowed[table]) return false;   // never interpolate an untrusted table name
    return !!this.db.prepare(`SELECT 1 FROM ${table} WHERE id = ? LIMIT 1`).get(id);
  }

  // convenience wrappers (all delegate to the single governed transition)
  attachTrustedSource(i: { id?: string; expectedStatusVersion?: number; sourceId?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number }) { return this.transitionEvidenceRequest({ ...i, toStatus: 'source_attached' }); }
  attachRawDocument(i: { id?: string; expectedStatusVersion?: number; rawDocumentId?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number }) { return this.transitionEvidenceRequest({ ...i, toStatus: 'document_ingested' }); }
  linkClaim(i: { id?: string; expectedStatusVersion?: number; claimId?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number }) { return this.transitionEvidenceRequest({ ...i, toStatus: 'claim_created' }); }
  deferEvidenceRequest(i: { id?: string; expectedStatusVersion?: number; note?: string; confirm?: boolean; actorId?: string; nowMs?: number }) { return this.transitionEvidenceRequest({ ...i, toStatus: 'deferred' }); }
  cancelEvidenceRequest(i: { id?: string; expectedStatusVersion?: number; cancellationReason?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number }) { return this.transitionEvidenceRequest({ ...i, toStatus: 'cancelled' }); }
}
