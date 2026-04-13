CREATE TABLE IF NOT EXISTS perfume_brands (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS perfume_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand_id TEXT NULL,
  category TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  notes TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (brand_id) REFERENCES perfume_brands(id)
);

CREATE TABLE IF NOT EXISTS perfume_sizes (
  id TEXT PRIMARY KEY,
  perfume_id TEXT NOT NULL,
  size_ml REAL NOT NULL,
  barcode TEXT NOT NULL UNIQUE,
  price REAL NOT NULL DEFAULT 0,
  product_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (perfume_id) REFERENCES perfume_items(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS perfume_raw_materials_v2 (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  material_type TEXT NOT NULL,
  unit_name TEXT NOT NULL DEFAULT 'ml',
  cost_per_ml REAL NOT NULL DEFAULT 0,
  stock_ml REAL NOT NULL DEFAULT 0,
  min_stock_ml REAL NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS perfume_formulas_v2 (
  id TEXT PRIMARY KEY,
  perfume_id TEXT NOT NULL UNIQUE,
  cost_per_ml REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (perfume_id) REFERENCES perfume_items(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS perfume_formula_lines_v2 (
  id TEXT PRIMARY KEY,
  formula_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  percentage REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (formula_id) REFERENCES perfume_formulas_v2(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES perfume_raw_materials_v2(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_perfume_formula_lines_unique ON perfume_formula_lines_v2(formula_id, material_id);

CREATE TABLE IF NOT EXISTS perfume_production_batches_v2 (
  id TEXT PRIMARY KEY,
  perfume_id TEXT NOT NULL,
  size_id TEXT NOT NULL,
  batch_no TEXT NOT NULL UNIQUE,
  quantity_bottles REAL NOT NULL,
  produced_ml REAL NOT NULL,
  total_cost REAL NOT NULL,
  cost_per_ml REAL NOT NULL,
  unit_cost REAL NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (perfume_id) REFERENCES perfume_items(id),
  FOREIGN KEY (size_id) REFERENCES perfume_sizes(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS perfume_production_consumptions_v2 (
  id TEXT PRIMARY KEY,
  production_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  consumed_ml REAL NOT NULL,
  cost_snapshot REAL NOT NULL,
  FOREIGN KEY (production_id) REFERENCES perfume_production_batches_v2(id) ON DELETE CASCADE,
  FOREIGN KEY (material_id) REFERENCES perfume_raw_materials_v2(id)
);

CREATE TABLE IF NOT EXISTS perfume_recommendations_v2 (
  id TEXT PRIMARY KEY,
  perfume_id TEXT NOT NULL,
  recommended_perfume_id TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 1,
  reason TEXT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (perfume_id) REFERENCES perfume_items(id) ON DELETE CASCADE,
  FOREIGN KEY (recommended_perfume_id) REFERENCES perfume_items(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_perfume_recommendations_unique ON perfume_recommendations_v2(perfume_id, recommended_perfume_id);
