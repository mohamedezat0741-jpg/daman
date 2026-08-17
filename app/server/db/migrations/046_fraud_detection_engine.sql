CREATE TABLE IF NOT EXISTS fraud_flags (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  rule_key TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  title TEXT NOT NULL,
  details TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NULL,
  created_by TEXT NULL,
  resolved_at TEXT NULL,
  resolved_by TEXT NULL,
  resolution_note TEXT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (resolved_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_fraud_flags_entity_status
  ON fraud_flags(entity_type, entity_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fraud_flags_rule_status
  ON fraud_flags(rule_key, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fraud_flags_severity_status
  ON fraud_flags(severity, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fraud_flags_open_unique
  ON fraud_flags(entity_type, entity_id, rule_key)
  WHERE status = 'open';
