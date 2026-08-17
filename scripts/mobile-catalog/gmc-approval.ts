// GMC-1-R3 — human field approval + evidence lock (PURE). Records a human governance decision INTO THE RESEARCH
// dataset only (never the Dev DB, never a Claim/Provenance/Embedding). Approvals are deterministic and hash-locked;
// a later drift in the value, the evidence, or the source content invalidates the approval (stale_human_approval).
// battery_mah / weight_g are approved ONLY when the unit is provably bound to the value from the official field label.

import crypto from 'node:crypto';

const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');

// the CLOSED human-approved A55 field allowlist (from the R3 governance decision). chipset and charging are excluded.
export const APPROVED_A55_FIELDS: readonly string[] = Object.freeze([
  'brand', 'manufacturer', 'commercial_name', 'canonical_model_name', 'model_code', 'regional_sku',
  'display_size_inches', 'display_type', 'display_resolution', 'display_refresh_rate_hz',
  'ram_gb', 'storage_gb', 'expandable_storage',
  'connector_type', 'usb_standard', 'bluetooth_version', 'wifi_standard', 'nfc_supported', 'sim_configuration',
  'operating_system', 'height_mm', 'width_mm', 'thickness_mm', 'front_camera_mp', 'video_resolution',
]);
// approved ONLY if the unit is deterministically bound from the label
export const APPROVED_A55_LABEL_UNIT_FIELDS: readonly string[] = Object.freeze(['battery_mah', 'weight_g']);
// explicitly NOT approved as verified_official
export const NOT_APPROVED_A55_FIELDS: readonly string[] = Object.freeze(['chipset', 'device_maximum_charging_wattage']);

export function isApprovedA55Field(fieldKey: string): boolean {
  return APPROVED_A55_FIELDS.includes(fieldKey) || APPROVED_A55_LABEL_UNIT_FIELDS.includes(fieldKey);
}

// prove the unit is bound to a bare numeric value FROM the official label (e.g. label "Weight (g)" + value "213").
export interface LabelUnitBinding { bound: boolean; unit: string | null; normalizedValue: string | null; unitSource: string; method: string; reason: string | null }
export function bindUnitFromLabel(label: string, value: string, expectedUnit: string, unitTokensInLabel: readonly string[]): LabelUnitBinding {
  const l = String(label ?? ''); const v = String(value ?? '').trim();
  const num = v.match(/^-?\d+(?:\.\d+)?$/);   // the value cell must be a BARE number (unit not in the value, no extra text)
  // ASCII unit tokens use word-boundary matching; non-ASCII (e.g. Arabic "مللي أمبير", "جم") use a plain substring
  // test since \b does not delimit non-Latin script.
  const labelHasUnit = unitTokensInLabel.some((t) => /[^\x00-\x7F]/.test(t) ? l.includes(t) : new RegExp(`\\(${t}\\b|\\b${t}\\b`, 'i').test(l));
  if (!num) return { bound: false, unit: null, normalizedValue: null, unitSource: 'field_label', method: 'deterministic_label_value_pair', reason: 'value_not_bare_numeric' };
  if (!labelHasUnit) return { bound: false, unit: null, normalizedValue: null, unitSource: 'field_label', method: 'deterministic_label_value_pair', reason: 'unit_not_in_label' };
  return { bound: true, unit: expectedUnit, normalizedValue: num[0], unitSource: 'field_label', method: 'deterministic_label_value_pair', reason: null };
}

export interface HumanApprovedFieldEvidence {
  approvalId: string; deviceId: string; variantId: string; fieldKey: string; rawLabel: string; rawValue: string;
  normalizedValue: string | null; unit: string | null; unitSource: string; sourceId: string; evidenceId: string;
  sourceUrl: string; pageRole: string; sectionLabel: string; domLocation: string; sourceContentHash: string;
  evidenceHash: string; fieldValueHash: string; approvalState: string; productionDbApproved: false; warnings: string[];
}

export function buildApproval(input: { deviceId: string; variantId?: string; fieldKey: string; rawLabel: string; rawValue: string; normalizedValue: string | null; unit: string | null; unitSource: string; sourceId: string; evidenceId: string; sourceUrl: string; pageRole: string; sectionLabel: string; domLocation: string; sourceContentHash: string; warnings?: string[] }): HumanApprovedFieldEvidence {
  const evidenceHash = sha([input.sourceUrl, input.rawLabel, input.rawValue, input.domLocation].join('|'));
  const fieldValueHash = sha([input.deviceId, input.fieldKey, input.normalizedValue ?? input.rawValue, input.unit ?? ''].join('|'));
  const approvalId = 'appr_' + sha([input.deviceId, input.fieldKey, input.normalizedValue ?? input.rawValue, input.unit ?? '', evidenceHash, input.sourceContentHash].join('|')).slice(0, 16);
  return {
    approvalId, deviceId: input.deviceId, variantId: input.variantId ?? '', fieldKey: input.fieldKey, rawLabel: input.rawLabel,
    rawValue: input.rawValue, normalizedValue: input.normalizedValue, unit: input.unit, unitSource: input.unitSource,
    sourceId: input.sourceId, evidenceId: input.evidenceId, sourceUrl: input.sourceUrl, pageRole: input.pageRole,
    sectionLabel: input.sectionLabel, domLocation: input.domLocation, sourceContentHash: input.sourceContentHash,
    evidenceHash, fieldValueHash, approvalState: 'human_approved_verified_official', productionDbApproved: false, warnings: input.warnings ?? [],
  };
}

// re-validate an approval against fresh capture data: any drift invalidates it (never silently reuse a stale approval).
export function validateApprovalIntegrity(appr: HumanApprovedFieldEvidence, current: { normalizedValue: string | null; unit: string | null; evidenceHash: string; sourceContentHash: string; deviceId: string }): { valid: boolean; state: string; drift: string[] } {
  const drift: string[] = [];
  if ((current.normalizedValue ?? '') !== (appr.normalizedValue ?? '')) drift.push('value_drift');
  if ((current.unit ?? '') !== (appr.unit ?? '')) drift.push('unit_drift');
  if (current.evidenceHash !== appr.evidenceHash) drift.push('evidence_hash_drift');
  if (current.sourceContentHash !== appr.sourceContentHash) drift.push('source_content_hash_drift');
  if (current.deviceId !== appr.deviceId) drift.push('device_identity_drift');
  return { valid: drift.length === 0, state: drift.length === 0 ? 'human_approved_verified_official' : 'stale_human_approval', drift };
}
