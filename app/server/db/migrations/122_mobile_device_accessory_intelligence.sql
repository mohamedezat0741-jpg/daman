-- V8.7 Mobile Knowledge — Device Accessory Intelligence (MKI-9C). SCHEMA ONLY.
-- Structured, source-backed accessory-intelligence FACT tables keyed to mobile_device_profiles. These store
-- box contents, accessory requirements, fitment dimensions, deterministic device-level compatibility facts, and a
-- source-fact normalization layer + an audit history — WITHOUT approving any catalog product compatibility.
-- Compatibility Studio (079/080) remains the FINAL governed compatibility engine. No products/stock/price/POS/
-- inventory tables are referenced or altered. No data is inserted; no backfill from raw_specs_json. Strict
-- no-guessing: every fact carries knowledge_status + source_kind + confidence_score; 'unknown'/'conflict' are valid;
-- 'derived' is NOT a governed approval. This migration is schema only (CREATE TABLE / CREATE INDEX).

-- 1) Normalized source-backed atoms. Derived facts reference these via source_fact_id.
CREATE TABLE IF NOT EXISTS mobile_device_source_facts (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  fact_group TEXT NOT NULL CHECK (fact_group IN ('box_content','charging','connector','display','dimensions','camera','audio','sim','wireless','repair','accessory','other')),
  fact_key TEXT NOT NULL,
  fact_value TEXT NOT NULL,
  normalized_value TEXT NULL,
  numeric_value REAL NULL,
  unit TEXT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('manual_seed','official','gsma','mobizil','supplier','technician','imported_csv','imported_json','saved_html','compatibility_studio','user_verified','other')),
  source_ref TEXT NULL,
  source_url TEXT NULL,
  source_title TEXT NULL,
  source_date TEXT NULL,
  confidence_score REAL NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  knowledge_status TEXT NOT NULL CHECK (knowledge_status IN ('verified','derived','unknown','needs_review','conflict')),
  conflict_group_id TEXT NULL,
  verified_by TEXT NULL,
  last_verified_at TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mdsf_profile ON mobile_device_source_facts(mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdsf_group ON mobile_device_source_facts(fact_group);
CREATE INDEX IF NOT EXISTS idx_mdsf_key ON mobile_device_source_facts(fact_key);
CREATE INDEX IF NOT EXISTS idx_mdsf_normalized ON mobile_device_source_facts(normalized_value);
CREATE INDEX IF NOT EXISTS idx_mdsf_status ON mobile_device_source_facts(knowledge_status);
CREATE INDEX IF NOT EXISTS idx_mdsf_source ON mobile_device_source_facts(source_kind);
CREATE INDEX IF NOT EXISTS idx_mdsf_conflict ON mobile_device_source_facts(conflict_group_id);

-- 2) Box contents per profile (with regional variation via region_norm; region_norm avoids COALESCE-in-UNIQUE).
CREATE TABLE IF NOT EXISTS mobile_device_box_contents (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('charger','cable','case','screen_protector','earphones','sim_ejector','documentation','adapter','other')),
  included_status TEXT NOT NULL CHECK (included_status IN ('included','not_included','unknown','varies_by_region')),
  region TEXT NULL,
  region_norm TEXT NOT NULL DEFAULT '',
  item_spec_json TEXT NULL,
  knowledge_status TEXT NOT NULL CHECK (knowledge_status IN ('verified','derived','unknown','needs_review','conflict')),
  confidence_score REAL NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  source_fact_id TEXT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('manual_seed','official','gsma','mobizil','supplier','technician','imported_csv','imported_json','saved_html','compatibility_studio','user_verified','other')),
  source_ref TEXT NULL,
  verified_by TEXT NULL,
  last_verified_at TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (source_fact_id) REFERENCES mobile_device_source_facts(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mdbc_unique ON mobile_device_box_contents(mobile_device_profile_id, item_type, region_norm);
CREATE INDEX IF NOT EXISTS idx_mdbc_profile ON mobile_device_box_contents(mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdbc_item ON mobile_device_box_contents(item_type);
CREATE INDEX IF NOT EXISTS idx_mdbc_included ON mobile_device_box_contents(included_status);
CREATE INDEX IF NOT EXISTS idx_mdbc_status ON mobile_device_box_contents(knowledge_status);
CREATE INDEX IF NOT EXISTS idx_mdbc_source ON mobile_device_box_contents(source_kind);

-- 3) Accessory requirements a phone needs (even if no catalog product exists yet).
CREATE TABLE IF NOT EXISTS mobile_device_accessory_requirements (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  accessory_type TEXT NOT NULL CHECK (accessory_type IN ('charger','cable','case','screen_protector','camera_lens_protector','earphones','power_bank','battery','display','charging_port','back_cover','sim_tray','motherboard','speaker','microphone','other_repair_part','other')),
  requirement_key TEXT NOT NULL CHECK (requirement_key IN ('connector_type','charging_standard','min_wattage','wireless_standard','case_fit_family','screen_fit_family','lens_fit_family','audio_connector','repair_part_family','sim_tray_type','other')),
  requirement_value TEXT NOT NULL,
  numeric_value REAL NULL,
  unit TEXT NULL,
  match_rule TEXT NOT NULL CHECK (match_rule IN ('exact','same_family','numeric_gte','numeric_lte','standard_compatible','universal','requires_manual_review')),
  is_required INTEGER NOT NULL DEFAULT 1 CHECK (is_required IN (0,1)),
  knowledge_status TEXT NOT NULL CHECK (knowledge_status IN ('verified','derived','unknown','needs_review','conflict')),
  confidence_score REAL NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  source_fact_id TEXT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('manual_seed','official','gsma','mobizil','supplier','technician','imported_csv','imported_json','saved_html','compatibility_studio','user_verified','other')),
  source_ref TEXT NULL,
  derived_from_json TEXT NULL,
  verified_by TEXT NULL,
  last_verified_at TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (source_fact_id) REFERENCES mobile_device_source_facts(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_mdar_profile ON mobile_device_accessory_requirements(mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdar_type ON mobile_device_accessory_requirements(accessory_type);
CREATE INDEX IF NOT EXISTS idx_mdar_key ON mobile_device_accessory_requirements(requirement_key);
CREATE INDEX IF NOT EXISTS idx_mdar_value ON mobile_device_accessory_requirements(requirement_value);
CREATE INDEX IF NOT EXISTS idx_mdar_status ON mobile_device_accessory_requirements(knowledge_status);
CREATE INDEX IF NOT EXISTS idx_mdar_source ON mobile_device_accessory_requirements(source_kind);
CREATE INDEX IF NOT EXISTS idx_mdar_rule ON mobile_device_accessory_requirements(match_rule);

-- 4) Fitment-critical dimensions / fit families (cases, protectors, repair parts).
CREATE TABLE IF NOT EXISTS mobile_device_fitment_dimensions (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  dimension_type TEXT NOT NULL CHECK (dimension_type IN ('body_height_mm','body_width_mm','body_depth_mm','weight_g','display_size_in','screen_flat_curved','camera_module_shape','camera_cutout_family','button_layout_family','port_position_family','speaker_cutout_family','case_body_family','screen_protector_family','lens_protector_family','repair_chassis_family')),
  value_text TEXT NULL,
  value_numeric REAL NULL,
  unit TEXT NULL,
  region_or_variant TEXT NULL,
  knowledge_status TEXT NOT NULL CHECK (knowledge_status IN ('verified','derived','unknown','needs_review','conflict')),
  confidence_score REAL NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  source_fact_id TEXT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('manual_seed','official','gsma','mobizil','supplier','technician','imported_csv','imported_json','saved_html','compatibility_studio','user_verified','other')),
  source_ref TEXT NULL,
  verified_by TEXT NULL,
  last_verified_at TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (value_text IS NOT NULL OR value_numeric IS NOT NULL),
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (source_fact_id) REFERENCES mobile_device_source_facts(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_mdfd_profile ON mobile_device_fitment_dimensions(mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdfd_type ON mobile_device_fitment_dimensions(dimension_type);
CREATE INDEX IF NOT EXISTS idx_mdfd_vtext ON mobile_device_fitment_dimensions(value_text);
CREATE INDEX IF NOT EXISTS idx_mdfd_vnum ON mobile_device_fitment_dimensions(value_numeric);
CREATE INDEX IF NOT EXISTS idx_mdfd_status ON mobile_device_fitment_dimensions(knowledge_status);
CREATE INDEX IF NOT EXISTS idx_mdfd_source ON mobile_device_fitment_dimensions(source_kind);

-- 5) Deterministic device-level compatibility facts (NOT product approval). 'governed_compatible' is intentionally
--    NOT a valid compatibility_scope here — governed approvals live only in Compatibility Studio.
CREATE TABLE IF NOT EXISTS mobile_device_compatibility_facts (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  fact_type TEXT NOT NULL CHECK (fact_type IN ('connector','charging','wireless_charging','audio','case_fit','screen_fit','lens_fit','repair_part_fit','shared_family','incompatibility_warning','other')),
  fact_key TEXT NOT NULL,
  fact_value TEXT NOT NULL,
  target_mobile_device_profile_id TEXT NULL,
  target_family_key TEXT NULL,
  compatibility_scope TEXT NOT NULL CHECK (compatibility_scope IN ('exact_device','verified_shared_family','universal_standard','candidate_only','incompatible','unknown')),
  knowledge_status TEXT NOT NULL CHECK (knowledge_status IN ('verified','derived','unknown','needs_review','conflict')),
  confidence_score REAL NOT NULL DEFAULT 0 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  source_fact_id TEXT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('manual_seed','official','gsma','mobizil','supplier','technician','imported_csv','imported_json','saved_html','compatibility_studio','user_verified','other')),
  source_ref TEXT NULL,
  derived_from_json TEXT NULL,
  verified_by TEXT NULL,
  last_verified_at TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (target_mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE SET NULL,
  FOREIGN KEY (source_fact_id) REFERENCES mobile_device_source_facts(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_mdcf_profile ON mobile_device_compatibility_facts(mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdcf_type ON mobile_device_compatibility_facts(fact_type);
CREATE INDEX IF NOT EXISTS idx_mdcf_key ON mobile_device_compatibility_facts(fact_key);
CREATE INDEX IF NOT EXISTS idx_mdcf_value ON mobile_device_compatibility_facts(fact_value);
CREATE INDEX IF NOT EXISTS idx_mdcf_target ON mobile_device_compatibility_facts(target_mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdcf_scope ON mobile_device_compatibility_facts(compatibility_scope);
CREATE INDEX IF NOT EXISTS idx_mdcf_status ON mobile_device_compatibility_facts(knowledge_status);
CREATE INDEX IF NOT EXISTS idx_mdcf_source ON mobile_device_compatibility_facts(source_kind);

-- 6) Audit history for the accessory-intelligence fact domain only.
CREATE TABLE IF NOT EXISTS mobile_device_accessory_fact_history (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL CHECK (table_name IN ('mobile_device_source_facts','mobile_device_box_contents','mobile_device_accessory_requirements','mobile_device_fitment_dimensions','mobile_device_compatibility_facts')),
  row_id TEXT NOT NULL,
  mobile_device_profile_id TEXT NULL,
  action TEXT NOT NULL CHECK (action IN ('create','update','delete','verify','mark_needs_review','mark_conflict','resolve_conflict')),
  before_json TEXT NULL,
  after_json TEXT NULL,
  actor_id TEXT NULL,
  source_kind TEXT NULL CHECK (source_kind IS NULL OR source_kind IN ('manual_seed','official','gsma','mobizil','supplier','technician','imported_csv','imported_json','saved_html','compatibility_studio','user_verified','other')),
  reason TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_mdafh_table ON mobile_device_accessory_fact_history(table_name);
CREATE INDEX IF NOT EXISTS idx_mdafh_row ON mobile_device_accessory_fact_history(row_id);
CREATE INDEX IF NOT EXISTS idx_mdafh_profile ON mobile_device_accessory_fact_history(mobile_device_profile_id);
CREATE INDEX IF NOT EXISTS idx_mdafh_action ON mobile_device_accessory_fact_history(action);
CREATE INDEX IF NOT EXISTS idx_mdafh_actor ON mobile_device_accessory_fact_history(actor_id);
CREATE INDEX IF NOT EXISTS idx_mdafh_created ON mobile_device_accessory_fact_history(created_at);
