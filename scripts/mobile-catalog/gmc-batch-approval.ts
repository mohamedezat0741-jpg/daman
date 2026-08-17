// GMC-2A-R3 — Batch 1 human approval lock (PURE). Applies the human governance decision INTO the research dataset
// ONLY (never the Dev DB / a Product / Claim / Provenance / Embedding). Approvals are deterministic + hash-locked; a
// later drift in the value, evidence, source content, or identity invalidates the approval (stale_human_approval).
// The A16 "Up to 15" row is NEVER promoted to a field — it stays review-only with a null semantic subject + unit.

import crypto from 'node:crypto';
const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');

// the CLOSED human-approved Batch 1 field set (from the R3 governance decision).
export const APPROVED_BATCH1_FIELDS: readonly string[] = Object.freeze(['battery_mah', 'weight_g', 'connector_type', 'usb_standard']);
// approved ONLY when the unit is deterministically bound from the official field label.
export const BATCH1_LABEL_UNIT_FIELDS: readonly string[] = Object.freeze(['battery_mah', 'weight_g']);
export function isApprovedBatch1Field(fieldKey: string): boolean { return APPROVED_BATCH1_FIELDS.includes(fieldKey); }

// the exact, frozen decision for the A16 "Up to 15" ambiguous row — kept review-only, promoted to no field.
export const A16_AMBIGUOUS_DECISION = Object.freeze({
  confidenceState: 'ambiguous', productionEligible: false, answerEligible: false, humanReviewRequired: true,
  semanticSubject: null, unit: null, recommendation: 'keep_review_only', reason: 'missing_semantic_subject_or_unit',
});
// an ambiguous battery row is one whose value does not state a mAh capacity (e.g. a runtime "Up to 15").
export function isAmbiguousBatteryRow(fieldKey: string, rawValue: string): boolean {
  return fieldKey === 'battery_mah' && !/\bmah\b|مللي أمبير/i.test(String(rawValue ?? '')) && !/^\d{3,5}$/.test(String(rawValue ?? '').trim());
}

export interface HumanApprovedBatchField {
  approvalId: string; batchId: string; deviceId: string; variantId: string; baseModelCode: string; fieldKey: string;
  rawLabel: string; rawValue: string; normalizedValue: string | null; unit: string | null; unitSource: string;
  normalizationMethod: string; sourceId: string; evidenceId: string; sourceUrl: string; pageRole: string;
  sectionLabel: string; domLocation: string; sourceContentHash: string; evidenceHash: string; fieldValueHash: string;
  approvalState: string; approvalScope: 'research_dataset_only'; productionDbApproved: false; warnings: string[];
}

export interface BatchApprovalInput {
  batchId: string; deviceId: string; variantId: string; baseModelCode: string; fieldKey: string; rawLabel: string;
  rawValue: string; normalizedValue: string | null; unit: string | null; unitSource: string; normalizationMethod: string;
  sourceId: string; evidenceId: string; sourceUrl: string; pageRole: string; sectionLabel: string; domLocation: string;
  sourceContentHash: string; evidenceHash: string; warnings?: string[];
}

export function buildBatchApproval(input: BatchApprovalInput): HumanApprovedBatchField {
  const fieldValueHash = sha([input.deviceId, input.variantId, input.fieldKey, input.normalizedValue ?? input.rawValue, input.unit ?? ''].join('|'));
  // approvalId is deterministic from device identity + field + normalized value + unit + evidence hash + source content
  // hash — no timestamp, no random UUID.
  const approvalId = 'appr_' + sha([input.deviceId, input.baseModelCode, input.fieldKey, input.normalizedValue ?? input.rawValue, input.unit ?? '', input.evidenceHash, input.sourceContentHash].join('|')).slice(0, 16);
  return {
    approvalId, batchId: input.batchId, deviceId: input.deviceId, variantId: input.variantId, baseModelCode: input.baseModelCode,
    fieldKey: input.fieldKey, rawLabel: input.rawLabel, rawValue: input.rawValue, normalizedValue: input.normalizedValue,
    unit: input.unit, unitSource: input.unitSource, normalizationMethod: input.normalizationMethod, sourceId: input.sourceId,
    evidenceId: input.evidenceId, sourceUrl: input.sourceUrl, pageRole: input.pageRole, sectionLabel: input.sectionLabel,
    domLocation: input.domLocation, sourceContentHash: input.sourceContentHash, evidenceHash: input.evidenceHash, fieldValueHash,
    approvalState: 'human_approved_verified_official', approvalScope: 'research_dataset_only', productionDbApproved: false,
    warnings: input.warnings ?? [],
  };
}

const VALID_UNITS = new Set(['mah', 'g', null as unknown as string, '']);
// PHASE D — revalidate an approval against fresh capture data before locking. Any drift => stale (never auto re-approve).
export function revalidateBatchApproval(appr: HumanApprovedBatchField, current: { normalizedValue: string | null; unit: string | null; evidenceHash: string; sourceContentHash: string; deviceId: string; sourceUrl: string; regionDrift?: boolean; newConflict?: boolean }): { valid: boolean; state: string; drift: string[] } {
  const drift: string[] = [];
  if ((current.normalizedValue ?? '') !== (appr.normalizedValue ?? '')) drift.push('value_drift');
  if ((current.unit ?? '') !== (appr.unit ?? '')) drift.push('unit_drift');
  if (current.evidenceHash !== appr.evidenceHash) drift.push('evidence_hash_drift');
  if (current.sourceContentHash !== appr.sourceContentHash) drift.push('source_content_hash_drift');
  if (current.deviceId !== appr.deviceId) drift.push('device_identity_drift');
  if (current.sourceUrl !== appr.sourceUrl) drift.push('source_url_drift');
  if (current.regionDrift) drift.push('regional_identity_drift');
  if (current.newConflict) drift.push('new_official_conflict');
  if (!isApprovedBatch1Field(appr.fieldKey)) drift.push('unknown_field_key');
  if (BATCH1_LABEL_UNIT_FIELDS.includes(appr.fieldKey) && !VALID_UNITS.has((appr.unit ?? '').toLowerCase())) drift.push('invalid_unit');
  return { valid: drift.length === 0, state: drift.length === 0 ? 'human_approved_verified_official' : 'stale_human_approval', drift };
}
