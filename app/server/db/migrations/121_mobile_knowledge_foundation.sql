-- V8.7 Mobile Knowledge Intelligence Center — rich device-knowledge layer.
-- REUSE + EXTEND: brand/model/family/alias/variant identity stays in the existing device registry
-- (device_brands / device_families / device_models / device_variants / device_aliases, migrations 079/080).
-- These tables add ONLY the rich knowledge layer keyed to device_models. No price fields. No stock. No product
-- creation. Persistence is driven by the approval-gated importer (later phase); this migration is schema only.

-- 1) Authoritative rich profile, one per canonical device model. Brand/model/aliases come from device_models
--    via device_model_id (NOT duplicated here).
CREATE TABLE IF NOT EXISTS mobile_device_profiles (
  id TEXT PRIMARY KEY,
  device_model_id TEXT NOT NULL,
  device_type TEXT NOT NULL DEFAULT 'phone' CHECK (device_type IN ('phone', 'tablet', 'watch', 'accessory', 'unknown')),
  os TEXT NULL,
  chipset TEXT NULL,
  cpu TEXT NULL,
  gpu TEXT NULL,
  ram_options_json TEXT NOT NULL DEFAULT '[]',
  storage_options_json TEXT NOT NULL DEFAULT '[]',
  display_type TEXT NULL,
  display_size TEXT NULL,
  display_resolution TEXT NULL,
  display_refresh_rate TEXT NULL,
  battery_capacity TEXT NULL,
  charging_watts TEXT NULL,
  rear_camera_summary TEXT NULL,
  front_camera_summary TEXT NULL,
  network_summary TEXT NULL,
  sim_summary TEXT NULL,
  nfc_available INTEGER NULL,
  fingerprint_type TEXT NULL,
  water_resistance TEXT NULL,
  colors_json TEXT NOT NULL DEFAULT '[]',
  strengths_json TEXT NOT NULL DEFAULT '[]',
  weaknesses_json TEXT NOT NULL DEFAULT '[]',
  use_cases_json TEXT NOT NULL DEFAULT '[]',
  raw_specs_json TEXT NOT NULL DEFAULT '{}',
  confidence_score REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (device_model_id) REFERENCES device_models(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_device_profiles_model_unique ON mobile_device_profiles(device_model_id);

-- 2) Images: URL/source-reference FIRST (no blind copying). local_path is only for user-uploaded/approved files.
CREATE TABLE IF NOT EXISTS mobile_device_images (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  image_url TEXT NULL,
  local_path TEXT NULL,
  image_type TEXT NOT NULL DEFAULT 'source' CHECK (image_type IN ('front', 'back', 'color', 'render', 'source')),
  color TEXT NULL,
  source_name TEXT NULL,
  source_url TEXT NULL,
  license_status TEXT NOT NULL DEFAULT 'unknown' CHECK (license_status IN ('unknown', 'allowed', 'user_uploaded', 'manual')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mobile_device_images_profile ON mobile_device_images(mobile_device_profile_id);

-- 3) Source attribution + confidence + last-checked date for every imported fact set.
CREATE TABLE IF NOT EXISTS mobile_device_sources (
  id TEXT PRIMARY KEY,
  mobile_device_profile_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_url TEXT NULL,
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('website', 'manual', 'csv', 'json', 'official')),
  fetched_at TEXT NULL,
  confidence_score REAL NOT NULL DEFAULT 0,
  raw_snapshot_json TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mobile_device_sources_profile ON mobile_device_sources(mobile_device_profile_id);

-- 4) Product <-> profile link. Product owns stock/price/barcode; profile owns knowledge. NO stock columns here.
CREATE TABLE IF NOT EXISTS product_mobile_profile_links (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  mobile_device_profile_id TEXT NOT NULL,
  variant_ram TEXT NULL,
  variant_storage TEXT NULL,
  color TEXT NULL,
  condition_type TEXT NOT NULL DEFAULT 'new' CHECK (condition_type IN ('new', 'used', 'open_box', 'refurbished')),
  imei_required INTEGER NOT NULL DEFAULT 0,
  warranty_type TEXT NULL,
  warranty_months INTEGER NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_mobile_profile_links_unique
  ON product_mobile_profile_links(product_id, mobile_device_profile_id, variant_ram, variant_storage, color);
CREATE INDEX IF NOT EXISTS idx_product_mobile_profile_links_profile ON product_mobile_profile_links(mobile_device_profile_id);

-- 5) Comparison cache (read-only intelligence output; regenerable).
CREATE TABLE IF NOT EXISTS mobile_device_comparisons_cache (
  id TEXT PRIMARY KEY,
  left_profile_id TEXT NOT NULL,
  right_profile_id TEXT NOT NULL,
  comparison_json TEXT NOT NULL DEFAULT '{}',
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL DEFAULT 'system' CHECK (source IN ('system', 'manual')),
  FOREIGN KEY (left_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (right_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_device_comparisons_pair ON mobile_device_comparisons_cache(left_profile_id, right_profile_id);

-- 6) Accessory compatibility knowledge (suggestion layer; not stock/cart).
CREATE TABLE IF NOT EXISTS mobile_accessory_compatibility (
  id TEXT PRIMARY KEY,
  accessory_product_id TEXT NOT NULL,
  mobile_device_profile_id TEXT NOT NULL,
  compatibility_type TEXT NOT NULL DEFAULT 'accessory' CHECK (compatibility_type IN ('case', 'screen_protector', 'charger', 'cable', 'earphones', 'power_bank', 'spare_part', 'accessory')),
  confidence_score REAL NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (accessory_product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (mobile_device_profile_id) REFERENCES mobile_device_profiles(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mobile_accessory_compatibility_unique
  ON mobile_accessory_compatibility(accessory_product_id, mobile_device_profile_id, compatibility_type);
