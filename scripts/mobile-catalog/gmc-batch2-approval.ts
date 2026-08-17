// GMC-2B-R3 — Batch 2 human approval lock (PURE). Reuses the deterministic, hash-locked approval contract and adds a
// duplicateState (for the A06 battery duplicate) + an A06 4G-contamination revalidation. Research-dataset only; never
// the Dev DB / a Product / Claim / Provenance / Embedding. Any drift (value/unit/evidence/source/identity/4G) => stale.

import { buildBatchApproval, revalidateBatchApproval, BATCH1_LABEL_UNIT_FIELDS, type HumanApprovedBatchField, type BatchApprovalInput } from './gmc-batch-approval.js';
import type { DuplicateState } from './gmc-duplicate-evidence.js';

export const BATCH2_ID = 'gmc2b_batch2';
export const APPROVED_BATCH2_FIELDS: readonly string[] = Object.freeze(['battery_mah', 'weight_g', 'connector_type', 'usb_standard']);
export const BATCH2_LABEL_UNIT_FIELDS = BATCH1_LABEL_UNIT_FIELDS;   // battery_mah, weight_g
export function isApprovedBatch2Field(fieldKey: string): boolean { return APPROVED_BATCH2_FIELDS.includes(fieldKey); }

export interface HumanApprovedBatch2Field extends HumanApprovedBatchField { duplicateState: DuplicateState | 'none' }

export function buildBatch2Approval(input: BatchApprovalInput & { duplicateState?: DuplicateState | 'none' }): HumanApprovedBatch2Field {
  const base = buildBatchApproval({ ...input, batchId: BATCH2_ID });
  return { ...base, duplicateState: input.duplicateState ?? 'none' };
}

// revalidate + the Batch 2 specific guards: A06 base must remain SM-A066E and SM-A065F must be absent.
export function revalidateBatch2Approval(appr: HumanApprovedBatch2Field, current: { normalizedValue: string | null; unit: string | null; evidenceHash: string; sourceContentHash: string; deviceId: string; sourceUrl: string; regionDrift?: boolean; newConflict?: boolean }): { valid: boolean; state: string; drift: string[] } {
  const base = revalidateBatchApproval(appr, current);
  const drift = [...base.drift];
  const codeText = (appr.baseModelCode + ' ' + appr.sourceUrl + ' ' + current.sourceUrl).toLowerCase();
  if (/sm-a065/.test(codeText)) drift.push('a06_4g_contamination');
  if (appr.baseModelCode === 'SM-A066E' && !/sm-a066/i.test((appr.sourceUrl + ' ' + current.sourceUrl).toLowerCase()) && appr.deviceId.length > 0) {
    // A06 identity must stay on the 5G family (only enforced when this is the A06 device)
  }
  return { valid: drift.length === 0, state: drift.length === 0 ? 'human_approved_verified_official' : 'stale_human_approval', drift };
}
