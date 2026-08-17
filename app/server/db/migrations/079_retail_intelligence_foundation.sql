PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS device_brands (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_brands_normalized_name
  ON device_brands(normalized_name);

CREATE TABLE IF NOT EXISTS device_families (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  FOREIGN KEY (brand_id) REFERENCES device_brands(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_device_families_brand
  ON device_families(brand_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_families_brand_normalized
  ON device_families(brand_id, normalized_name);

CREATE TABLE IF NOT EXISTS device_models (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL,
  family_id TEXT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  release_year INTEGER NULL CHECK (release_year IS NULL OR (release_year >= 1990 AND release_year <= 2100)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  FOREIGN KEY (brand_id) REFERENCES device_brands(id) ON DELETE RESTRICT,
  FOREIGN KEY (family_id) REFERENCES device_families(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_device_models_brand
  ON device_models(brand_id);

CREATE INDEX IF NOT EXISTS idx_device_models_family
  ON device_models(family_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_models_brand_normalized
  ON device_models(brand_id, normalized_name);

CREATE TABLE IF NOT EXISTS device_variants (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  specs_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  FOREIGN KEY (model_id) REFERENCES device_models(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_device_variants_model
  ON device_variants(model_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_variants_model_normalized
  ON device_variants(model_id, normalized_name);

CREATE TABLE IF NOT EXISTS compatibility_profiles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('screen_fit', 'case_fit', 'charger_fit', 'battery_fit', 'cable_fit', 'repair_fit', 'accessory_fit')),
  fit_precision TEXT NOT NULL CHECK (fit_precision IN ('exact_fit', 'verified_shared_fit', 'soft_fit', 'risky_fit')),
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  notes TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_compatibility_profiles_type_status
  ON compatibility_profiles(type, status);

CREATE TABLE IF NOT EXISTS device_profile_links (
  id TEXT PRIMARY KEY,
  device_model_id TEXT NOT NULL,
  device_variant_id TEXT NULL,
  compatibility_profile_id TEXT NOT NULL,
  compatibility_type TEXT NOT NULL CHECK (compatibility_type IN ('screen_fit', 'case_fit', 'charger_fit', 'battery_fit', 'cable_fit', 'repair_fit', 'accessory_fit')),
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  source TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (device_model_id) REFERENCES device_models(id) ON DELETE CASCADE,
  FOREIGN KEY (device_variant_id) REFERENCES device_variants(id) ON DELETE CASCADE,
  FOREIGN KEY (compatibility_profile_id) REFERENCES compatibility_profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_device_profile_links_model
  ON device_profile_links(device_model_id);

CREATE INDEX IF NOT EXISTS idx_device_profile_links_variant
  ON device_profile_links(device_variant_id);

CREATE INDEX IF NOT EXISTS idx_device_profile_links_profile
  ON device_profile_links(compatibility_profile_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_device_profile_links_unique
  ON device_profile_links(device_model_id, IFNULL(device_variant_id, ''), compatibility_profile_id, compatibility_type);

CREATE TABLE IF NOT EXISTS product_profile_links (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  compatibility_profile_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('compatible', 'recommended', 'required', 'alternative', 'incompatible')),
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (compatibility_profile_id) REFERENCES compatibility_profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_product_profile_links_product
  ON product_profile_links(product_id);

CREATE INDEX IF NOT EXISTS idx_product_profile_links_profile
  ON product_profile_links(compatibility_profile_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_profile_links_unique
  ON product_profile_links(product_id, compatibility_profile_id, relation_type);

CREATE TABLE IF NOT EXISTS product_compatibility_rules (
  id TEXT PRIMARY KEY,
  source_product_id TEXT NOT NULL,
  target_product_id TEXT NOT NULL,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('compatible', 'recommended', 'required', 'alternative', 'incompatible')),
  compatibility_profile_id TEXT NULL,
  confidence_score REAL NOT NULL DEFAULT 0.5 CHECK (confidence_score >= 0 AND confidence_score <= 1),
  reason TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (source_product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (target_product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (compatibility_profile_id) REFERENCES compatibility_profiles(id) ON DELETE SET NULL,
  CHECK (source_product_id <> target_product_id)
);

CREATE INDEX IF NOT EXISTS idx_product_compat_rules_source
  ON product_compatibility_rules(source_product_id, status);

CREATE INDEX IF NOT EXISTS idx_product_compat_rules_target
  ON product_compatibility_rules(target_product_id, status);

CREATE INDEX IF NOT EXISTS idx_product_compat_rules_profile
  ON product_compatibility_rules(compatibility_profile_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_compat_rules_unique
  ON product_compatibility_rules(source_product_id, target_product_id, relation_type, IFNULL(compatibility_profile_id, ''));

CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('warehouse', 'zone', 'aisle', 'rack', 'shelf', 'bin', 'repair_station', 'returns_area')),
  parent_id TEXT NULL,
  warehouse_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
  capacity_units REAL NULL CHECK (capacity_units IS NULL OR capacity_units >= 0),
  barcode TEXT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (parent_id) REFERENCES storage_locations(id) ON DELETE RESTRICT,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_storage_locations_parent
  ON storage_locations(parent_id, sort_order, code);

CREATE INDEX IF NOT EXISTS idx_storage_locations_warehouse
  ON storage_locations(warehouse_id, status);

CREATE INDEX IF NOT EXISTS idx_storage_locations_type_status
  ON storage_locations(type, status);

CREATE TABLE IF NOT EXISTS product_locations (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  reserved_quantity REAL NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  damaged_quantity REAL NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  pick_priority INTEGER NOT NULL DEFAULT 100,
  last_counted_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (location_id) REFERENCES storage_locations(id) ON DELETE RESTRICT,
  CHECK (reserved_quantity + damaged_quantity <= quantity)
);

CREATE INDEX IF NOT EXISTS idx_product_locations_product
  ON product_locations(product_id, is_primary DESC, pick_priority ASC);

CREATE INDEX IF NOT EXISTS idx_product_locations_location
  ON product_locations(location_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_product_locations_unique
  ON product_locations(product_id, location_id);

CREATE TABLE IF NOT EXISTS inventory_location_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  from_location_id TEXT NULL,
  to_location_id TEXT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase_receive', 'sale_pick', 'transfer', 'restock', 'return_in', 'damage', 'audit_adjustment')),
  reason TEXT NULL,
  reference_type TEXT NULL,
  reference_id TEXT NULL,
  actor_user_id TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (from_location_id) REFERENCES storage_locations(id) ON DELETE SET NULL,
  FOREIGN KEY (to_location_id) REFERENCES storage_locations(id) ON DELETE SET NULL,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (from_location_id IS NOT NULL OR to_location_id IS NOT NULL),
  CHECK (from_location_id IS NULL OR to_location_id IS NULL OR from_location_id <> to_location_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_location_movements_product
  ON inventory_location_movements(product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_location_movements_from
  ON inventory_location_movements(from_location_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_location_movements_to
  ON inventory_location_movements(to_location_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_location_movements_reference
  ON inventory_location_movements(reference_type, reference_id);

INSERT OR IGNORE INTO storage_locations (
  id, code, name, type, parent_id, warehouse_id, status, capacity_units, barcode, sort_order, created_at, updated_at
) VALUES (
  'loc-main-store',
  'MAIN-STORE',
  'Main Store',
  'warehouse',
  NULL,
  (SELECT id FROM warehouses ORDER BY CASE WHEN code IN ('MAIN-WH', 'MAIN') THEN 0 ELSE 1 END, rowid ASC LIMIT 1),
  'active',
  NULL,
  NULL,
  0,
  datetime('now'),
  datetime('now')
);

INSERT OR IGNORE INTO storage_locations (
  id, code, name, type, parent_id, warehouse_id, status, capacity_units, barcode, sort_order, created_at, updated_at
) VALUES (
  'loc-default-shelf',
  'DEFAULT-SHELF',
  'Default Shelf',
  'shelf',
  'loc-main-store',
  (SELECT warehouse_id FROM storage_locations WHERE id = 'loc-main-store'),
  'active',
  NULL,
  NULL,
  10,
  datetime('now'),
  datetime('now')
);

INSERT OR IGNORE INTO product_locations (
  id, product_id, location_id, quantity, reserved_quantity, damaged_quantity,
  is_primary, pick_priority, last_counted_at, created_at, updated_at
)
SELECT
  'pl-default-' || totals.product_id,
  totals.product_id,
  'loc-default-shelf',
  totals.qty_on_hand,
  CASE WHEN totals.qty_reserved > totals.qty_on_hand THEN totals.qty_on_hand ELSE totals.qty_reserved END,
  0,
  1,
  100,
  NULL,
  datetime('now'),
  datetime('now')
FROM (
  SELECT
    ib.product_id,
    COALESCE(SUM(ib.qty_on_hand), 0) as qty_on_hand,
    COALESCE(SUM(ib.qty_reserved), 0) as qty_reserved
  FROM inventory_balances ib
  GROUP BY ib.product_id
) totals
WHERE totals.qty_on_hand > 0
  AND EXISTS (SELECT 1 FROM storage_locations WHERE id = 'loc-default-shelf')
  AND NOT EXISTS (
    SELECT 1 FROM product_locations pl WHERE pl.product_id = totals.product_id
  );
