CREATE TABLE IF NOT EXISTS financial_integrity_violations (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  entity_type TEXT NULL,
  entity_id TEXT NULL,
  ref_type TEXT NULL,
  correlation_id TEXT NULL,
  message TEXT NOT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_financial_integrity_violations_created_at
  ON financial_integrity_violations(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_integrity_violations_correlation
  ON financial_integrity_violations(correlation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_integrity_violations_entity
  ON financial_integrity_violations(entity_type, entity_id, created_at DESC);
