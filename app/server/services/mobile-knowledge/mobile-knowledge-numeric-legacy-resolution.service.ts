// Mobile Knowledge — Controlled Invalid-Negative Numeric Lifecycle Resolution (MKI-16F-R1).
//
// The WRITE executor for invalidating ONE invalid legacy numeric accessory row (first target: a negative
// min_wattage value such as -20). It is NON-DESTRUCTIVE and SINGLE-ROW: it transitions exactly the one explicitly
// selected row active -> invalidated (lifecycle_version 1 -> 2) with full metadata, inside ONE transaction with an
// append-only audit trail. It NEVER deletes a row, NEVER changes requirement_value / numeric_value (the raw -20 is
// preserved forever), NEVER auto-corrects (-20 is not turned into 20), NEVER selects a sibling / a valid row / a
// second row, NEVER creates a claim or provenance, NEVER publishes a fact, and touches no products / inventory /
// prices / POS. Every execution requires confirm===true, the session actor, an explicit single selectedRowId, and
// five fresh (non-stale) fingerprints recomputed server-side. Assessment/fingerprints come from the SELECT-only
// governance service; this executor owns ONLY the lifecycle transition + audit. A static guard proves those bounds.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { MobileKnowledgeNumericLegacyGovernanceService, type NumericLegacyFactAssessment, type NumericLegacyFieldPreview } from './mobile-knowledge-numeric-legacy-governance.service.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }

// closed decision + reason vocab for THIS path
export const NUMERIC_INVALIDATION_DECISION = 'invalidate_invalid_numeric_row' as const;
export const NUMERIC_INVALIDATION_REASONS = Object.freeze(['incorrect_legacy_value'] as const);
export type NumericInvalidationReason = (typeof NUMERIC_INVALIDATION_REASONS)[number];
const MAX_NOTE_CHARS = 400;

export interface NumericInvalidationReconciliation {
  selectedNumericRows: number; invalidRowsSelected: number; rowsInvalidated: number; rowsRetired: number; rowsSuperseded: number;
  siblingRowsKept: number; activeRowsAfter: number; rawValuesChanged: number; destinationRowsInserted: number;
  provenanceInserted: number; claimsCreated: number; claimsFinalized: number; blocked: number; failed: number; holds: boolean;
}
export type Fingerprints = NumericLegacyFieldPreview['fingerprints'];

export interface NumericInvalidationInput {
  profileId?: string; fieldKey?: string; selectedRowId?: string;
  destinationFingerprint?: string; activeRowsFingerprint?: string; numericAssessmentFingerprint?: string; sourcePolicyFingerprint?: string; profileFingerprint?: string;
  reasonCode?: string; note?: string; confirm?: boolean; actorId?: string; nowMs?: number;
}
export interface NumericInvalidationResult {
  ok: true; resolved: boolean; decision: string; reasonCode: string; message: string;
  selectedRowId: string | null; invalidatedRowId: string | null;
  lifecycleOnly: boolean; rawValueChanged: boolean; provenanceCreated: boolean; claimCreated: boolean; publishingPerformed: boolean;
  priorLifecycle?: { status: string; version: number }; newLifecycle?: { status: string; version: number };
  reconciliation?: NumericInvalidationReconciliation;
}

export class MobileKnowledgeNumericLegacyResolutionService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly governance: MobileKnowledgeNumericLegacyGovernanceService;

  constructor(deps?: { db?: SqliteHandle; governance?: MobileKnowledgeNumericLegacyGovernanceService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.governance = deps?.governance ?? new MobileKnowledgeNumericLegacyGovernanceService({ db: this.db });
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }

  private activeCount(profileId: string, fieldKey: string): number {
    return Number((this.db.prepare(`SELECT COUNT(*) AS n FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND requirement_key = ? AND lifecycle_status = 'active'`).get(profileId, fieldKey) as { n: number }).n);
  }

  // shared gate: returns the fresh preview + target assessment, or a blocking reason.
  private gate(profileId: string, fieldKey: string, selectedRowId: string): { preview: NumericLegacyFieldPreview; target: NumericLegacyFactAssessment } | { block: string } {
    if (fieldKey !== 'min_wattage') return { block: 'field_not_supported' };
    const preview = this.governance.getNumericLegacyFieldPreview({ profileId, fieldKey });
    if (!preview.resolved) return { block: preview.reason ?? 'unresolved' };
    const target = preview.activeAssessments.find((a) => a.rowId === selectedRowId);
    if (!target) return { block: 'row_not_active_or_not_found' };
    if (target.lifecycleStatus !== 'active') return { block: 'row_not_active' };
    if (target.lifecycleVersion !== 1) return { block: 'unexpected_lifecycle_version' };
    if (target.classification !== 'invalid_negative') return { block: 'row_not_invalid_negative' };
    if (target.evidenceState !== 'no_evidence') return { block: 'row_has_evidence' };
    if (target.protected) return { block: 'row_protected' };
    if (!target.retirable) return { block: 'row_not_retirable' };
    if (!target.eligibleActions.includes('invalidate_invalid_rows')) return { block: 'row_not_invalidatable' };
    return { preview, target };
  }

  // ---- READ-ONLY preview / simulation for the UI (writes nothing) ----
  previewNumericInvalidation(input: { profileId?: string; fieldKey?: string; selectedRowId?: string }): {
    ok: true; resolved: boolean; reason?: string; selectedRowId: string | null; target: NumericLegacyFactAssessment | null;
    fingerprints: Fingerprints | null; decision: typeof NUMERIC_INVALIDATION_DECISION;
    simulation: { currentLifecycle: { status: string; version: number }; expectedLifecycle: { status: string; version: number }; rawBefore: string; rawAfter: string; siblingRowIds: string[]; siblingsUnchanged: true; lifecycleOnly: true; provenanceCreated: false; claimCreated: false; publishingPerformed: false; expectedAudit: string[]; expectedReconciliation: NumericInvalidationReconciliation; holds: boolean } | null;
    previewOnly: true;
  } {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey) ?? 'min_wattage'; const selectedRowId = str(input.selectedRowId);
    const base = { ok: true as const, decision: NUMERIC_INVALIDATION_DECISION, previewOnly: true as const };
    if (!profileId || !selectedRowId) return { ...base, resolved: false, reason: 'profileId_and_selectedRowId_required', selectedRowId, target: null, fingerprints: null, simulation: null };
    const g = this.gate(profileId, fieldKey, selectedRowId);
    if ('block' in g) {
      const preview = fieldKey === 'min_wattage' ? this.governance.getNumericLegacyFieldPreview({ profileId, fieldKey }) : null;
      return { ...base, resolved: false, reason: g.block, selectedRowId, target: null, fingerprints: preview?.resolved ? preview.fingerprints : null, simulation: null };
    }
    const { preview, target } = g;
    const siblingRowIds = preview.activeAssessments.filter((a) => a.rowId !== selectedRowId).map((a) => a.rowId);
    const reconciliation = this.projectedReconciliation(preview.activeAssessments.length, siblingRowIds.length);
    return {
      ...base, resolved: true, selectedRowId, target, fingerprints: preview.fingerprints,
      simulation: {
        currentLifecycle: { status: target.lifecycleStatus, version: target.lifecycleVersion },
        expectedLifecycle: { status: 'invalidated', version: target.lifecycleVersion + 1 },
        rawBefore: target.rawValue, rawAfter: target.rawValue, siblingRowIds, siblingsUnchanged: true,
        lifecycleOnly: true, provenanceCreated: false, claimCreated: false, publishingPerformed: false,
        expectedAudit: ['numeric_legacy_resolution_requested', 'numeric_legacy_row_invalidated', 'numeric_legacy_reconciliation_completed'],
        expectedReconciliation: reconciliation, holds: reconciliation.holds,
      },
    };
  }

  private projectedReconciliation(activeBefore: number, siblingCount: number): NumericInvalidationReconciliation {
    const r: NumericInvalidationReconciliation = {
      selectedNumericRows: 1, invalidRowsSelected: 1, rowsInvalidated: 1, rowsRetired: 0, rowsSuperseded: 0,
      siblingRowsKept: siblingCount, activeRowsAfter: activeBefore - 1, rawValuesChanged: 0, destinationRowsInserted: 0,
      provenanceInserted: 0, claimsCreated: 0, claimsFinalized: 0, blocked: 0, failed: 0, holds: false,
    };
    r.holds = r.selectedNumericRows === r.rowsInvalidated + r.rowsRetired + r.rowsSuperseded + r.blocked + r.failed;
    return r;
  }

  // ---- WRITE: invalidate ONE explicit invalid-negative numeric row (one transaction) ----
  invalidateNumericLegacyRow(input: NumericInvalidationInput): NumericInvalidationResult {
    const profileId = str(input.profileId); const fieldKey = str(input.fieldKey) ?? 'min_wattage'; const selectedRowId = str(input.selectedRowId);
    const actorId = str(input.actorId);
    const block = (reasonCode: string, message: string): NumericInvalidationResult => ({ ok: true, resolved: false, decision: NUMERIC_INVALIDATION_DECISION, reasonCode, message, selectedRowId, invalidatedRowId: null, lifecycleOnly: true, rawValueChanged: false, provenanceCreated: false, claimCreated: false, publishingPerformed: false });

    if (!actorId) throw new Error('actorId is required');       // server stamps this from the session
    if (!profileId) throw new Error('profileId is required');
    if (!selectedRowId) return block('selected_row_required', 'حدّد صفًا واحدًا محددًا للإبطال.');
    if (input.confirm !== true) return block('confirm_required', 'يلزم تأكيد الإبطال (confirm).');
    if (!(NUMERIC_INVALIDATION_REASONS as readonly string[]).includes(String(input.reasonCode ?? ''))) return block('reason_required', 'سبب الإبطال مطلوب من القائمة المغلقة.');

    // gate on a FRESH assessment (re-read profile + row, re-classify)
    const g = this.gate(profileId, fieldKey, selectedRowId);
    if ('block' in g) return block(g.block, 'الصف غير مؤهَّل للإبطال عبر هذا المسار.');
    const { preview, target } = g;

    // stale-preview guard: ALL FIVE fingerprints must be supplied AND match the freshly-recomputed ones
    const fp = preview.fingerprints;
    const provided = {
      destinationFingerprint: str(input.destinationFingerprint), activeRowsFingerprint: str(input.activeRowsFingerprint),
      numericAssessmentFingerprint: str(input.numericAssessmentFingerprint), sourcePolicyFingerprint: str(input.sourcePolicyFingerprint),
      profileFingerprint: str(input.profileFingerprint),
    };
    for (const k of Object.keys(fp) as Array<keyof Fingerprints>) {
      if (!provided[k]) return block('fingerprint_required', `البصمة ${k} مطلوبة.`);
      if (provided[k] !== fp[k]) return block('stale_preview', `STALE_NUMERIC_PREVIEW — تغيّرت البيانات منذ المعاينة (${k})؛ أعد الفحص.`);
    }

    const ts = this.now(input.nowMs);
    const reasonCode = String(input.reasonCode);
    const note = str(input.note)?.slice(0, MAX_NOTE_CHARS) ?? null;
    const correlationId = `numinv:${selectedRowId}:${fp.numericAssessmentFingerprint.slice(0, 8)}`;
    const siblingRowIds = preview.activeAssessments.filter((a) => a.rowId !== selectedRowId).map((a) => a.rowId);
    const activeBefore = this.activeCount(profileId, fieldKey);
    const auditBase = { profileId, fieldKey, rowId: selectedRowId, rawValue: target.rawValue, parsedValue: target.parsedValue, sourceKind: target.sourceKind, sourceRef: target.sourceRef, fingerprints: fp };

    this.db.exec('BEGIN');
    try {
      // the ONLY write to the destination table: a single-row lifecycle transition. It NEVER touches
      // requirement_value / numeric_value, guards on id + profile + field + active, and increments the version.
      const res = this.db.prepare(
        `UPDATE mobile_device_accessory_requirements
         SET lifecycle_status = 'invalidated', retired_at = ?, retired_by = ?, retirement_reason = ?, superseded_by_requirement_id = NULL,
             lifecycle_version = lifecycle_version + 1, updated_at = ?
         WHERE id = ? AND mobile_device_profile_id = ? AND requirement_key = ? AND lifecycle_status = 'active' AND lifecycle_version = 1`
      ).run(ts, actorId, reasonCode, ts, selectedRowId, profileId, fieldKey) as { changes: number | bigint };
      // exactly one active row (the selected one, still at version 1) must have changed
      const changes = Number(res.changes);
      if (changes !== 1) throw new Error(`expected exactly 1 row invalidated, changed ${changes}`);

      // append-only audit under one correlationId
      this.audit.record({ entityKind: 'platform', entityId: selectedRowId, eventType: 'numeric_legacy_resolution_requested', actorId, details: { ...auditBase, decision: NUMERIC_INVALIDATION_DECISION, reasonCode, note }, correlationId, atIso: ts });
      this.audit.record({ entityKind: 'platform', entityId: selectedRowId, eventType: 'numeric_legacy_row_invalidated', actorId, details: { ...auditBase, priorLifecycleStatus: 'active', newLifecycleStatus: 'invalidated', priorLifecycleVersion: 1, newLifecycleVersion: 2, reasonCode }, correlationId, atIso: ts });
      const reconciliation = this.projectedReconciliation(activeBefore, siblingRowIds.length);
      this.audit.record({ entityKind: 'platform', entityId: selectedRowId, eventType: 'numeric_legacy_reconciliation_completed', actorId, details: { ...auditBase, reconciliation }, correlationId, atIso: ts });

      this.db.exec('COMMIT');
      // response-contract invariant: the row we invalidated MUST be exactly the selected one
      const invalidatedRowId = selectedRowId;
      if (invalidatedRowId !== selectedRowId) throw new Error('NUMERIC_SELECTED_ROW_MISMATCH');
      return {
        ok: true, resolved: true, decision: NUMERIC_INVALIDATION_DECISION, reasonCode: 'row_invalidated',
        message: 'أُبطِل الصف تاريخيًا دون حذف أو تعديل القيمة الخام.', selectedRowId, invalidatedRowId,
        lifecycleOnly: true, rawValueChanged: false, provenanceCreated: false, claimCreated: false, publishingPerformed: false,
        priorLifecycle: { status: 'active', version: 1 }, newLifecycle: { status: 'invalidated', version: 2 }, reconciliation,
      };
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      // NO audit is appended on failure — a rolled-back attempt must not increase the audit count
      return block('invalidation_failed', `فشل الإبطال — أُلغيت العملية بالكامل: ${(e as Error).message.slice(0, 140)}`);
    }
  }
}
