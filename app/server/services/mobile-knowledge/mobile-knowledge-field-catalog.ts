// Mobile Knowledge — Governed Device Knowledge Field Catalog (MKI-16J).
//
// A CODE-ONLY readiness registry: the closed catalog of device/accessory knowledge fields with canonical keys,
// value types, units, validation rules, aliases, Arabic labels, evidence-tier requirements and destination-mapping
// READINESS. It introduces NO live facts, NO schema change and NO destination writes — it documents WHICH fields
// are already publishable (the MKI-16A/B/C authoritative PUBLISHABLE_FIELDS set) versus which are readiness-only
// (a destination column does not exist yet, so they are not publishable until a future, separately-approved phase).
// The extractor/renderer can never introduce an arbitrary field: only entries in this closed catalog exist.

import { PUBLISHABLE_FIELDS } from './mobile-knowledge-field-registry.js';

export const FIELD_GROUPS = Object.freeze([
  'identity', 'display', 'performance', 'battery_charging', 'camera', 'connectivity', 'physical', 'accessories',
] as const);
export type FieldGroup = (typeof FIELD_GROUPS)[number];
export type CatalogValueType = 'text' | 'number' | 'boolean' | 'enum';
export type EvidenceTier = 'T0' | 'T1' | 'T2';

export interface CatalogFieldSpec {
  canonicalKey: string; group: FieldGroup; valueType: CatalogValueType; unit: string | null;
  validation: { min?: number; max?: number; maxLen?: number; enumValues?: readonly string[] };
  aliases: readonly string[]; labelAr: string; evidenceTier: EvidenceTier;
  destinationTable: string | null; destinationColumn: string | null; destinationReady: boolean;
}

// destinationReady reflects whether a real destination column already exists (audited from the live schema).
function f(s: CatalogFieldSpec): CatalogFieldSpec { return Object.freeze(s); }
const CATALOG: readonly CatalogFieldSpec[] = Object.freeze([
  // ── identity ──
  f({ canonicalKey: 'brand', group: 'identity', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['manufacturer', 'make'], labelAr: 'العلامة التجارية', evidenceTier: 'T1', destinationTable: 'device_brands', destinationColumn: 'name', destinationReady: true }),
  f({ canonicalKey: 'model', group: 'identity', valueType: 'text', unit: null, validation: { maxLen: 120 }, aliases: ['model_name'], labelAr: 'الطراز', evidenceTier: 'T1', destinationTable: 'device_models', destinationColumn: 'name', destinationReady: true }),
  f({ canonicalKey: 'model_code', group: 'identity', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['model_number', 'sku_model'], labelAr: 'رمز الطراز', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  f({ canonicalKey: 'variant', group: 'identity', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['edition'], labelAr: 'الإصدار', evidenceTier: 'T1', destinationTable: 'device_variants', destinationColumn: 'name', destinationReady: true }),
  f({ canonicalKey: 'release_year', group: 'identity', valueType: 'number', unit: null, validation: { min: 2000, max: 2100 }, aliases: ['year', 'launch_year'], labelAr: 'سنة الإصدار', evidenceTier: 'T1', destinationTable: 'device_models', destinationColumn: 'release_year', destinationReady: true }),
  // ── display ──
  f({ canonicalKey: 'display', group: 'display', valueType: 'text', unit: null, validation: { maxLen: 160 }, aliases: ['screen'], labelAr: 'الشاشة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'display_type', destinationReady: true }),
  f({ canonicalKey: 'display_size', group: 'display', valueType: 'number', unit: 'in', validation: { min: 1, max: 20 }, aliases: ['screen_size'], labelAr: 'حجم الشاشة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'display_size', destinationReady: true }),
  f({ canonicalKey: 'resolution', group: 'display', valueType: 'text', unit: null, validation: { maxLen: 40 }, aliases: ['display_resolution'], labelAr: 'الدقة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'display_resolution', destinationReady: true }),
  f({ canonicalKey: 'refresh_rate', group: 'display', valueType: 'number', unit: 'Hz', validation: { min: 30, max: 360 }, aliases: ['display_refresh_rate'], labelAr: 'معدل التحديث', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'display_refresh_rate', destinationReady: true }),
  f({ canonicalKey: 'screen_protection', group: 'display', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['glass', 'protection'], labelAr: 'حماية الشاشة', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  // ── performance ──
  f({ canonicalKey: 'chipset', group: 'performance', valueType: 'text', unit: null, validation: { maxLen: 120 }, aliases: ['soc'], labelAr: 'المعالج', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'chipset', destinationReady: true }),
  f({ canonicalKey: 'cpu', group: 'performance', valueType: 'text', unit: null, validation: { maxLen: 120 }, aliases: ['processor'], labelAr: 'المعالج المركزي', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'cpu', destinationReady: true }),
  f({ canonicalKey: 'gpu', group: 'performance', valueType: 'text', unit: null, validation: { maxLen: 120 }, aliases: ['graphics'], labelAr: 'معالج الرسوم', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'gpu', destinationReady: true }),
  f({ canonicalKey: 'ram', group: 'performance', valueType: 'text', unit: 'GB', validation: { maxLen: 120 }, aliases: ['memory'], labelAr: 'الذاكرة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'ram_options_json', destinationReady: true }),
  f({ canonicalKey: 'storage', group: 'performance', valueType: 'text', unit: 'GB', validation: { maxLen: 120 }, aliases: ['rom'], labelAr: 'التخزين', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'storage_options_json', destinationReady: true }),
  f({ canonicalKey: 'os', group: 'performance', valueType: 'text', unit: null, validation: { maxLen: 80 }, aliases: ['operating_system'], labelAr: 'نظام التشغيل', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'os', destinationReady: true }),
  // ── battery_charging ──
  f({ canonicalKey: 'battery_mah', group: 'battery_charging', valueType: 'number', unit: 'mAh', validation: { min: 500, max: 30000 }, aliases: ['battery'], labelAr: 'سعة البطارية', evidenceTier: 'T0', destinationTable: 'mobile_device_profiles', destinationColumn: 'battery_capacity', destinationReady: true }),
  f({ canonicalKey: 'charging_watts', group: 'battery_charging', valueType: 'number', unit: 'W', validation: { min: 1, max: 500 }, aliases: ['charging_wattage', 'charging'], labelAr: 'قدرة الشحن', evidenceTier: 'T0', destinationTable: 'mobile_device_profiles', destinationColumn: 'charging_watts', destinationReady: true }),
  f({ canonicalKey: 'connector_type', group: 'battery_charging', valueType: 'enum', unit: null, validation: { enumValues: ['usb_c', 'micro_usb', 'lightning'] }, aliases: ['port', 'connector'], labelAr: 'نوع الموصل', evidenceTier: 'T0', destinationTable: 'mobile_device_accessory_requirements', destinationColumn: 'requirement_value', destinationReady: true }),
  f({ canonicalKey: 'charging_standard', group: 'battery_charging', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['pd', 'pps', 'standard'], labelAr: 'معيار الشحن', evidenceTier: 'T1', destinationTable: 'mobile_device_accessory_requirements', destinationColumn: 'requirement_value', destinationReady: true }),
  f({ canonicalKey: 'min_wattage', group: 'battery_charging', valueType: 'number', unit: 'W', validation: { min: 1, max: 500 }, aliases: ['minimum_wattage'], labelAr: 'أدنى قدرة شحن', evidenceTier: 'T1', destinationTable: 'mobile_device_accessory_requirements', destinationColumn: 'numeric_value', destinationReady: true }),
  f({ canonicalKey: 'wireless_charging', group: 'battery_charging', valueType: 'boolean', unit: null, validation: {}, aliases: ['qi'], labelAr: 'الشحن اللاسلكي', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  // ── camera ──
  f({ canonicalKey: 'rear_camera', group: 'camera', valueType: 'text', unit: null, validation: { maxLen: 160 }, aliases: ['back_camera', 'main_camera'], labelAr: 'الكاميرا الخلفية', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'rear_camera_summary', destinationReady: true }),
  f({ canonicalKey: 'front_camera', group: 'camera', valueType: 'text', unit: null, validation: { maxLen: 160 }, aliases: ['selfie_camera'], labelAr: 'الكاميرا الأمامية', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'front_camera_summary', destinationReady: true }),
  f({ canonicalKey: 'video_capabilities', group: 'camera', valueType: 'text', unit: null, validation: { maxLen: 120 }, aliases: ['video'], labelAr: 'قدرات الفيديو', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  // ── connectivity ──
  f({ canonicalKey: 'network', group: 'connectivity', valueType: 'text', unit: null, validation: { maxLen: 80 }, aliases: ['cellular'], labelAr: 'الشبكة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'network_summary', destinationReady: true }),
  f({ canonicalKey: 'network_generation', group: 'connectivity', valueType: 'enum', unit: null, validation: { enumValues: ['2g', '3g', '4g', '5g'] }, aliases: ['network_gen', 'generation'], labelAr: 'جيل الشبكة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'network_summary', destinationReady: true }),
  f({ canonicalKey: 'wifi', group: 'connectivity', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['wlan'], labelAr: 'الواي فاي', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  f({ canonicalKey: 'bluetooth', group: 'connectivity', valueType: 'text', unit: null, validation: { maxLen: 20 }, aliases: ['bt'], labelAr: 'البلوتوث', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  f({ canonicalKey: 'nfc', group: 'connectivity', valueType: 'boolean', unit: null, validation: {}, aliases: [], labelAr: 'NFC', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'nfc_available', destinationReady: true }),
  f({ canonicalKey: 'esim', group: 'connectivity', valueType: 'boolean', unit: null, validation: {}, aliases: ['e_sim'], labelAr: 'eSIM', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  f({ canonicalKey: 'sim_type', group: 'connectivity', valueType: 'text', unit: null, validation: { maxLen: 40 }, aliases: ['sim'], labelAr: 'نوع الشريحة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'sim_summary', destinationReady: true }),
  // ── physical ──
  f({ canonicalKey: 'dimensions', group: 'physical', valueType: 'text', unit: 'mm', validation: { maxLen: 60 }, aliases: ['size'], labelAr: 'الأبعاد', evidenceTier: 'T1', destinationTable: 'device_models', destinationColumn: 'dimensions', destinationReady: true }),
  f({ canonicalKey: 'weight', group: 'physical', valueType: 'number', unit: 'g', validation: { min: 50, max: 1000 }, aliases: ['mass'], labelAr: 'الوزن', evidenceTier: 'T1', destinationTable: null, destinationColumn: null, destinationReady: false }),
  f({ canonicalKey: 'water_resistance', group: 'physical', valueType: 'text', unit: null, validation: { maxLen: 40 }, aliases: ['ip_rating', 'ingress'], labelAr: 'مقاومة الماء', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'water_resistance', destinationReady: true }),
  f({ canonicalKey: 'fingerprint', group: 'physical', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['fingerprint_sensor'], labelAr: 'البصمة', evidenceTier: 'T1', destinationTable: 'mobile_device_profiles', destinationColumn: 'fingerprint_type', destinationReady: true }),
  // ── accessories (compatibility) ──
  f({ canonicalKey: 'case_fit_family', group: 'accessories', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['case_family'], labelAr: 'عائلة الجراب', evidenceTier: 'T1', destinationTable: 'mobile_device_accessory_requirements', destinationColumn: 'requirement_value', destinationReady: true }),
  f({ canonicalKey: 'screen_fit_family', group: 'accessories', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['screen_family'], labelAr: 'عائلة الشاشة', evidenceTier: 'T1', destinationTable: 'mobile_device_accessory_requirements', destinationColumn: 'requirement_value', destinationReady: true }),
  f({ canonicalKey: 'lens_fit_family', group: 'accessories', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['lens_family'], labelAr: 'عائلة العدسة', evidenceTier: 'T1', destinationTable: 'mobile_device_accessory_requirements', destinationColumn: 'requirement_value', destinationReady: true }),
  f({ canonicalKey: 'earphones_compatibility', group: 'accessories', valueType: 'text', unit: null, validation: { maxLen: 60 }, aliases: ['earphone_fit'], labelAr: 'توافق السماعات', evidenceTier: 'T2', destinationTable: null, destinationColumn: null, destinationReady: false }),
]);

export const FIELD_CATALOG: ReadonlyMap<string, CatalogFieldSpec> = new Map(CATALOG.map((s) => [s.canonicalKey, s]));
// a field is PUBLISHABLE only if it is in the authoritative publish contract (MKI-16A/B/C). Everything else is
// readiness-only and can NOT be published until a future, separately-approved phase.
export function isPublishableCatalogField(canonicalKey: string): boolean { return PUBLISHABLE_FIELDS.has(String(canonicalKey ?? '')); }
export function catalogCoverageStatus(spec: CatalogFieldSpec): 'publishable' | 'destination_ready' | 'readiness_only' {
  if (isPublishableCatalogField(spec.canonicalKey)) return 'publishable';
  return spec.destinationReady ? 'destination_ready' : 'readiness_only';
}
// canonical resolution of an alias -> the canonical key (closed; an unknown key resolves to null, never guessed).
const ALIAS_INDEX: ReadonlyMap<string, string> = new Map(CATALOG.flatMap((s) => [[s.canonicalKey, s.canonicalKey] as const, ...s.aliases.map((a) => [a, s.canonicalKey] as const)]));
export function resolveCanonicalKey(key: string): string | null {
  const k = String(key ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ALIAS_INDEX.get(k) ?? null;
}
