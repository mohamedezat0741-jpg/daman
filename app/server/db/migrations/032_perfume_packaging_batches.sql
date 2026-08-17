CREATE TABLE IF NOT EXISTS perfume_packaging_batches (
  id TEXT PRIMARY KEY,
  size_id TEXT NOT NULL,
  component_type TEXT NOT NULL CHECK(component_type IN ('bottle','sprayer','cap','box','label')),
  supplier_name TEXT,
  batch_no TEXT,
  purchase_date TEXT,
  unit_cost REAL NOT NULL DEFAULT 0,
  purchased_units REAL NOT NULL DEFAULT 0,
  remaining_units REAL NOT NULL DEFAULT 0,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (size_id) REFERENCES perfume_sizes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_perfume_packaging_batches_size ON perfume_packaging_batches(size_id, component_type, is_active, is_default);
