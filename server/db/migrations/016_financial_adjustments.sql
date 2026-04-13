CREATE TABLE IF NOT EXISTS financial_adjustments (
  id TEXT PRIMARY KEY,
  adjustment_kind TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  entry_direction TEXT NOT NULL,
  amount REAL NOT NULL,
  ref_type TEXT NOT NULL,
  reference_code TEXT NULL,
  note TEXT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_financial_adjustments_kind_created
  ON financial_adjustments(adjustment_kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_adjustments_target
  ON financial_adjustments(target_type, target_id, created_at DESC);
