CREATE TABLE IF NOT EXISTS perfume_production_reconciliations (
  id TEXT PRIMARY KEY,
  production_id TEXT NOT NULL UNIQUE,
  actual_quantity_bottles REAL NOT NULL,
  actual_output_ml REAL NOT NULL,
  actual_loss_ml REAL NOT NULL,
  inventory_adjustment_qty REAL NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  FOREIGN KEY (production_id) REFERENCES perfume_production_batches_v2(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_perfume_production_reconciliations_created
  ON perfume_production_reconciliations(created_at DESC);
