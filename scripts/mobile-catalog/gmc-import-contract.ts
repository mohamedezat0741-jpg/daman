// GMC — Samsung import CONTRACT + dry-run simulation (PURE). Maps ONLY approved research fields to the real DAMAN
// mobile_device_profiles columns (audited from the live schema); review-only / missing / ambiguous / chipset /
// charging / camera-array / runtime / documented-gap / identity-only records are EXCLUDED. Produces a per-device
// contract with fingerprints + an idempotency key and simulates insert/update/skip against the existing profiles —
// with NO writes. production_db_approved / human_import_approved stay false; this is a preview, not an import.

import crypto from 'node:crypto';
const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');

// canonical display value for a spec: join normalizedValue + unit, strip Unicode bidi/formatting control marks (U+200E/F,
// U+202A-202E, U+2066-2069) that Samsung's RTL pages inject, and collapse whitespace. Two extractions that only differ by
// invisible bidi marks or by whether the unit lives in normalizedValue vs the unit column canonicalize to the SAME string
// — so they are a true duplicate, not a value conflict. This canonicalizes presentation; it never changes the number.
export function canonicalValue(normalizedValue: string, unit: string): string {
  return (String(normalizedValue ?? '') + ' ' + String(unit ?? '')).replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
}

// approved research field -> dedicated mobile_device_profiles column (audited live schema).
export const FIELD_TO_COLUMN: Readonly<Record<string, string>> = Object.freeze({
  battery_mah: 'battery_capacity', display_size_inches: 'display_size', display_type: 'display_type',
  display_resolution: 'display_resolution', display_refresh_rate_hz: 'display_refresh_rate', storage_gb: 'storage_options_json',
  ram_gb: 'ram_options_json', nfc_supported: 'nfc_available', operating_system: 'os', front_camera_mp: 'front_camera_summary',
});
// approved fields with no dedicated column go into raw_specs_json (still approved + evidence-locked, never invented).
export const RAW_SPEC_FIELDS: readonly string[] = Object.freeze(['weight_g', 'connector_type', 'usb_standard', 'bluetooth_version', 'height_mm', 'width_mm', 'thickness_mm', 'fold_type', 'main_display_size_inches', 'cover_display_size_inches', 'folded_height_mm', 'folded_width_mm', 'folded_thickness_mm', 'unfolded_height_mm', 'unfolded_width_mm', 'unfolded_thickness_mm', 'folded_weight_g']);
// fields that must NEVER be imported (not approved / ambiguous / marketing).
export const NEVER_IMPORT_FIELDS: readonly string[] = Object.freeze(['chipset', 'device_maximum_charging_wattage', 'charging_wattage_candidate', 'rear_camera_array', 'update_policy']);

export interface ApprovedField { fieldKey: string; normalizedValue: string; unit: string; fieldValueHash: string }
export interface ImportContract {
  sourceDeviceId: string; commercialModel: string; family: string; network: string; region: string;
  targetDeviceModelId: string; approvedFieldCount: number; mappedColumns: Array<{ column: string; fieldKey: string; value: string }>;
  rawSpecFields: Array<{ fieldKey: string; value: string }>; excludedFields: string[];
  fieldConflicts: Array<{ fieldKey: string; values: string[]; hashCount: number }>; sourceDatasetFingerprint: string;
  deviceFingerprint: string; idempotencyKey: string; blockers: string[];
}

export function targetDeviceModelId(brand: string, family: string): string {
  return `${String(brand).toLowerCase()}-${String(family).toLowerCase()}`;
}

export function buildImportContract(device: { sourceDeviceId: string; brand: string; commercialModel: string; family: string; network: string; region: string }, approved: readonly ApprovedField[], sourceDatasetFingerprint: string): ImportContract {
  const mappedColumns: ImportContract['mappedColumns'] = []; const rawSpecFields: ImportContract['rawSpecFields'] = []; const excludedFields: string[] = [];
  const fieldConflicts: ImportContract['fieldConflicts'] = [];
  // group approvals by fieldKey first. Overlapping waves can approve the SAME (device, field) more than once: identical
  // fieldValueHash => a true duplicate (collapse to one, no conflict); differing hashes => a preserved field-level
  // value conflict — never last-write-wins, so the field is EXCLUDED from import and recorded as a conflict.
  const byField = new Map<string, ApprovedField[]>();
  for (const a of approved) { const arr = byField.get(a.fieldKey) ?? []; arr.push(a); byField.set(a.fieldKey, arr); }
  for (const [fieldKey, list] of byField) {
    if (NEVER_IMPORT_FIELDS.includes(fieldKey)) { excludedFields.push(fieldKey); continue; }
    // compare on the CANONICAL value (bidi-stripped, unit-normalized), not the raw hash: differing canonical values are a
    // genuine preserved conflict (excluded, never LWW); identical canonical values collapse to one clean write.
    const distinct = [...new Set(list.map((x) => canonicalValue(x.normalizedValue, x.unit)))];
    if (distinct.length > 1) { fieldConflicts.push({ fieldKey, values: distinct, hashCount: distinct.length }); excludedFields.push(fieldKey); continue; }
    const value = distinct[0];   // canonicalized duplicates collapse to a single clean value
    if (FIELD_TO_COLUMN[fieldKey]) mappedColumns.push({ column: FIELD_TO_COLUMN[fieldKey], fieldKey, value });
    else if (RAW_SPEC_FIELDS.includes(fieldKey)) rawSpecFields.push({ fieldKey, value });
    else excludedFields.push(fieldKey);   // unknown -> excluded (never guessed into a column)
  }
  const target = targetDeviceModelId(device.brand, device.family);
  // deterministic device fingerprint over ONLY the importable fields that survive (column|value), order-independent — so
  // the idempotency key reflects exactly what a real import would write (excluded/conflicting fields don't perturb it).
  const importable = [...mappedColumns.map((m) => 'col:' + m.column + '=' + m.value), ...rawSpecFields.map((r) => 'raw:' + r.fieldKey + '=' + r.value)];
  const deviceFingerprint = sha(importable.sort().join('|'));
  const idempotencyKey = sha([target, deviceFingerprint, sourceDatasetFingerprint].join('|'));
  const blockers: string[] = [];
  if (mappedColumns.length === 0 && rawSpecFields.length === 0) blockers.push('no_importable_field');
  return { sourceDeviceId: device.sourceDeviceId, commercialModel: device.commercialModel, family: device.family, network: device.network, region: device.region, targetDeviceModelId: target, approvedFieldCount: approved.length, mappedColumns, rawSpecFields, excludedFields, fieldConflicts, sourceDatasetFingerprint, deviceFingerprint, idempotencyKey, blockers };
}

export type ImportAction = 'insert' | 'update' | 'skip_idempotent' | 'blocked';
export function simulateImport(contract: ImportContract, existing: { deviceModelIds: ReadonlySet<string>; fingerprintByModelId: ReadonlyMap<string, string> }): { action: ImportAction; idempotent: boolean; staleFingerprint: boolean; collision: boolean; reason: string } {
  if (contract.blockers.length > 0) return { action: 'blocked', idempotent: false, staleFingerprint: false, collision: false, reason: contract.blockers.join(';') };
  const exists = existing.deviceModelIds.has(contract.targetDeviceModelId);
  if (!exists) return { action: 'insert', idempotent: false, staleFingerprint: false, collision: false, reason: 'new_device_model_id' };
  const priorFp = existing.fingerprintByModelId.get(contract.targetDeviceModelId);
  if (priorFp === contract.deviceFingerprint) return { action: 'skip_idempotent', idempotent: true, staleFingerprint: false, collision: true, reason: 'same_fingerprint_already_present' };
  return { action: 'update', idempotent: false, staleFingerprint: priorFp != null && priorFp !== contract.deviceFingerprint, collision: true, reason: 'existing_model_id_different_fingerprint' };
}
