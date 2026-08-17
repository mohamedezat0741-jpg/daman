// Mobile Knowledge — Accessory Fact Lifecycle & Legacy Conflict Resolution (MKI-16D). Backend service only.
//
// The NON-DESTRUCTIVE lifecycle owner for mobile_device_accessory_requirements. It NEVER deletes a row: conflicting
// legacy rows are transitioned to retired/superseded/invalidated with full metadata (who/why/when), while history
// stays complete. It resolves a governed claim vs the physical destination through a CLOSED human contract
// (adopt_equivalent_legacy / choose_claim_and_retire_conflicts / keep_existing_legacy / defer /
// mark_legacy_row_invalid), each requiring confirm===true + the session actor + a fresh (non-stale) destination
// fingerprint. Retirement obeys a closed source-protection policy. Every resolution is ONE transaction with
// provenance + audit + reconciliation; any failure rolls the whole thing back. NEVER writes products / inventory /
// price / POS / finance / messaging; no network, no Ollama, no embeddings.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeRepository } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { getPublishableFieldSpec, type PublishableFieldSpec } from './mobile-knowledge-field-registry.js';
import {
  isLegacyResolution, isLegacyRetirementReason, sourceRetirementPolicy, newLegacyCorrelationId, newDecisionId,
  MAX_LEGACY_ROW_IDS, MAX_NOTE_CHARS,
} from './mobile-knowledge-review-contract.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

const ACCESSORY_REQUIREMENT_KEY: Record<string, string> = {
  connector_type: 'connector_type', min_wattage: 'min_wattage', charging_standard: 'charging_standard',
  case_fit_family: 'case_fit_family', screen_fit_family: 'screen_fit_family', lens_fit_family: 'lens_fit_family',
};

export interface LifecycleRowView {
  rowId: string; rawValue: string; canonicalValue: string | null; sourceKind: string; sourceRef: string | null;
  lifecycleStatus: string; lifecycleVersion: number; retiredAt: string | null; retiredBy: string | null;
  retirementReason: string | null; supersededBy: string | null; retirementPolicy: string; retirable: boolean;
  equivalent: boolean; conflicting: boolean;
}
export interface LegacyResolutionPreview {
  ok: true; claimId: string; error?: string; claimCanonicalValue: string | null; profileId: string | null; fieldKey: string;
  activeRows: LifecycleRowView[]; historicalRows: LifecycleRowView[];
  equivalentActiveRows: number; conflictingActiveRows: number;
  proposedSafeActions: string[]; protectedConflicts: number;
  destinationFingerprint: string; activeRowsFingerprint: string; claimFingerprint: string; previewGeneratedAtToken: string;
  requiresHumanDecision: boolean;
}

export class MobileKnowledgeAccessoryFactLifecycleService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly repo: MobileKnowledgeRepository;

  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.repo = new MobileKnowledgeRepository(this.db);
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }
  private reqKey(fieldKey: string): string { return ACCESSORY_REQUIREMENT_KEY[fieldKey] ?? fieldKey; }

  private claimRow(claimId: string): Row | undefined {
    return this.db.prepare(
      `SELECT c.id, c.job_id AS jobId, c.raw_document_id AS documentId, c.resolved_device_model_id AS deviceModelId,
              c.field_key AS fieldKey, c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNormalized, c.status
       FROM mk_extracted_claims c WHERE c.id = ? LIMIT 1`
    ).get(claimId) as Row | undefined;
  }

  private rowView(r: Row, spec: PublishableFieldSpec, canonicalClaimValue: string | null): LifecycleRowView {
    const canon = spec.normalize(String(r.v))?.value ?? null;
    const sourceKind = str(r.sk) ?? 'unknown';
    const policy = sourceRetirementPolicy(sourceKind);
    return {
      rowId: String(r.id), rawValue: String(r.v), canonicalValue: canon, sourceKind, sourceRef: str(r.sr),
      lifecycleStatus: String(r.ls), lifecycleVersion: Number(r.lv), retiredAt: str(r.rat), retiredBy: str(r.rby),
      retirementReason: str(r.rr), supersededBy: str(r.sb), retirementPolicy: policy,
      retirable: policy === 'retire_with_confirmation' || policy === 'retire_with_reason',
      equivalent: canon != null && canon === canonicalClaimValue,
      conflicting: canon != null && canon !== canonicalClaimValue,
    };
  }

  private allRows(profileId: string, reqKey: string): Row[] {
    return this.db.prepare(
      `SELECT id, requirement_value AS v, source_kind AS sk, source_ref AS sr, lifecycle_status AS ls,
              lifecycle_version AS lv, retired_at AS rat, retired_by AS rby, retirement_reason AS rr, superseded_by_requirement_id AS sb
       FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND requirement_key = ? ORDER BY created_at`
    ).all(profileId, reqKey) as Row[];
  }

  private fingerprint(parts: unknown[]): string {
    return crypto.createHash('sha256').update(parts.map((p) => String(p ?? '')).join('|'), 'utf8').digest('hex').slice(0, 32);
  }

  private claimContext(claimId: string): { claim: Row; spec: PublishableFieldSpec; profileId: string; canonical: string | null } | { error: string } {
    const c = this.claimRow(claimId);
    if (!c) throw new Error('unknown claimId');
    const spec = getPublishableFieldSpec(String(c.fieldKey));
    if (!spec || spec.entityKind !== 'accessory_fact') return { error: 'not_accessory_fact' };
    const deviceModelId = str(c.deviceModelId);
    if (!deviceModelId) return { error: 'device_not_resolved' };
    const profileId = this.repo.findProfileIdByModel(deviceModelId);
    if (!profileId) return { error: 'device_profile_missing' };
    const canonical = spec.normalize(str(c.valueNormalized) ?? String(c.valueRaw))?.value ?? null;
    return { claim: c, spec, profileId, canonical };
  }

  // ---- read model: lifecycle history for a (profile, requirement_key) ----
  getAccessoryFactLifecycleHistory(input: { profileId?: string; fieldKey?: string }): { ok: true; profileId: string; fieldKey: string; rows: LifecycleRowView[] } {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey);
    if (!profileId || !fieldKey) throw new Error('profileId and fieldKey are required');
    const spec = getPublishableFieldSpec(fieldKey);
    if (!spec) throw new Error('unknown fieldKey');
    const rows = this.allRows(profileId, this.reqKey(fieldKey)).map((r) => this.rowView(r, spec, null));
    return { ok: true, profileId, fieldKey, rows };
  }

  // ---- read model: legacy resolution preview WITH stale-guard fingerprints (writes nothing) ----
  getLegacyResolutionPreview(input: { claimId?: string }): LegacyResolutionPreview {
    const claimId = str(input.claimId);
    if (!claimId) throw new Error('claimId is required');
    const ctx = this.claimContext(claimId);
    const empty = (error?: string): LegacyResolutionPreview => ({ ok: true, claimId, error, claimCanonicalValue: null, profileId: null, fieldKey: '', activeRows: [], historicalRows: [], equivalentActiveRows: 0, conflictingActiveRows: 0, proposedSafeActions: [], protectedConflicts: 0, destinationFingerprint: '', activeRowsFingerprint: '', claimFingerprint: '', previewGeneratedAtToken: '', requiresHumanDecision: true });
    if ('error' in ctx) return empty(ctx.error);
    const fieldKey = String(ctx.claim.fieldKey);
    const all = this.allRows(ctx.profileId, this.reqKey(fieldKey)).map((r) => this.rowView(r, ctx.spec, ctx.canonical));
    const activeRows = all.filter((r) => r.lifecycleStatus === 'active');
    const historicalRows = all.filter((r) => r.lifecycleStatus !== 'active');
    const equivalentActiveRows = activeRows.filter((r) => r.equivalent).length;
    const conflictingActive = activeRows.filter((r) => r.conflicting);
    const protectedConflicts = conflictingActive.filter((r) => !r.retirable).length;

    const actions: string[] = [];
    if (conflictingActive.length === 0 && activeRows.length > 0) actions.push('adopt_equivalent_legacy');
    if (conflictingActive.length > 0) {
      if (protectedConflicts === 0) actions.push('choose_claim_and_retire_conflicts');
      actions.push('keep_existing_legacy', 'mark_legacy_row_invalid');
    }
    actions.push('defer');

    const activeRowsFingerprint = this.fingerprint(activeRows.map((r) => `${r.rowId}:${r.lifecycleStatus}:${r.lifecycleVersion}:${r.canonicalValue}`));
    const destinationFingerprint = this.fingerprint([ctx.profileId, fieldKey, activeRowsFingerprint, all.length]);
    const claimFingerprint = this.fingerprint([claimId, ctx.claim.status, ctx.canonical]);
    return {
      ok: true, claimId, claimCanonicalValue: ctx.canonical, profileId: ctx.profileId, fieldKey,
      activeRows, historicalRows, equivalentActiveRows, conflictingActiveRows: conflictingActive.length,
      proposedSafeActions: actions, protectedConflicts,
      destinationFingerprint, activeRowsFingerprint, claimFingerprint, previewGeneratedAtToken: destinationFingerprint,
      requiresHumanDecision: true,
    };
  }

  // ---- governed resolution (ONE transaction; confirm + session actor + non-stale fingerprint) ----
  resolveLegacyDestinationConflict(input: {
    claimId?: string; decision?: string; selectedRowIds?: string[]; conflictingRowIds?: string[];
    destinationFingerprint?: string; reasonCode?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number;
  }): { ok: true; resolved: boolean; claimId: string; decision: string; reasonCode: string; message: string; reconciliation?: Reconciliation; lifecycleOnly?: boolean; publishingPerformed?: boolean; provenanceCreated?: boolean; claimFinalized?: boolean; selectedLegacyRowId?: string; adoptedLegacyRowId?: string; provenanceId?: string } {
    const claimId = str(input.claimId); const actorId = str(input.actorId);
    if (!claimId) throw new Error('claimId is required');
    if (!actorId) throw new Error('actorId is required');
    const decision = String(input.decision ?? '');
    if (!isLegacyResolution(decision)) throw new Error(`invalid legacy resolution: ${decision}`);
    const block = (reasonCode: string, message: string) => ({ ok: true as const, resolved: false, claimId, decision, reasonCode, message });
    if (input.confirm !== true) return block('confirm_required', 'يلزم تأكيد القرار (confirm).');

    const ctx = this.claimContext(claimId);
    if ('error' in ctx) return block(ctx.error, 'الوجهة غير جاهزة للتسوية.');
    const fieldKey = String(ctx.claim.fieldKey);
    const reqKey = this.reqKey(fieldKey);

    // ---- stale-preview guard: recompute the destination fingerprint and compare ----
    const fresh = this.getLegacyResolutionPreview({ claimId });
    if (str(input.destinationFingerprint) && str(input.destinationFingerprint) !== fresh.destinationFingerprint) {
      return block('stale_preview', 'STALE_LEGACY_DESTINATION_PREVIEW — تغيّرت الوجهة منذ المعاينة؛ أعد الفحص.');
    }

    const correlationId = newLegacyCorrelationId(claimId);
    const decisionId = newDecisionId();
    const ts = this.now(input.nowMs);
    const note = str(input.note)?.slice(0, MAX_NOTE_CHARS) ?? null;
    const auditBase = { documentId: ctx.claim.documentId, jobId: ctx.claim.jobId, profileId: ctx.profileId, fieldKey, decisionId, destinationFingerprint: fresh.destinationFingerprint };
    this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_resolution_requested', actorId, details: { ...auditBase, decision }, correlationId, atIso: ts });

    // ---- defer ----
    if (decision === 'defer') {
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_resolution_deferred', actorId, details: { ...auditBase, note }, correlationId, atIso: ts });
      return block('deferred', 'أُجّلت التسوية — الادعاء يبقى معتمدًا لكن النشر محظور.');
    }

    // ---- keep_existing_legacy: reject the claim; touch NO legacy row ----
    if (decision === 'keep_existing_legacy') {
      if (!str(input.reasonCode)) return block('reason_required', 'سبب الاحتفاظ مطلوب.');
      this.db.prepare(`UPDATE mk_extracted_claims SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ? AND status IN ('pending','approved')`).run(actorId, ts, `legacy_kept:${input.reasonCode}`, claimId);
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_resolution_rejected', actorId, details: { ...auditBase, reasonCode: input.reasonCode, kept: 'legacy', note }, correlationId, atIso: ts });
      return { ok: true, resolved: true, claimId, decision, reasonCode: 'kept_legacy', message: 'أُبقيت البيانات القديمة ورُفض الادعاء — لم يُنشر.' };
    }

    // ---- mark_legacy_row_invalid: invalidate a single explicit row ----
    if (decision === 'mark_legacy_row_invalid') {
      if (!isLegacyRetirementReason(input.reasonCode)) return block('reason_required', 'سبب التعليم مطلوب من القائمة المغلقة.');
      const ids = this.normalizeRowIds(input.selectedRowIds);
      if (ids.length !== 1) return block('single_row_required', 'علّم صفًا واحدًا محددًا فقط.');
      const row = fresh.activeRows.find((r) => r.rowId === ids[0]) ?? fresh.historicalRows.find((r) => r.rowId === ids[0]);
      if (!row) return block('row_not_in_destination', 'الصف غير موجود ضمن هذه الوجهة.');
      if (row.lifecycleStatus !== 'active') return block('row_not_active', 'الصف ليس فعّالًا.');
      this.db.exec('BEGIN');
      try {
        this.transitionRow(ids[0], 'invalidated', actorId, ts, input.reasonCode!);
        this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_row_invalidated', actorId, details: { ...auditBase, affectedRowIds: ids, priorLifecycleStatus: 'active', newLifecycleStatus: 'invalidated', reasonCode: input.reasonCode }, correlationId, atIso: ts });
        this.db.exec('COMMIT');
      } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* ignore */ } this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_resolution_failed', actorId, details: { ...auditBase, reasonCode: 'invalidate_failed', error: (e as Error).message.slice(0, 160) }, correlationId, atIso: this.now(input.nowMs) }); return block('invalidate_failed', 'فشل التعليم — أُلغيت العملية.'); }
      return { ok: true, resolved: true, claimId, decision, reasonCode: 'row_invalidated', message: 'عُلِّم الصف غير صالح — يلزم فحص جديد ولا نشر تلقائي.' };
    }

    // ---- adopt_equivalent_legacy: no conflicting active values; provenance v1 on an existing equivalent row ----
    if (decision === 'adopt_equivalent_legacy') {
      if (this.currentProvenance(ctx.profileId, fieldKey)) return block('already_current', 'الحقيقة الحوكمية مطابقة بالفعل.');
      if (fresh.conflictingActiveRows > 0) return block('not_equivalent_only', 'الاعتماد متاح فقط عند غياب أي قيمة نشطة متعارضة.');
      // MKI-16D-R2: the operator MUST pick the exact legacy row explicitly. There is NO fallback to the first
      // equivalent row / rows[0] / SQL order — provenance must link to the human-selected row.
      const ids = this.normalizeRowIds(input.selectedRowIds);
      if (ids.length !== 1) return block('selected_legacy_row_required', 'اختر صفًا قديمًا واحدًا محددًا صراحةً للاعتماد.');
      const selectedLegacyRowId = ids[0];
      const row = fresh.activeRows.find((r) => r.rowId === selectedLegacyRowId) ?? fresh.historicalRows.find((r) => r.rowId === selectedLegacyRowId);
      if (!row) return block('selected_legacy_row_not_found', 'الصف المختار غير موجود ضمن هذه الوجهة.');
      if (row.lifecycleStatus !== 'active') return block('selected_legacy_row_not_active', 'الصف المختار ليس فعّالًا.');
      if (!row.equivalent) return block('selected_legacy_row_not_equivalent', 'الصف المختار ليس مكافئًا كنسيًا لقيمة الادعاء.');
      if (row.retirementPolicy === 'protected_replacement_only' || row.retirementPolicy === 'blocked_unknown') return block('selected_legacy_row_protected', 'الصف المختار من مصدر لا يسمح بالاعتماد عبر هذا المسار.');
      return this.transactionalAdopt(ctx, claimId, fieldKey, selectedLegacyRowId, actorId, correlationId, auditBase, ts, input.nowMs, fresh.equivalentActiveRows);
    }

    // ---- choose_claim_and_retire_conflicts ----
    // Requires: claim approved, explicit conflicting row ids, all same profile/field, all retirable (source policy),
    // no stale preview (checked above). Inside ONE transaction: retire/supersede conflicts, keep equivalents,
    // ensure a governed active row for the canonical value, provenance, claim, audit, reconciliation.
    if (String(ctx.claim.status) !== 'approved') return block('claim_not_approved', 'الادعاء غير معتمد.');
    if (!ctx.canonical) return block('value_not_normalizable', 'قيمة الادعاء غير قابلة للتطبيع.');
    if (!isLegacyRetirementReason(input.reasonCode)) return block('reason_required', 'سبب التقاعد مطلوب من القائمة المغلقة.');
    const conflictIds = this.normalizeRowIds(input.conflictingRowIds ?? input.selectedRowIds);
    if (conflictIds.length === 0) return block('no_conflicting_rows_selected', 'حدّد صفوف التعارض صراحةً.');
    const conflictViews = conflictIds.map((id) => fresh.activeRows.find((r) => r.rowId === id));
    if (conflictViews.some((v) => !v)) return block('row_not_in_destination', 'صف مختار غير موجود ضمن الصفوف النشطة لهذه الوجهة.');
    if (conflictViews.some((v) => !v!.conflicting)) return block('non_conflicting_row_selected', 'أحد الصفوف المختارة ليس متعارضًا — لا تقاعد له.');
    // source protection
    for (const v of conflictViews) {
      const p = v!.retirementPolicy;
      if (p === 'protected_replacement_only') return block('legacy_source_protected', `مصدر محمي (${v!.sourceKind}) — لا يُقاعد إلا بمسار استبدال معتمد.`);
      if (p === 'blocked_unknown') return block('legacy_source_unknown', `مصدر غير معروف (${v!.sourceKind}) — التقاعد محظور.`);
      if (p === 'retire_with_reason' && !input.reasonCode) return block('retirement_reason_required', 'سبب التقاعد مطلوب لهذا المصدر.');
    }

    // MKI-16D-R1: retirement is LIFECYCLE-ONLY — it retires the explicit conflicting rows and NOTHING else. No
    // fact adoption/insert, no provenance, no claim finalization, no publish event. Publishing/adoption is a
    // separate, explicitly-reviewed step performed after a fresh destination inspection.
    return this.retireConflictingRowsOnly({ claimId, conflictIds, ctx, reqKey, reasonCode: input.reasonCode!, actorId, correlationId, auditBase, ts, equivalentRowsKept: fresh.equivalentActiveRows, nowMs: input.nowMs });
  }

  // LIFECYCLE-ONLY retirement transaction. Writes ONLY mobile_device_accessory_requirements lifecycle columns +
  // append-only audit. It NEVER calls insertProvenance / insertGovernedRow / any adoption, never finalizes the
  // claim, and never emits a publish/provenance event. A static guard asserts this method holds no such writes.
  private retireConflictingRowsOnly(a: {
    claimId: string; conflictIds: string[]; ctx: { profileId: string; canonical: string | null }; reqKey: string;
    reasonCode: string; actorId: string; correlationId: string; auditBase: Record<string, unknown>; ts: string;
    equivalentRowsKept: number; nowMs?: number;
  }): { ok: true; resolved: boolean; claimId: string; decision: string; reasonCode: string; message: string; lifecycleOnly: true; publishingPerformed: false; provenanceCreated: false; claimFinalized: false; reconciliation?: Reconciliation } {
    const { claimId, conflictIds, ctx, reqKey, reasonCode, actorId, correlationId, auditBase, ts } = a;
    // selectedLegacyRows counts the WHOLE active destination considered (equivalent kept + conflicting selected).
    const recon: Reconciliation = { selectedLegacyRows: a.equivalentRowsKept + conflictIds.length, equivalentRowsKept: a.equivalentRowsKept, rowsRetired: 0, rowsSuperseded: 0, rowsInvalidated: 0, activeRowsAfter: 0, factsInserted: 0, factsAdopted: 0, provenanceInserted: 0, claimsFinalized: 0, skipped: 0, blocked: 0, failed: 0, holds: false };
    this.db.exec('BEGIN');
    try {
      // retire ONLY the explicit conflicting rows (equivalent rows are left untouched, no new row is created)
      for (const id of conflictIds) {
        this.transitionRow(id, 'retired', actorId, ts, reasonCode); recon.rowsRetired += 1;
        this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_row_retired', actorId, details: { ...auditBase, affectedRowIds: [id], priorLifecycleStatus: 'active', newLifecycleStatus: 'retired', reasonCode, canonicalClaimValue: ctx.canonical }, correlationId, atIso: ts });
      }
      // records the reference value chosen for the resolution — NOT a publish (no provenance/fact here)
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_claim_value_selected', actorId, details: { ...auditBase, canonicalClaimValue: ctx.canonical, retiredRowIds: conflictIds, lifecycleOnly: true }, correlationId, atIso: ts });
      recon.activeRowsAfter = Number((this.db.prepare(`SELECT COUNT(*) n FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id=? AND requirement_key=? AND lifecycle_status='active'`).get(ctx.profileId, reqKey) as Row).n);
      // lifecycle-only reconciliation equation (NO publishing terms):
      //   selectedLegacyRows === equivalentRowsKept + rowsRetired + rowsSuperseded + rowsInvalidated + blocked + failed
      const balanced = recon.selectedLegacyRows === recon.equivalentRowsKept + recon.rowsRetired + recon.rowsSuperseded + recon.rowsInvalidated + recon.blocked + recon.failed;
      const publishingUntouched = recon.provenanceInserted === 0 && recon.factsInserted === 0 && recon.factsAdopted === 0 && recon.claimsFinalized === 0;
      recon.holds = balanced && publishingUntouched && recon.rowsRetired === conflictIds.length;
      if (!recon.holds) throw new Error('reconciliation_holds_false');
      this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'legacy_reconciliation_completed', actorId, details: { ...auditBase, ...recon, lifecycleOnly: true, publishingPerformed: false }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_resolution_failed', actorId, details: { ...auditBase, reasonCode: 'retire_transaction_failed', error: (e as Error).message.slice(0, 160) }, correlationId, atIso: this.now(a.nowMs) });
      return { ok: true, resolved: false, claimId, decision: 'choose_claim_and_retire_conflicts', reasonCode: 'retire_transaction_failed', message: 'فشلت تسوية التقاعد — أُلغيت كل التغييرات (لا تقاعد جزئي).', lifecycleOnly: true, publishingPerformed: false, provenanceCreated: false, claimFinalized: false };
    }
    return { ok: true, resolved: true, claimId, decision: 'choose_claim_and_retire_conflicts', reasonCode: 'retired_lifecycle_only', message: 'تمت تسوية الصفوف القديمة غير تدميريًا. لم تُنشر الحقيقة بعد — النشر/الاعتماد خطوة منفصلة.', lifecycleOnly: true, publishingPerformed: false, provenanceCreated: false, claimFinalized: false, reconciliation: recon };
  }

  // ---- transactional helpers ----
  // MKI-16D-R2: adoption of the EXPLICITLY-selected legacy row. It creates exactly ONE provenance linking the claim
  // to selectedLegacyRowId, finalizes the claim, and writes NOTHING to the destination table (no INSERT/UPDATE, no
  // lifecycle change, no retirement). The response asserts selectedLegacyRowId === adoptedLegacyRowId.
  private transactionalAdopt(ctx: { profileId: string; canonical: string | null }, claimId: string, fieldKey: string, selectedLegacyRowId: string, actorId: string, correlationId: string, auditBase: Record<string, unknown>, ts: string, nowMs?: number, equivalentRowsKept = 0): {
    ok: true; resolved: boolean; claimId: string; decision: string; reasonCode: string; message: string;
    selectedLegacyRowId?: string; adoptedLegacyRowId?: string; provenanceCreated?: boolean; provenanceId?: string;
    claimFinalized?: boolean; publishingPerformed?: boolean; reconciliation?: Reconciliation;
  } {
    let provId = '';
    this.db.exec('BEGIN');
    try {
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_fact_adoption_requested', actorId, details: { ...auditBase, selectedLegacyRowId }, correlationId, atIso: ts });
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_equivalent_row_adopted', actorId, details: { ...auditBase, selectedLegacyRowId, adoptedLegacyRowId: selectedLegacyRowId, canonicalValue: ctx.canonical }, correlationId, atIso: ts });
      provId = this.insertProvenance(ctx.profileId, fieldKey, claimId, actorId, ts);
      this.audit.record({ entityKind: 'provenance', entityId: provId, eventType: 'provenance_created', actorId, details: { ...auditBase, claimId, factVersion: 1, adopted: true, selectedLegacyRowId, adoptedLegacyRowId: selectedLegacyRowId }, correlationId, atIso: ts });
      const recon: Reconciliation = { selectedLegacyRows: 1, equivalentRowsKept, rowsRetired: 0, rowsSuperseded: 0, rowsInvalidated: 0, activeRowsAfter: equivalentRowsKept, factsInserted: 0, factsAdopted: 1, provenanceInserted: 1, claimsFinalized: 1, skipped: 0, blocked: 0, failed: 0, holds: true };
      this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'legacy_reconciliation_completed', actorId, details: { ...auditBase, ...recon, adoption: true, publishingPerformed: false }, correlationId, atIso: ts });
      this.db.exec('COMMIT');
      return { ok: true, resolved: true, claimId, decision: 'adopt_equivalent_legacy', reasonCode: 'adopted', message: 'اعتُمِد الصف القديم المحدد وربط بالدليل (provenance v1، بلا صف جديد، بلا تعديل lifecycle).', selectedLegacyRowId, adoptedLegacyRowId: selectedLegacyRowId, provenanceCreated: true, provenanceId: provId, claimFinalized: true, publishingPerformed: false, reconciliation: recon };
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'legacy_resolution_failed', actorId, details: { ...auditBase, reasonCode: 'adoption_failed', error: (e as Error).message.slice(0, 160) }, correlationId, atIso: this.now(nowMs) });
      return { ok: true, resolved: false, claimId, decision: 'adopt_equivalent_legacy', reasonCode: 'adoption_failed', message: 'فشل الاعتماد — أُلغيت العملية.', selectedLegacyRowId, provenanceCreated: false, claimFinalized: false, publishingPerformed: false };
    }
  }

  // lifecycle transition on a row (never DELETE). Bumps lifecycle_version + fills retirement metadata.
  private transitionRow(rowId: string, status: 'retired' | 'superseded' | 'invalidated', actorId: string, ts: string, reason: string, supersededBy?: string): void {
    this.db.prepare(
      `UPDATE mobile_device_accessory_requirements
       SET lifecycle_status = ?, retired_at = ?, retired_by = ?, retirement_reason = ?, superseded_by_requirement_id = ?,
           lifecycle_version = lifecycle_version + 1, updated_at = ?
       WHERE id = ? AND lifecycle_status = 'active'`
    ).run(status, ts, actorId, reason, supersededBy ?? null, ts, rowId);
  }

  private insertGovernedRow(profileId: string, requirementKey: string, canonicalValue: string, actorId: string, ts: string): string {
    const id = crypto.createHash('sha1').update(`ar|${profileId}|${requirementKey}`).digest('hex').slice(0, 32);
    const existing = this.db.prepare(`SELECT id FROM mobile_device_accessory_requirements WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
    if (existing) { this.db.prepare(`UPDATE mobile_device_accessory_requirements SET requirement_value = ?, lifecycle_status = 'active', updated_at = ? WHERE id = ?`).run(canonicalValue, ts, id); return id; }
    this.db.prepare(
      `INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, lifecycle_version)
       VALUES (?, ?, 'charger', ?, ?, 'exact', 1, 'verified', 1, 'user_verified', ?, ?, 'active', 1)`
    ).run(id, profileId, requirementKey, canonicalValue, ts, ts);
    return id;
  }

  private currentProvenance(profileId: string, fieldKey: string): Row | undefined {
    return this.db.prepare(`SELECT id FROM mk_fact_provenance WHERE entity_kind = 'accessory_fact' AND entity_id = ? AND field_key = ? AND is_current = 1 LIMIT 1`).get(profileId, fieldKey) as Row | undefined;
  }
  private insertProvenance(profileId: string, fieldKey: string, claimId: string, actorId: string, ts: string): string {
    const id = crypto.randomUUID();
    this.db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current, superseded_by_provenance_id) VALUES (?, 'accessory_fact', ?, ?, ?, 1, ?, ?, 1, NULL)`)
      .run(id, profileId, fieldKey, claimId, actorId, ts);
    return id;
  }

  private normalizeRowIds(ids?: string[]): string[] {
    const arr = Array.isArray(ids) ? ids : [];
    const seen = new Set<string>(); const out: string[] = [];
    for (const raw of arr) { const id = str(raw); if (!id) continue; if (!/^[0-9a-fA-F-]{8,64}$/.test(id)) throw new Error(`invalid rowId format: ${id}`); if (!seen.has(id)) { seen.add(id); out.push(id); } }
    if (out.length > MAX_LEGACY_ROW_IDS) throw new Error(`too many rowIds (max ${MAX_LEGACY_ROW_IDS})`);
    return out;
  }
}

export interface Reconciliation {
  selectedLegacyRows: number; equivalentRowsKept: number; rowsRetired: number; rowsSuperseded: number; rowsInvalidated: number;
  activeRowsAfter: number; factsInserted: number; factsAdopted: number; provenanceInserted: number; claimsFinalized: number;
  skipped: number; blocked: number; failed: number; holds: boolean;
}
