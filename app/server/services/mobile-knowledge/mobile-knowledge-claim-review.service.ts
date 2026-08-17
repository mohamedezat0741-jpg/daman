// Mobile Knowledge — Human Claim Review Service (MKI-16C). Backend service only.
//
// The human decision layer between an extracted claim and a published fact. It NEVER writes a fact: an
// approve_for_publishing decision only moves a claim pending -> approved (approved-FOR-publishing, a governed
// preliminary state — NOT a fact). Facts are written solely by MobileKnowledgeFactPublishingService. Every
// decision is one explicit human choice from the CLOSED review contract, requires confirm===true, and is stamped
// with the SESSION actor + a server decisionId in the append-only knowledge audit. No bulk approve, no approve-all,
// no auto-decision. Device resolution (claim -> device_model) is an explicit human action that REUSES the device
// registry (find-or-create identity — never products/inventory/price). Out of scope: conflicts, publishing.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeRepository } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { getPublishableFieldSpec, isPublishableField, validateFieldValue } from './mobile-knowledge-field-registry.js';
import { normalizeName } from './mobile-knowledge-normalize.js';
import { buildDeviceIdentitySuggestion } from './mobile-knowledge-device-suggestion.js';
import {
  isReviewDecision, isRejectReason, isEditReason, newDecisionId, newResolutionCorrelationId,
  isDeviceResolutionMode, isDeviceModelIdShape, MAX_NOTE_CHARS, MAX_EDITED_VALUE_CHARS, MAX_EDITED_UNIT_CHARS,
  MAX_BRAND_NAME_CHARS, MAX_MODEL_NAME_CHARS, MAX_DEVICE_SEARCH_LIMIT,
  type ReviewDecisionInput,
} from './mobile-knowledge-review-contract.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

export interface ClaimReviewDetail {
  ok: true;
  claim: Row | null;
  document: { id: string; sourceTitle: string | null; region: string | null; contentPreview: string } | null;
  source: { id: string; name: string; trustTier: string; isActive: boolean } | null;
  conflict: { conflictId: string; groupKey: string; status: string } | null;
  currentProvenance: Row | null;
  eligibility: { canApprove: boolean; canEdit: boolean; canReject: boolean; canDefer: boolean; reasons: string[] };
}

export class MobileKnowledgeClaimReviewService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly repo: MobileKnowledgeRepository;

  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.repo = new MobileKnowledgeRepository(this.db);
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }

  private claimRow(claimId: string): Row | undefined {
    return this.db.prepare(
      `SELECT c.id, c.raw_document_id AS rawDocumentId, c.job_id AS jobId, c.resolved_device_model_id AS resolvedDeviceModelId,
              c.field_key AS fieldKey, c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNormalized, c.unit,
              c.evidence_quote_raw AS evidenceQuote, c.evidence_start_offset AS startOffset, c.evidence_end_offset AS endOffset,
              c.evidence_match_method AS matchMethod, c.extractor_model AS model, c.extractor_prompt_sha AS promptSha,
              c.extractor_confidence AS confidence, c.status, c.technical_reject_reason AS technicalReason,
              c.conflict_group_id AS conflictGroupId, c.reviewed_by AS reviewedBy, c.reviewed_at AS reviewedAt,
              c.review_note AS reviewNote, c.device_brand_hint AS brandHint, c.device_model_hint AS modelHint,
              c.region_hint AS regionHint, c.created_at AS createdAt,
              d.source_id AS sourceId, d.source_title AS sourceTitle, d.region AS docRegion, d.content_text AS contentText,
              s.source_name AS sourceName, s.trust_tier AS trustTier, s.is_active AS sourceActive
       FROM mk_extracted_claims c
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE c.id = ? LIMIT 1`
    ).get(claimId) as Row | undefined;
  }

  private openConflictForClaim(claimId: string, conflictGroupId: string | null): { conflictId: string; groupKey: string; status: string } | null {
    if (!conflictGroupId) return null;
    const row = this.db.prepare(
      `SELECT id AS conflictId, group_key AS groupKey, status FROM mk_claim_conflicts WHERE group_key = ? ORDER BY detected_at DESC LIMIT 1`
    ).get(conflictGroupId) as Row | undefined;
    return row ? { conflictId: String(row.conflictId), groupKey: String(row.groupKey), status: String(row.status) } : null;
  }

  private currentProvenance(entityId: string | null, fieldKey: string): Row | null {
    if (!entityId) return null;
    return (this.db.prepare(
      `SELECT id, entity_kind AS entityKind, entity_id AS entityId, field_key AS fieldKey, claim_id AS claimId,
              fact_version AS factVersion, approved_by AS approvedBy, approved_at AS approvedAt, is_current AS isCurrent
       FROM mk_fact_provenance WHERE entity_id = ? AND field_key = ? AND is_current = 1 LIMIT 1`
    ).get(entityId, fieldKey) as Row | undefined) ?? null;
  }

  private profileIdForModel(modelId: string | null): string | null {
    if (!modelId) return null;
    return this.repo.findProfileIdByModel(modelId);
  }

  // ---- reads ----
  getClaimReviewDetail(input: { claimId?: string }): ClaimReviewDetail {
    const claimId = str(input.claimId);
    if (!claimId) throw new Error('claimId is required');
    const c = this.claimRow(claimId);
    if (!c) return { ok: true, claim: null, document: null, source: null, conflict: null, currentProvenance: null, eligibility: { canApprove: false, canEdit: false, canReject: false, canDefer: false, reasons: ['claim_not_found'] } };

    const conflict = this.openConflictForClaim(claimId, str(c.conflictGroupId));
    const profileId = this.profileIdForModel(str(c.resolvedDeviceModelId));
    const currentProvenance = this.currentProvenance(profileId, String(c.fieldKey));

    const reasons: string[] = [];
    const isPending = String(c.status) === 'pending';
    const decisive = ['exact', 'normalized'].includes(String(c.matchMethod));
    const publishable = isPublishableField(String(c.fieldKey));
    const sourceActive = Number(c.sourceActive) === 1;
    if (!isPending) reasons.push('claim_not_pending');
    if (!decisive) reasons.push('evidence_not_decisive');
    if (!publishable) reasons.push('field_not_publishable');
    if (!sourceActive) reasons.push('source_inactive');

    // reject/defer are allowed on any pending claim (even unpublishable — that's the honest exit); approve/edit
    // require decisive evidence + a publishable field + an active source.
    const canApprove = isPending && decisive && publishable && sourceActive;
    const eligibility = {
      canApprove, canEdit: canApprove, canReject: isPending, canDefer: isPending, reasons,
    };

    const claim = { ...c };
    delete (claim as Record<string, unknown>).contentText;   // never leak the full document in this payload
    return {
      ok: true,
      claim,
      document: { id: String(c.rawDocumentId), sourceTitle: str(c.sourceTitle), region: str(c.docRegion), contentPreview: String(c.contentText ?? '').slice(0, 400) },
      source: { id: String(c.sourceId), name: String(c.sourceName), trustTier: String(c.trustTier), isActive: sourceActive },
      conflict, currentProvenance, eligibility,
    };
  }

  listClaimsForReview(input?: { documentId?: string; status?: string; limit?: number }): { ok: true; claims: Row[]; counts: { pending: number; approved: number; rejected: number } } {
    const limit = Math.max(1, Math.min(200, Number(input?.limit ?? 100)));
    const clauses: string[] = []; const params: unknown[] = [];
    if (str(input?.documentId)) { clauses.push('c.raw_document_id = ?'); params.push(str(input?.documentId)); }
    clauses.push('c.status = ?'); params.push(str(input?.status) ?? 'pending');
    const where = `WHERE ${clauses.join(' AND ')}`;
    const claims = this.db.prepare(
      `SELECT c.id, c.raw_document_id AS rawDocumentId, c.field_key AS fieldKey, c.field_value_raw AS valueRaw,
              c.field_value_normalized AS valueNormalized, c.unit, c.evidence_quote_raw AS evidenceQuote,
              c.evidence_match_method AS matchMethod, c.extractor_confidence AS confidence, c.status,
              c.resolved_device_model_id AS resolvedDeviceModelId, c.conflict_group_id AS conflictGroupId,
              s.trust_tier AS trustTier, c.created_at AS createdAt
       FROM mk_extracted_claims c
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       ${where} ORDER BY c.created_at DESC, c.field_key LIMIT ?`
    ).all(...params, limit) as Row[];
    const docId = str(input?.documentId);
    const countRow = (st: string): number => docId
      ? Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_extracted_claims WHERE raw_document_id = ? AND status = ?`).get(docId, st) as Row).n)
      : Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_extracted_claims WHERE status = ?`).get(st) as Row).n);
    return { ok: true, claims, counts: { pending: countRow('pending'), approved: countRow('approved'), rejected: countRow('rejected') } };
  }

  // ---- device resolution candidate SEARCH (MKI-16C-R1; read-only, links NOTHING) ----
  // Suggestions from hints/target_ref/source-name (NON-BINDING) + existing device_models matching the operator's
  // query or the job/target context. matchReasons are display-only. This method never writes.
  searchDeviceModelsForClaim(input: { claimId?: string; query?: string; limit?: number }): {
    ok: true; claimId: string; suggestion: ReturnType<typeof buildDeviceIdentitySuggestion>;
    candidates: Array<{ deviceModelId: string; brandId: string; brandName: string; modelName: string; familyName: string | null; releaseYear: number | null; status: string; hasProfile: boolean; matchReasons: string[] }>;
  } {
    const claimId = str(input.claimId);
    if (!claimId) throw new Error('claimId is required');
    const ctx = this.db.prepare(
      `SELECT c.device_brand_hint AS brandHint, c.device_model_hint AS modelHint, j.target_ref AS targetRef, s.source_name AS sourceName
       FROM mk_extracted_claims c JOIN mk_acquisition_jobs j ON j.id = c.job_id JOIN mk_trusted_sources s ON s.id = j.source_id WHERE c.id = ? LIMIT 1`
    ).get(claimId) as Row | undefined;
    if (!ctx) throw new Error('unknown claimId');
    const suggestion = buildDeviceIdentitySuggestion({ brandHint: str(ctx.brandHint), modelHint: str(ctx.modelHint), targetRef: str(ctx.targetRef), sourceName: str(ctx.sourceName) });

    const limit = Math.max(1, Math.min(MAX_DEVICE_SEARCH_LIMIT, Number(input.limit ?? MAX_DEVICE_SEARCH_LIMIT)));
    const query = str(input.query);
    const targetRefNorm = str(ctx.targetRef) ? normalizeName(String(ctx.targetRef)) : null;
    const modelHintNorm = str(ctx.modelHint) ? normalizeName(String(ctx.modelHint)) : null;
    const queryNorm = query ? normalizeName(query) : null;
    const rows = this.db.prepare(
      `SELECT m.id AS deviceModelId, m.brand_id AS brandId, b.name AS brandName, m.name AS modelName,
              f.name AS familyName, m.release_year AS releaseYear, m.status,
              (SELECT COUNT(*) FROM mobile_device_profiles p WHERE p.device_model_id = m.id) AS profileCount
       FROM device_models m JOIN device_brands b ON b.id = m.brand_id LEFT JOIN device_families f ON f.id = m.family_id
       ORDER BY b.name, m.name`
    ).all() as Row[];
    const candidates = rows.map((r) => {
      const norm = String(r.deviceModelId ? normalizeName(String(r.modelName)) : '');
      const reasons: string[] = [];
      if (targetRefNorm && norm === targetRefNorm) reasons.push('exact_target_ref');
      else if (targetRefNorm && norm.includes(targetRefNorm)) reasons.push('normalized_target_ref');
      if (modelHintNorm && norm === modelHintNorm) reasons.push('extractor_model_hint');
      if (queryNorm && norm.includes(queryNorm)) reasons.push('operator_query');
      if (suggestion.brandName && normalizeName(String(r.brandName)) === normalizeName(suggestion.brandName)) reasons.push('source_name_brand_token');
      return {
        deviceModelId: String(r.deviceModelId), brandId: String(r.brandId), brandName: String(r.brandName),
        modelName: String(r.modelName), familyName: str(r.familyName), releaseYear: r.releaseYear == null ? null : Number(r.releaseYear),
        status: String(r.status), hasProfile: Number(r.profileCount) > 0, matchReasons: reasons,
      };
    });
    // if the operator typed a query, restrict to rows with any reason or a query hit; otherwise surface context matches first
    const filtered = query
      ? candidates.filter((c) => c.matchReasons.length > 0)
      : candidates.filter((c) => c.matchReasons.length > 0);
    const ordered = (filtered.length > 0 ? filtered : candidates).slice(0, limit);
    return { ok: true, claimId, suggestion, candidates: ordered };
  }

  // ---- device resolution (MKI-16C-R1; operator-confirmed identity; identity REUSE only, never products) ----
  // Authority order: (1) select_existing = the operator picked an existing device_model id; (2) confirm_identity =
  // the operator confirmed a brand+model and may allow creation ONLY when no existing match is found. NO auto-link,
  // NO auto-create, NO silent fuzzy match, and the claim's extractor hints are NEVER modified.
  resolveClaimDevice(input: {
    claimId?: string; mode?: string; deviceModelId?: string; brandName?: string; modelName?: string;
    allowCreate?: boolean; confirm?: boolean; actorId?: string; nowMs?: number;
  }): { ok: true; resolved: boolean; deviceModelId: string | null; profileId: string | null; reasonCode: string; created: { brand: boolean; model: boolean; profile: boolean }; message: string } {
    const claimId = str(input.claimId); const actorId = str(input.actorId);
    if (!claimId) throw new Error('claimId is required');
    if (!actorId) throw new Error('actorId is required');       // stamped by IPC from the session
    const mode = String(input.mode ?? '');
    if (!isDeviceResolutionMode(mode)) throw new Error(`invalid device resolution mode: ${mode}`);
    const noCreate = { brand: false, model: false, profile: false };
    const reject = (reasonCode: string, message: string): ReturnType<MobileKnowledgeClaimReviewService['resolveClaimDevice']> =>
      ({ ok: true, resolved: false, deviceModelId: null, profileId: null, reasonCode, created: noCreate, message });
    if (input.confirm !== true) return reject('confirm_required', 'يلزم تأكيد الربط (confirm).');

    const c = this.claimRow(claimId);
    if (!c) throw new Error('unknown claimId');
    if (String(c.status) !== 'pending' && String(c.status) !== 'approved') return reject('claim_not_reviewable', 'لا يمكن ربط الجهاز إلا لادعاء قيد المراجعة أو معتمد.');
    const jobId = String(c.jobId);
    const correlationId = newResolutionCorrelationId(claimId);
    const previousResolved = str(c.resolvedDeviceModelId);
    this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_device_resolution_requested', actorId, details: { mode, previousResolvedDeviceModelId: previousResolved }, correlationId, atIso: this.now(input.nowMs) });

    // ---- select_existing ----
    if (mode === 'select_existing') {
      const deviceModelId = str(input.deviceModelId);
      if (!deviceModelId || !isDeviceModelIdShape(deviceModelId)) return reject('invalid_device_model_id', 'معرّف الجهاز غير صالح.');
      const m = this.db.prepare(`SELECT id, status FROM device_models WHERE id = ? LIMIT 1`).get(deviceModelId) as Row | undefined;
      if (!m) return reject('device_model_not_found', 'الجهاز المختار غير موجود.');
      if (String(m.status) !== 'active') { this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_device_resolution_rejected', actorId, details: { mode, reasonCode: 'device_inactive', deviceModelId }, correlationId, atIso: this.now(input.nowMs) }); return reject('device_inactive', 'الجهاز المختار غير نشط.'); }
      return this.linkResolvedDevice(claimId, jobId, deviceModelId, actorId, correlationId, 'claim_device_resolved_existing', { mode, previousResolved }, input.nowMs);
    }

    // ---- confirm_identity ----
    const brandName = str(input.brandName); const modelName = str(input.modelName);
    if (!brandName || !modelName) return reject('identity_required', 'العلامة والموديل مطلوبان للتأكيد.');
    if (brandName.length > MAX_BRAND_NAME_CHARS || modelName.length > MAX_MODEL_NAME_CHARS) return reject('identity_too_long', 'اسم العلامة/الموديل يتجاوز الحد المسموح.');
    const brandNorm = normalizeName(brandName); const modelNorm = normalizeName(modelName);

    // search existing (brand normalized) then model normalized within that brand
    const brandRow = this.db.prepare(`SELECT id FROM device_brands WHERE normalized_name = ? LIMIT 1`).get(brandNorm) as Row | undefined;
    const matches = brandRow
      ? this.db.prepare(`SELECT id FROM device_models WHERE brand_id = ? AND normalized_name = ?`).all(String(brandRow.id), modelNorm) as Row[]
      : [];
    if (matches.length > 1) { this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_device_resolution_ambiguous', actorId, details: { mode, brandNameNormalized: brandNorm, modelNameNormalized: modelNorm, matchCount: matches.length }, correlationId, atIso: this.now(input.nowMs) }); return reject('ambiguous_device_identity', 'تطابقات متعددة — اختر جهازًا صريحًا من القائمة.'); }
    if (matches.length === 1) {
      // an existing match must be selected explicitly (never silently created); force the select path
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_device_resolution_rejected', actorId, details: { mode, reasonCode: 'existing_match_requires_selection', deviceModelId: String(matches[0].id) }, correlationId, atIso: this.now(input.nowMs) });
      return { ok: true, resolved: false, deviceModelId: String(matches[0].id), profileId: null, reasonCode: 'existing_match_requires_selection', created: noCreate, message: 'يوجد جهاز مطابق — اختره صراحةً بدل الإنشاء.' };
    }
    // no match → creation requires explicit allowCreate
    if (input.allowCreate !== true) { this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_device_resolution_rejected', actorId, details: { mode, reasonCode: 'no_match_create_not_allowed', brandNameNormalized: brandNorm, modelNameNormalized: modelNorm }, correlationId, atIso: this.now(input.nowMs) }); return reject('no_match_create_not_allowed', 'لا يوجد جهاز مطابق — فعّل الإنشاء الصريح لإنشاء سجل جديد.'); }

    // transactional create: brand find-or-create + model create + profile create + claim resolution + audit
    const ts = this.now(input.nowMs);
    let createdBrand = false, createdModel = false, createdProfile = false;
    let deviceModelId = ''; let profileId = '';
    this.db.exec('BEGIN');
    try {
      const existedBrand = this.db.prepare(`SELECT id FROM device_brands WHERE normalized_name = ? LIMIT 1`).get(brandNorm) as Row | undefined;
      const brandId = this.repo.findOrCreateBrand(brandName);
      createdBrand = !existedBrand;
      const created = this.repo.findOrCreateModel({ brandId, familyId: null, name: modelName, releaseYear: null });
      deviceModelId = created.modelId; createdModel = !created.reused;
      profileId = this.profileIdForModel(deviceModelId) ?? '';
      if (!profileId) { profileId = crypto.randomUUID(); this.db.prepare('INSERT INTO mobile_device_profiles (id, device_model_id) VALUES (?, ?)').run(profileId, deviceModelId); createdProfile = true; }
      this.db.prepare('UPDATE mk_extracted_claims SET resolved_device_model_id = ? WHERE id = ?').run(deviceModelId, claimId);
      if (createdProfile) this.audit.record({ entityKind: 'provenance', entityId: profileId, eventType: 'device_profile_created_for_resolution', actorId, details: { deviceModelId, profileId }, correlationId, atIso: ts });
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_device_created_and_resolved', actorId, details: { mode, brandNameNormalized: brandNorm, modelNameNormalized: modelNorm, createdBrand, createdModel, createdProfile, newResolvedDeviceModelId: deviceModelId, previousResolvedDeviceModelId: previousResolved, jobId, documentId: c.rawDocumentId }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return { ok: true, resolved: true, deviceModelId, profileId, reasonCode: 'created_and_resolved', created: { brand: createdBrand, model: createdModel, profile: createdProfile }, message: 'تم إنشاء الجهاز وربطه — جاهز للنشر بعد المراجعة.' };
  }

  // link an EXISTING device_model to the claim (+ ensure a profile) in one transaction; never creates a model
  private linkResolvedDevice(claimId: string, jobId: string, deviceModelId: string, actorId: string, correlationId: string, eventType: string, extra: { mode: string; previousResolved: string | null }, nowMs?: number): ReturnType<MobileKnowledgeClaimReviewService['resolveClaimDevice']> {
    const ts = this.now(nowMs);
    let profileId = this.profileIdForModel(deviceModelId) ?? '';
    let createdProfile = false;
    this.db.exec('BEGIN');
    try {
      if (!profileId) { profileId = crypto.randomUUID(); this.db.prepare('INSERT INTO mobile_device_profiles (id, device_model_id) VALUES (?, ?)').run(profileId, deviceModelId); createdProfile = true; }
      this.db.prepare('UPDATE mk_extracted_claims SET resolved_device_model_id = ? WHERE id = ?').run(deviceModelId, claimId);
      if (createdProfile) this.audit.record({ entityKind: 'provenance', entityId: profileId, eventType: 'device_profile_created_for_resolution', actorId, details: { deviceModelId, profileId }, correlationId, atIso: ts });
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType, actorId, details: { mode: extra.mode, selectedDeviceModelId: deviceModelId, createdProfile, newResolvedDeviceModelId: deviceModelId, previousResolvedDeviceModelId: extra.previousResolved, jobId }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    return { ok: true, resolved: true, deviceModelId, profileId, reasonCode: 'resolved_existing', created: { brand: false, model: false, profile: createdProfile }, message: 'تم ربط الجهاز الموجود — جاهز للنشر بعد المراجعة.' };
  }

  // ---- the single human decision entry point ----
  submitClaimReviewDecision(input: ReviewDecisionInput): {
    ok: true; applied: boolean; decision: string; claimId: string; newStatus: string | null; decisionId: string | null; message: string; errorCode?: string;
  } {
    const claimId = str(input.claimId); const actorId = str(input.actorId);
    if (!claimId) throw new Error('claimId is required');
    if (!actorId) throw new Error('actorId is required');           // stamped by IPC from the session
    const decision = String(input.decision ?? '');
    if (!isReviewDecision(decision)) throw new Error(`invalid decision: ${decision}`);
    if (input.confirm !== true) return { ok: true, applied: false, decision, claimId, newStatus: null, decisionId: null, message: 'يلزم تأكيد القرار (confirm).', errorCode: 'confirm_required' };

    const c = this.claimRow(claimId);
    if (!c) throw new Error('unknown claimId');
    const jobId = String(c.jobId);
    const decisionId = newDecisionId();
    const ts = this.now(input.nowMs);
    const note = str(input.note)?.slice(0, MAX_NOTE_CHARS) ?? null;

    const block = (errorCode: string, message: string) => ({ ok: true as const, applied: false, decision, claimId, newStatus: String(c.status), decisionId: null, message, errorCode });

    if (String(c.status) !== 'pending') return block('claim_not_pending', `الادعاء ليس قيد المراجعة (الحالة: ${c.status}).`);
    const decisive = ['exact', 'normalized'].includes(String(c.matchMethod));
    const publishable = isPublishableField(String(c.fieldKey));
    const sourceActive = Number(c.sourceActive) === 1;

    this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_review_started', actorId, details: { decision, fieldKey: c.fieldKey, decisionId }, correlationId: jobId, atIso: ts });

    // ---- reject ----
    if (decision === 'reject') {
      if (!isRejectReason(input.reasonCode)) return block('reason_required', 'سبب الرفض غير صالح أو مفقود.');
      this.db.prepare('UPDATE mk_extracted_claims SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?')
        .run('rejected', actorId, ts, note, claimId);
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_rejected', actorId, details: { decisionId, reasonCode: input.reasonCode, note, fieldKey: c.fieldKey, documentId: c.rawDocumentId, jobId }, correlationId: jobId, atIso: ts });
      return { ok: true, applied: true, decision, claimId, newStatus: 'rejected', decisionId, message: 'تم رفض الادعاء.' };
    }

    // ---- defer ----
    if (decision === 'defer') {
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_deferred', actorId, details: { decisionId, note, fieldKey: c.fieldKey, jobId }, correlationId: jobId, atIso: ts });
      return { ok: true, applied: true, decision, claimId, newStatus: 'pending', decisionId, message: 'تم تأجيل الادعاء — يبقى قيد المراجعة.' };
    }

    // approve / edit require decisive evidence + publishable field + active source
    if (!decisive) return block('evidence_not_decisive', 'لا يمكن الاعتماد: الدليل غير حاسم (not_found/ambiguous).');
    if (!publishable) return block('field_not_publishable', 'لا يمكن الاعتماد: الحقل غير قابل للنشر — الرفض أو التأجيل فقط.');
    if (!sourceActive) return block('source_inactive', 'لا يمكن الاعتماد: المصدر موقوف.');

    // ---- edit_and_approve ----
    if (decision === 'edit_and_approve') {
      if (!isEditReason(input.reasonCode)) return block('reason_required', 'سبب التعديل غير صالح أو مفقود.');
      const editedValue = str(input.editedValue)?.slice(0, MAX_EDITED_VALUE_CHARS);
      if (!editedValue) return block('edited_value_required', 'قيمة التعديل مطلوبة.');
      const editedUnit = str(input.editedUnit)?.slice(0, MAX_EDITED_UNIT_CHARS) ?? null;
      const spec = getPublishableFieldSpec(String(c.fieldKey))!;
      const normalized = spec.normalize(editedValue);
      if (!normalized) return block('edited_value_invalid', 'قيمة التعديل غير قابلة للتطبيع وفق سجل الحقول.');
      const valid = validateFieldValue(String(c.fieldKey), { value: normalized.value, unit: editedUnit ?? normalized.unit });
      if (!valid.ok) return block('edited_value_invalid', `قيمة التعديل مرفوضة: ${valid.reason}.`);
      const priorNormalized = str(c.valueNormalized);
      this.db.prepare('UPDATE mk_extracted_claims SET field_value_normalized = ?, unit = COALESCE(?, unit), status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?')
        .run(normalized.value, editedUnit, 'approved', actorId, ts, note, claimId);
      // original raw value + evidence quote are NEVER touched; the prior normalized value is preserved in audit
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_edited', actorId, details: { decisionId, reasonCode: input.reasonCode, editedValue: normalized.value, editedUnit, priorNormalized, originalRaw: c.valueRaw, fieldKey: c.fieldKey, jobId }, correlationId: jobId, atIso: ts });
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_approved_for_publishing', actorId, details: { decisionId, fieldKey: c.fieldKey, documentId: c.rawDocumentId, jobId, edited: true }, correlationId: jobId, atIso: ts });
      return { ok: true, applied: true, decision, claimId, newStatus: 'approved', decisionId, message: 'تم التعديل والاعتماد للنشر — لم تُكتب أي حقيقة بعد.' };
    }

    // ---- approve_for_publishing ----
    this.db.prepare('UPDATE mk_extracted_claims SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?')
      .run('approved', actorId, ts, note, claimId);
    this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'claim_approved_for_publishing', actorId, details: { decisionId, fieldKey: c.fieldKey, documentId: c.rawDocumentId, jobId, edited: false }, correlationId: jobId, atIso: ts });
    return { ok: true, applied: true, decision, claimId, newStatus: 'approved', decisionId, message: 'تم الاعتماد للنشر — لم تُكتب أي حقيقة بعد (النشر خطوة منفصلة).' };
  }
}
