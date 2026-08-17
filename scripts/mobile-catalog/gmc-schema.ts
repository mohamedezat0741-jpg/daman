// GMC-1 — Global Mobile Catalog: canonical dataset schemas + governed research field registry.
// PURE definitions only. This module NEVER touches the Dev DB, the network, or any app runtime; it is used by the
// collection pipeline, validators and tests to keep every research CSV in a single closed long-format shape.

// ── the seven canonical datasets (column order is authoritative for the CSV header) ──
export const DATASETS = Object.freeze({
  mobile_devices: ['device_id', 'brand', 'manufacturer', 'commercial_name', 'canonical_model_name', 'device_family', 'series_name', 'variant_name', 'model_code', 'regional_model_code', 'market_region', 'country_availability', 'release_date', 'release_year', 'announcement_date', 'discontinued', 'device_type', 'form_factor', 'source_status', 'governance_status'],
  mobile_device_variants: ['variant_id', 'device_id', 'model_code', 'region', 'country', 'carrier', 'sim_configuration', 'ram_gb', 'storage_gb', 'color', 'network_variant', 'chipset_variant', 'charging_variant', 'notes'],
  mobile_device_specs: ['spec_id', 'device_id', 'variant_id', 'field_key', 'raw_value', 'normalized_value', 'unit', 'semantic_group', 'value_type', 'source_id', 'evidence_id', 'source_tier', 'confidence_state', 'conflict_state', 'verified_at', 'notes'],
  mobile_sources: ['source_id', 'source_name', 'source_kind', 'source_tier', 'publisher', 'official_domain', 'regional_domain', 'authority_status', 'scope_status', 'active', 'brand_scope', 'model_scope', 'field_scope', 'source_url', 'retrieved_at', 'content_hash', 'archive_reference', 'warnings'],
  mobile_evidence: ['evidence_id', 'source_id', 'device_id', 'variant_id', 'field_key', 'document_title', 'document_type', 'source_url', 'evidence_quote', 'evidence_location', 'page_or_section', 'publication_date', 'retrieved_at', 'content_hash', 'exact_match', 'identity_match', 'unit_match', 'semantic_match', 'independent_evidence', 'circular_evidence', 'production_eligible', 'warnings'],
  mobile_compatibility_attributes: ['compatibility_id', 'device_id', 'variant_id', 'connector_type', 'usb_standard', 'device_maximum_charging_wattage', 'device_minimum_input_wattage', 'wireless_charging_supported', 'wireless_charging_wattage', 'reverse_charging_supported', 'charging_standard', 'headphone_connection', 'esim_supported', 'nfc_supported', 'screen_protector_family', 'case_family', 'charger_family', 'cable_family', 'source_ids', 'governance_state'],
  mobile_collection_progress: ['brand', 'series', 'expected_models', 'discovered_models', 'identity_complete', 'specs_complete', 'sources_complete', 'evidence_complete', 'conflicts', 'missing_fields', 'review_required', 'status', 'last_checkpoint'],
} as const);
export type DatasetName = keyof typeof DATASETS;

// ── closed vocabularies ──
export const SOURCE_TIERS = Object.freeze(['T0', 'T1', 'T2']);
export const SOURCE_KINDS = Object.freeze(['manufacturer_official', 'regulatory_authority', 'standards_body', 'authorized_distributor', 'verified_independent_database', 'supplier', 'retailer', 'marketplace', 'internal_fixture', 'unknown']);
export const CONFIDENCE_STATES = Object.freeze(['verified', 'governed_ready', 'partial', 'review_required', 'blocked', 'unsupported']);
export const CONFLICT_STATES = Object.freeze(['none', 'regional_difference', 'value_conflict', 'unit_conflict', 'semantic_conflict', 'review_required']);
export const DUPLICATE_CLASSES = Object.freeze(['exact_duplicate', 'regional_alias', 'storage_variant', 'hardware_variant', 'network_variant', 'likely_duplicate_review', 'separate_device']);
export const CHARGING_SEMANTIC_GROUPS = Object.freeze(['device_maximum_charging_wattage', 'device_minimum_input_wattage', 'charger_output_wattage', 'power_bank_output_wattage', 'cable_supported_wattage', 'wireless_charging_wattage', 'ambiguous']);

// ── governed research field registry (8 groups). CRITICAL fields gate a device's completeness state. ──
export const FIELD_GROUPS = Object.freeze({
  identity: ['brand', 'manufacturer', 'model', 'model_code', 'regional_model_code', 'variant', 'device_family', 'market_region', 'release_year', 'release_date'],
  display: ['display_size_inches', 'display_type', 'display_resolution', 'display_refresh_rate_hz', 'display_peak_brightness_nits', 'display_protection', 'display_hdr_support', 'display_aspect_ratio'],
  performance: ['chipset', 'cpu', 'gpu', 'ram_gb', 'storage_gb', 'storage_type', 'expandable_storage', 'operating_system', 'operating_system_version'],
  battery_charging: ['battery_mah', 'battery_type', 'connector_type', 'device_maximum_charging_wattage', 'device_minimum_input_wattage', 'wireless_charging_supported', 'wireless_charging_wattage', 'reverse_charging_supported', 'charging_standard', 'charger_in_box'],
  camera: ['rear_camera_main_mp', 'rear_camera_ultrawide_mp', 'rear_camera_telephoto_mp', 'rear_camera_macro_mp', 'front_camera_mp', 'optical_zoom', 'video_resolution', 'video_fps', 'optical_image_stabilization'],
  connectivity: ['network_generation', 'sim_type', 'esim_supported', 'dual_sim_supported', 'wifi_standard', 'bluetooth_version', 'nfc_supported', 'gps_supported', 'infrared_supported', 'usb_standard', 'headphone_jack', 'fm_radio'],
  physical: ['height_mm', 'width_mm', 'thickness_mm', 'weight_g', 'water_resistance_rating', 'dust_resistance_rating', 'body_material', 'color_options'],
  accessories: ['compatible_charger_connector', 'compatible_charger_wattage', 'compatible_cable_type', 'compatible_cable_wattage', 'compatible_power_bank_connector', 'compatible_power_bank_output', 'compatible_earphones_type', 'compatible_case_family', 'compatible_screen_protector_family', 'wireless_charger_standard'],
} as const);
export const ALL_FIELD_KEYS: readonly string[] = Object.freeze(Object.values(FIELD_GROUPS).flat());
// min_wattage is DELIBERATELY absent — a bare wattage is never a governed field (MKI-16F semantics).
export const CRITICAL_FIELDS = Object.freeze(['brand', 'model', 'model_code', 'release_year', 'display_type', 'chipset', 'ram_gb', 'storage_gb', 'battery_mah', 'connector_type', 'height_mm', 'width_mm', 'thickness_mm', 'weight_g', 'network_generation', 'sim_type', 'operating_system']);

export function csvHeader(name: DatasetName): string { return DATASETS[name].join(','); }
