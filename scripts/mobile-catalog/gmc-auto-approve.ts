// GMC WAVE — automatic SAFE research approval eligibility (PURE). Only a closed set of deterministic fields may be
// auto-approved (research-dataset only, production_db_approved=false), and only when the value is present, unambiguous,
// and evidence-backed. chipset (unlabeled), charging wattage (implicit), rear-camera arrays, runtime "Up to N", update
// policy, body material, and any inferred value are NEVER auto-approved — they stay review-only.

export const AUTO_APPROVE_FIELDS: readonly string[] = Object.freeze([
  'battery_mah', 'weight_g', 'connector_type', 'usb_standard', 'display_size_inches', 'display_type', 'display_resolution',
  'display_refresh_rate_hz', 'storage_gb', 'ram_gb', 'height_mm', 'width_mm', 'thickness_mm', 'front_camera_mp',
  'bluetooth_version', 'nfc_supported', 'operating_system',
]);

export const NEVER_AUTO_APPROVE_FIELDS: readonly string[] = Object.freeze([
  'chipset', 'device_maximum_charging_wattage', 'charging_wattage_candidate', 'rear_camera_array', 'update_policy', 'body_material',
]);

export interface AutoApproveInput { fieldKey: string; normalizedValue: string | null; confidenceState: string; hasConflict?: boolean }

// a field is auto-approvable only if it is in the safe set, has a concrete normalized value, is not flagged ambiguous/
// review, and has no conflict. Anything else is review-only (never fabricated, never auto-promoted).
export function isAutoApprovable(input: AutoApproveInput): boolean {
  if (!AUTO_APPROVE_FIELDS.includes(input.fieldKey)) return false;
  if (input.normalizedValue == null || String(input.normalizedValue).trim() === '') return false;
  if (input.hasConflict) return false;
  const c = String(input.confidenceState ?? '').toLowerCase();
  if (/ambiguous|review_|candidate|stale|conflict|runtime/.test(c)) return false;
  return true;
}

export function classifyApprovalRoute(input: AutoApproveInput): 'auto_approved' | 'review_only' {
  return isAutoApprovable(input) ? 'auto_approved' : 'review_only';
}
