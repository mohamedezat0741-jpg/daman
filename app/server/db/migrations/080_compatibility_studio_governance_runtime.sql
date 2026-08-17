PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS device_generations (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  release_year INTEGER NULL CHECK (release_year IS NULL OR (release_year >= 1990 AND release_year <= 2100)),
  notes TEXT NULL,
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (brand_id) REFERENCES device_brands(id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_generations_brand_normalized
  ON device_generations(brand_id, normalized_name);

ALTER TABLE device_models ADD COLUMN generation_id TEXT NULL REFERENCES device_generations(id) ON DELETE SET NULL;
ALTER TABLE device_models ADD COLUMN screen_size TEXT NULL;
ALTER TABLE device_models ADD COLUMN connector_type TEXT NULL;
ALTER TABLE device_models ADD COLUMN dimensions TEXT NULL;
ALTER TABLE device_models ADD COLUMN chipset TEXT NULL;
ALTER TABLE device_models ADD COLUMN notes TEXT NULL;
ALTER TABLE device_models ADD COLUMN confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1);

ALTER TABLE compatibility_profiles ADD COLUMN compatibility_type TEXT NULL;
ALTER TABLE compatibility_profiles ADD COLUMN confidence_default REAL NOT NULL DEFAULT 0.5 CHECK (confidence_default >= 0 AND confidence_default <= 1);
ALTER TABLE compatibility_profiles ADD COLUMN risk_level TEXT NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low', 'medium', 'high', 'critical'));
ALTER TABLE compatibility_profiles ADD COLUMN created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE compatibility_profiles ADD COLUMN approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE compatibility_profiles ADD COLUMN approved_at TEXT NULL;
ALTER TABLE compatibility_profiles ADD COLUMN approval_state TEXT NOT NULL DEFAULT 'approved' CHECK (approval_state IN ('draft', 'pending', 'approved', 'rejected', 'archived'));

ALTER TABLE product_profile_links ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived'));
ALTER TABLE product_profile_links ADD COLUMN approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE product_profile_links ADD COLUMN approved_at TEXT NULL;

ALTER TABLE device_profile_links ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived'));
ALTER TABLE device_profile_links ADD COLUMN approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE device_profile_links ADD COLUMN approved_at TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_device_models_generation
  ON device_models(generation_id);

CREATE TABLE IF NOT EXISTS device_aliases (
  id TEXT PRIMARY KEY,
  device_model_id TEXT NOT NULL,
  alias TEXT NOT NULL,
  normalized_alias TEXT NOT NULL,
  alias_type TEXT NOT NULL DEFAULT 'market' CHECK (alias_type IN ('market', 'supplier', 'internal', 'barcode', 'legacy')),
  confidence_score REAL NOT NULL DEFAULT 0.75 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (device_model_id) REFERENCES device_models(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_aliases_normalized
  ON device_aliases(normalized_alias);

CREATE INDEX IF NOT EXISTS idx_device_aliases_model
  ON device_aliases(device_model_id, status);

CREATE TABLE IF NOT EXISTS compatibility_profile_devices (
  id TEXT PRIMARY KEY,
  compatibility_profile_id TEXT NOT NULL,
  device_model_id TEXT NOT NULL,
  device_variant_id TEXT NULL,
  compatibility_type TEXT NOT NULL CHECK (compatibility_type IN ('screen_fit', 'case_fit', 'charger_fit', 'battery_fit', 'cable_fit', 'repair_fit', 'accessory_fit', 'board_fit', 'part_fit')),
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  source TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (compatibility_profile_id) REFERENCES compatibility_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (device_model_id) REFERENCES device_models(id) ON DELETE CASCADE,
  FOREIGN KEY (device_variant_id) REFERENCES device_variants(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_compat_profile_devices_unique
  ON compatibility_profile_devices(compatibility_profile_id, device_model_id, IFNULL(device_variant_id, ''), compatibility_type);

CREATE INDEX IF NOT EXISTS idx_compat_profile_devices_device
  ON compatibility_profile_devices(device_model_id, status);

CREATE TABLE IF NOT EXISTS compatibility_profile_products (
  id TEXT PRIMARY KEY,
  compatibility_profile_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('exact_fit', 'compatible', 'partial_fit', 'risky_fit', 'incompatible', 'replacement', 'upgrade', 'requires_adapter', 'recommended', 'required', 'alternative')),
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  notes TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (compatibility_profile_id) REFERENCES compatibility_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_compat_profile_products_unique
  ON compatibility_profile_products(compatibility_profile_id, product_id, relation_type);

CREATE INDEX IF NOT EXISTS idx_compat_profile_products_product
  ON compatibility_profile_products(product_id, status);

CREATE TABLE IF NOT EXISTS compatibility_rules (
  id TEXT PRIMARY KEY,
  source_entity_type TEXT NOT NULL CHECK (source_entity_type IN ('product', 'device_model', 'device_generation', 'profile')),
  source_entity_id TEXT NOT NULL,
  target_entity_type TEXT NOT NULL CHECK (target_entity_type IN ('product', 'device_model', 'device_generation', 'profile')),
  target_entity_id TEXT NOT NULL,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('exact_fit', 'compatible', 'partial_fit', 'risky_fit', 'incompatible', 'replacement', 'upgrade', 'requires_adapter')),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  evidence TEXT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  expires_at TEXT NULL,
  approval_state TEXT NOT NULL DEFAULT 'pending' CHECK (approval_state IN ('draft', 'pending', 'approved', 'rejected', 'expired', 'archived')),
  suppressed INTEGER NOT NULL DEFAULT 0 CHECK (suppressed IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (source_entity_type <> target_entity_type OR source_entity_id <> target_entity_id)
);

CREATE INDEX IF NOT EXISTS idx_compat_rules_source
  ON compatibility_rules(source_entity_type, source_entity_id, status, approval_state);

CREATE INDEX IF NOT EXISTS idx_compat_rules_target
  ON compatibility_rules(target_entity_type, target_entity_id, status, approval_state);

CREATE INDEX IF NOT EXISTS idx_compat_rules_state
  ON compatibility_rules(approval_state, suppressed, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_compat_rules_unique
  ON compatibility_rules(source_entity_type, source_entity_id, target_entity_type, target_entity_id, rule_type);

CREATE TABLE IF NOT EXISTS product_graph_edges (
  id TEXT PRIMARY KEY,
  source_product_id TEXT NOT NULL,
  target_product_id TEXT NOT NULL,
  edge_type TEXT NOT NULL CHECK (edge_type IN ('compatible_with', 'incompatible_with', 'replacement_for', 'recommended_with', 'upgrade_of', 'accessory_for', 'requires')),
  confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence >= 0 AND confidence <= 1),
  weight REAL NOT NULL DEFAULT 1 CHECK (weight >= 0),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('rule', 'profile', 'legacy_rule')),
  source_id TEXT NOT NULL,
  approval_state TEXT NOT NULL DEFAULT 'approved' CHECK (approval_state IN ('pending', 'approved', 'rejected', 'expired', 'archived')),
  expires_at TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (source_product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (target_product_id) REFERENCES products(id) ON DELETE CASCADE,
  CHECK (source_product_id <> target_product_id)
);

CREATE INDEX IF NOT EXISTS idx_product_graph_edges_source
  ON product_graph_edges(source_product_id, edge_type, status, approval_state);

CREATE INDEX IF NOT EXISTS idx_product_graph_edges_target
  ON product_graph_edges(target_product_id, edge_type, status, approval_state);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_graph_edges_unique
  ON product_graph_edges(source_product_id, target_product_id, edge_type, source_kind, source_id);

CREATE TABLE IF NOT EXISTS compatibility_conflicts (
  id TEXT PRIMARY KEY,
  conflict_type TEXT NOT NULL CHECK (conflict_type IN ('direct_conflict', 'circular_relation', 'duplicate_rule', 'contradictory_confidence', 'expired_compatibility', 'stale_relation', 'orphan_relation')),
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  source_entity_type TEXT NULL,
  source_entity_id TEXT NULL,
  target_entity_type TEXT NULL,
  target_entity_id TEXT NULL,
  rule_id TEXT NULL,
  related_rule_id TEXT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  auto_suppressed INTEGER NOT NULL DEFAULT 0 CHECK (auto_suppressed IN (0, 1)),
  approval_state TEXT NOT NULL DEFAULT 'open' CHECK (approval_state IN ('open', 'pending_approval', 'approved', 'rejected', 'resolved', 'suppressed')),
  resolved_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TEXT NULL,
  resolution_note TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_compat_conflicts_state
  ON compatibility_conflicts(approval_state, severity, conflict_type);

CREATE INDEX IF NOT EXISTS idx_compat_conflicts_entities
  ON compatibility_conflicts(source_entity_type, source_entity_id, target_entity_type, target_entity_id);

CREATE TABLE IF NOT EXISTS compatibility_conflict_events (
  id TEXT PRIMARY KEY,
  conflict_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  before_json TEXT NULL,
  after_json TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (conflict_id) REFERENCES compatibility_conflicts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_compat_conflict_events_conflict
  ON compatibility_conflict_events(conflict_id, created_at DESC);

CREATE TABLE IF NOT EXISTS compatibility_change_history (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  actor_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  before_json TEXT NULL,
  after_json TEXT NULL,
  rollback_of_id TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_compat_change_history_entity
  ON compatibility_change_history(entity_type, entity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS compatibility_import_jobs (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('excel', 'csv', 'supplier_catalog', 'manual')),
  source_name TEXT NULL,
  mapping_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'validated', 'imported', 'failed', 'rolled_back')),
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  valid_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  confidence_average REAL NOT NULL DEFAULT 0 CHECK (confidence_average >= 0 AND confidence_average <= 1),
  created_by TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  imported_at TEXT NULL,
  rollback_history_id TEXT NULL
);

CREATE TABLE IF NOT EXISTS compatibility_import_rows (
  id TEXT PRIMARY KEY,
  import_job_id TEXT NOT NULL,
  row_index INTEGER NOT NULL,
  raw_json TEXT NOT NULL DEFAULT '{}',
  mapped_json TEXT NOT NULL DEFAULT '{}',
  row_status TEXT NOT NULL CHECK (row_status IN ('valid', 'duplicate', 'invalid', 'imported', 'skipped')),
  confidence_estimate REAL NOT NULL DEFAULT 0 CHECK (confidence_estimate >= 0 AND confidence_estimate <= 1),
  validation_message TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (import_job_id) REFERENCES compatibility_import_jobs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_compat_import_rows_job
  ON compatibility_import_rows(import_job_id, row_index);

UPDATE compatibility_profiles
SET compatibility_type = COALESCE(compatibility_type, type),
    confidence_default = CASE WHEN confidence_default = 0.5 THEN COALESCE(confidence_score, 0.5) ELSE confidence_default END
WHERE compatibility_type IS NULL;

INSERT OR IGNORE INTO compatibility_profile_devices (
  id, compatibility_profile_id, device_model_id, device_variant_id, compatibility_type,
  confidence_score, source, status, created_by, approved_by, approved_at, created_at, updated_at
)
SELECT
  id,
  compatibility_profile_id,
  device_model_id,
  device_variant_id,
  compatibility_type,
  confidence_score,
  source,
  status,
  NULL,
  approved_by,
  approved_at,
  created_at,
  created_at
FROM device_profile_links;

INSERT OR IGNORE INTO compatibility_profile_products (
  id, compatibility_profile_id, product_id, relation_type, confidence_score, notes,
  status, created_by, approved_by, approved_at, created_at, updated_at
)
SELECT
  id,
  compatibility_profile_id,
  product_id,
  CASE relation_type
    WHEN 'compatible' THEN 'compatible'
    WHEN 'recommended' THEN 'compatible'
    WHEN 'required' THEN 'requires_adapter'
    WHEN 'alternative' THEN 'replacement'
    WHEN 'incompatible' THEN 'incompatible'
    ELSE 'compatible'
  END,
  confidence_score,
  notes,
  status,
  NULL,
  approved_by,
  approved_at,
  created_at,
  created_at
FROM product_profile_links;
