CREATE TABLE IF NOT EXISTS drawer_reconciliations (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE,
  cashbox_id TEXT NOT NULL,
  expected_amount REAL NOT NULL,
  actual_amount REAL NOT NULL,
  difference_amount REAL NOT NULL,
  status TEXT NOT NULL,
  reason TEXT NULL,
  adjustment_id TEXT NULL,
  breakdown_json TEXT NULL,
  correlation_id TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES drawer_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_drawer_reconciliations_cashbox_created_at
  ON drawer_reconciliations(cashbox_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_drawer_reconciliations_status
  ON drawer_reconciliations(status);

CREATE INDEX IF NOT EXISTS idx_drawer_reconciliations_correlation
  ON drawer_reconciliations(correlation_id);
