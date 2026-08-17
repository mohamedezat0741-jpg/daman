// Mobile Knowledge — Canonical Publishable Field Registry (MKI-16A). PURE code contract — no DB, no network.
//
// THE single source of truth for what an extracted claim may ever publish and HOW. The extractor (Ollama, from
// 16B) only ever emits a field_key; the table/column/SQL target is decided HERE by code — the model can never
// choose a write target. A field_key absent from this registry is permanently UNPUBLISHABLE: reviewers can only
// reject it or leave it pending; approval paths (16C) must consult isPublishableField() and hard-stop otherwise.
// The registry is frozen at module load; changing it is a reviewed code change, never runtime data.

export type PublishEntityKind = 'device_profile' | 'accessory_fact';
export type PublisherId = 'device_profile_writer' | 'mki9d_accessory_importer';
export type FieldValueType = 'number' | 'text' | 'enum' | 'boolean';

export interface NormalizedFieldValue { value: string; unit?: string }

export interface PublishableFieldSpec {
  fieldKey: string;
  entityKind: PublishEntityKind;
  publisher: PublisherId;                    // the ONLY approved writing service for this field
  targetColumn?: string;                     // device_profile spec key (never chosen by the extractor)
  valueType: FieldValueType;
  acceptedUnits?: readonly string[];
  normalize: (raw: string) => NormalizedFieldValue | null;   // pure; null = unparseable
  validation: { min?: number; max?: number; enumValues?: readonly string[]; maxLen?: number };
  replacementPolicy: 'version_and_supersede';
  conflictRequirement: 'block_until_resolved';
}

const num = (raw: string): NormalizedFieldValue | null => {
  const m = String(raw ?? '').replace(/[٬,]/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? { value: m[0] } : null;
};
const text = (maxLen: number) => (raw: string): NormalizedFieldValue | null => {
  const v = String(raw ?? '').trim().replace(/\s+/g, ' ');
  return v ? { value: v.slice(0, maxLen) } : null;
};
const bool = (raw: string): NormalizedFieldValue | null => {
  const v = String(raw ?? '').trim().toLowerCase();
  if (['yes', 'true', '1', 'نعم', 'يدعم', 'متوفر'].includes(v)) return { value: 'true' };
  if (['no', 'false', '0', 'لا', 'لا يدعم', 'غير متوفر'].includes(v)) return { value: 'false' };
  return null;
};
const enumNorm = (values: readonly string[]) => (raw: string): NormalizedFieldValue | null => {
  const v = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return values.includes(v) ? { value: v } : null;
};

const CONNECTORS = ['usb_c', 'micro_usb', 'lightning'] as const;

// MKI-16C-R1: connector_type carries many surface spellings ("USB Type-C", "USB-C", "Type C", "microUSB", …). A
// CLOSED alias table maps them to the canonical enum member; anything not listed FAILS (no broad `includes`, no
// fuzzy match — an unknown string is a validation failure, never a silent wrong canonical value).
const CONNECTOR_ALIASES: ReadonlyMap<string, (typeof CONNECTORS)[number]> = new Map([
  ['usb_c', 'usb_c'], ['usbc', 'usb_c'], ['usb_type_c', 'usb_c'], ['type_c', 'usb_c'], ['typec', 'usb_c'],
  ['usb_c_type', 'usb_c'], ['usb_type_c_port', 'usb_c'], ['c_type', 'usb_c'],
  ['micro_usb', 'micro_usb'], ['microusb', 'micro_usb'], ['micro_usb_b', 'micro_usb'], ['micro_b', 'micro_usb'],
  ['lightning', 'lightning'], ['lightning_port', 'lightning'], ['apple_lightning', 'lightning'],
]);
const connectorNorm = (raw: string): NormalizedFieldValue | null => {
  // trim -> lowercase -> collapse spaces/hyphens to single '_' -> closed alias lookup
  const key = String(raw ?? '').trim().toLowerCase().replace(/[\s\-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  const canonical = CONNECTOR_ALIASES.get(key);
  return canonical ? { value: canonical } : null;
};

function spec(s: PublishableFieldSpec): [string, PublishableFieldSpec] { return [s.fieldKey, Object.freeze(s)]; }

export const PUBLISHABLE_FIELDS: ReadonlyMap<string, PublishableFieldSpec> = new Map<string, PublishableFieldSpec>([
  // ---- device_profile specs (writer: device_profile_writer — built in 16C) ----
  spec({ fieldKey: 'battery_mah', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'battery', valueType: 'number', acceptedUnits: ['mAh'], normalize: num, validation: { min: 500, max: 30000 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'charging_watts', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'charging', valueType: 'number', acceptedUnits: ['W'], normalize: num, validation: { min: 1, max: 500 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'chipset', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'chipset', valueType: 'text', normalize: text(120), validation: { maxLen: 120 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'display', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'display', valueType: 'text', normalize: text(160), validation: { maxLen: 160 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'os', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'os', valueType: 'text', normalize: text(80), validation: { maxLen: 80 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'network', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'network', valueType: 'text', normalize: text(80), validation: { maxLen: 80 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'nfc', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'nfc', valueType: 'boolean', normalize: bool, validation: {}, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'release_year', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'release_year', valueType: 'number', normalize: num, validation: { min: 2000, max: 2100 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'rear_camera', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'rearCamera', valueType: 'text', normalize: text(160), validation: { maxLen: 160 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'front_camera', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'frontCamera', valueType: 'text', normalize: text(160), validation: { maxLen: 160 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'water_resistance', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'waterResistance', valueType: 'text', normalize: text(40), validation: { maxLen: 40 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'fingerprint', entityKind: 'device_profile', publisher: 'device_profile_writer', targetColumn: 'fingerprint', valueType: 'text', normalize: text(60), validation: { maxLen: 60 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  // ---- accessory facts (writer: the EXISTING approve-gated MKI-9D importer) ----
  spec({ fieldKey: 'connector_type', entityKind: 'accessory_fact', publisher: 'mki9d_accessory_importer', valueType: 'enum', normalize: connectorNorm, validation: { enumValues: CONNECTORS }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'min_wattage', entityKind: 'accessory_fact', publisher: 'mki9d_accessory_importer', valueType: 'number', acceptedUnits: ['W'], normalize: num, validation: { min: 1, max: 500 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'charging_standard', entityKind: 'accessory_fact', publisher: 'mki9d_accessory_importer', valueType: 'text', normalize: text(60), validation: { maxLen: 60 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'case_fit_family', entityKind: 'accessory_fact', publisher: 'mki9d_accessory_importer', valueType: 'text', normalize: text(60), validation: { maxLen: 60 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'screen_fit_family', entityKind: 'accessory_fact', publisher: 'mki9d_accessory_importer', valueType: 'text', normalize: text(60), validation: { maxLen: 60 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
  spec({ fieldKey: 'lens_fit_family', entityKind: 'accessory_fact', publisher: 'mki9d_accessory_importer', valueType: 'text', normalize: text(60), validation: { maxLen: 60 }, replacementPolicy: 'version_and_supersede', conflictRequirement: 'block_until_resolved' }),
]);

export function isPublishableField(fieldKey: string): boolean { return PUBLISHABLE_FIELDS.has(String(fieldKey ?? '')); }
export function getPublishableFieldSpec(fieldKey: string): PublishableFieldSpec | null { return PUBLISHABLE_FIELDS.get(String(fieldKey ?? '')) ?? null; }

// validate a normalized value against the spec (pure; used by the 16C publisher and by tests now)
export function validateFieldValue(fieldKey: string, normalized: NormalizedFieldValue): { ok: boolean; reason?: string } {
  const s = getPublishableFieldSpec(fieldKey);
  if (!s) return { ok: false, reason: 'unpublishable_field' };
  if (s.valueType === 'number') {
    const n = Number(normalized.value);
    if (!Number.isFinite(n)) return { ok: false, reason: 'not_a_number' };
    if (s.validation.min != null && n < s.validation.min) return { ok: false, reason: 'below_min' };
    if (s.validation.max != null && n > s.validation.max) return { ok: false, reason: 'above_max' };
  }
  if (s.valueType === 'enum' && !(s.validation.enumValues ?? []).includes(normalized.value)) return { ok: false, reason: 'not_in_enum' };
  if (s.valueType === 'boolean' && normalized.value !== 'true' && normalized.value !== 'false') return { ok: false, reason: 'not_boolean' };
  if (s.validation.maxLen != null && normalized.value.length > s.validation.maxLen) return { ok: false, reason: 'too_long' };
  if (normalized.unit && s.acceptedUnits && !s.acceptedUnits.includes(normalized.unit)) return { ok: false, reason: 'unit_not_accepted' };
  return { ok: true };
}
