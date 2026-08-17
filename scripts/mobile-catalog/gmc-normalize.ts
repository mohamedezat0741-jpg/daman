// GMC-1 — value normalization (PURE, deterministic, closed rules). NEVER corrects a wrong number, guesses a unit,
// converts W↔Wh or mAh↔Wh, rounds silently, or turns unknown/unspecified into false/no. Conflicting values stay
// separate. Every function is total and side-effect free.

export interface NormalizedValue { normalizedValue: string | null; unit: string | null; valueType: string; note: string | null }

// ── connector ──
const CONNECTOR_ALIASES: ReadonlyMap<string, string> = new Map([
  ['usb type c', 'usb_c'], ['usb type-c', 'usb_c'], ['type c', 'usb_c'], ['type-c', 'usb_c'], ['usb-c', 'usb_c'], ['usb c', 'usb_c'],
  ['lightning', 'lightning'], ['lightning connector', 'lightning'], ['apple lightning', 'lightning'],
  ['micro usb', 'micro_usb'], ['micro-usb', 'micro_usb'], ['microusb', 'micro_usb'], ['usb micro', 'micro_usb'],
]);
export function normalizeConnector(raw: string): NormalizedValue {
  const k = String(raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const v = CONNECTOR_ALIASES.get(k);
  return v ? { normalizedValue: v, unit: null, valueType: 'enum', note: null } : { normalizedValue: null, unit: null, valueType: 'enum', note: 'connector_not_in_closed_enum' };
}

// ── a number + explicit unit; NEVER infers or converts a unit ──
export function normalizeMeasure(raw: string, expectedUnit: string, aliases: readonly string[]): NormalizedValue {
  const s = String(raw ?? '').trim();
  const m = s.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!m) return { normalizedValue: null, unit: null, valueType: 'number', note: 'no_numeric_value' };
  const lower = s.toLowerCase();
  const unitPresent = aliases.some((a) => lower.includes(a.toLowerCase()));
  // the unit must be explicitly present in the source text — it is never assumed
  if (!unitPresent) return { normalizedValue: m[0], unit: null, valueType: 'number', note: 'unit_not_explicit_in_source' };
  return { normalizedValue: m[0], unit: expectedUnit, valueType: 'number', note: null };
}
export const normalizeBatteryMah = (raw: string): NormalizedValue => normalizeMeasure(raw, 'mAh', ['mah']);
export const normalizeDisplayInches = (raw: string): NormalizedValue => normalizeMeasure(raw, 'inch', ['inch', 'inches', '"', '”']);
export const normalizeWeightGrams = (raw: string): NormalizedValue => normalizeMeasure(raw, 'g', ['g', 'gram', 'grams']);
export const normalizeMillimeters = (raw: string): NormalizedValue => normalizeMeasure(raw, 'mm', ['mm']);
export const normalizeWatts = (raw: string): NormalizedValue => normalizeMeasure(raw, 'W', ['w', 'watt', 'watts']);
export const normalizeRefreshHz = (raw: string): NormalizedValue => normalizeMeasure(raw, 'Hz', ['hz']);

// ── boolean support: unknown/unspecified STAYS unknown; never coerced to false ──
export function normalizeBoolean(raw: string): NormalizedValue {
  const v = String(raw ?? '').trim().toLowerCase();
  if (['yes', 'true', 'supported', 'available', '1', 'نعم', 'يدعم', 'متوفر'].includes(v)) return { normalizedValue: 'true', unit: null, valueType: 'boolean', note: null };
  if (['no', 'false', 'not supported', 'unavailable', '0', 'لا', 'لا يدعم', 'غير متوفر'].includes(v)) return { normalizedValue: 'false', unit: null, valueType: 'boolean', note: null };
  return { normalizedValue: null, unit: null, valueType: 'boolean', note: 'unknown_not_coerced_to_false' };
}

// ── text (trimmed, whitespace-collapsed; value preserved verbatim otherwise) ──
export function normalizeText(raw: string, maxLen = 200): NormalizedValue {
  const v = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return v ? { normalizedValue: v.slice(0, maxLen), unit: null, valueType: 'text', note: null } : { normalizedValue: null, unit: null, valueType: 'text', note: 'empty' };
}

// ── CHARGING SEMANTICS (PHASE N): a bare "W" is classified BEFORE storage; an unqualified number is ambiguous ──
export interface ChargingClassification { semanticGroup: string; watts: string | null; semanticState: 'clear' | 'ambiguous'; productionEligible: boolean; reviewRequired: boolean; note: string }
export function classifyChargingWattage(raw: string, context: { mentionsDevice?: boolean; mentionsCharger?: boolean; mentionsPowerBank?: boolean; mentionsCable?: boolean; mentionsWireless?: boolean; mentionsInput?: boolean } = {}): ChargingClassification {
  const m = normalizeWatts(raw);
  const watts = m.normalizedValue;
  if (context.mentionsWireless) return { semanticGroup: 'wireless_charging_wattage', watts, semanticState: 'clear', productionEligible: !!watts, reviewRequired: !watts, note: 'wireless' };
  if (context.mentionsInput || context.mentionsDevice) return { semanticGroup: 'device_maximum_charging_wattage', watts, semanticState: 'clear', productionEligible: !!watts, reviewRequired: !watts, note: 'device_input_max' };
  if (context.mentionsCharger) return { semanticGroup: 'charger_output_wattage', watts, semanticState: 'clear', productionEligible: false, reviewRequired: true, note: 'charger_output_not_a_device_fact' };
  if (context.mentionsPowerBank) return { semanticGroup: 'power_bank_output_wattage', watts, semanticState: 'clear', productionEligible: false, reviewRequired: true, note: 'power_bank_output_not_a_device_fact' };
  if (context.mentionsCable) return { semanticGroup: 'cable_supported_wattage', watts, semanticState: 'clear', productionEligible: false, reviewRequired: true, note: 'cable_rating_not_a_device_fact' };
  // "Fast charging 25W" with no explicit device/charger qualification -> ambiguous, never min_wattage
  return { semanticGroup: 'ambiguous', watts, semanticState: 'ambiguous', productionEligible: false, reviewRequired: true, note: 'unqualified_wattage_requires_human_review' };
}
