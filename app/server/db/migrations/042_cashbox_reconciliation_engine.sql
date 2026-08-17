CREATE TABLE IF NOT EXISTS cashbox_reconciliations (
  id TEXT PRIMARY KEY,
  cashbox_id TEXT NOT NULL,
  expected_amount REAL NOT NULL DEFAULT 0,
  actual_amount REAL NOT NULL DEFAULT 0,
  difference_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('balanced', 'shortage', 'overage')),
  reason TEXT NULL,
  journal_id TEXT NULL,
  movement_id TEXT NULL,
  correlation_id TEXT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (journal_id) REFERENCES financial_journal_entries(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_cashbox_reconciliations_cashbox_created
  ON cashbox_reconciliations(cashbox_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cashbox_reconciliations_status
  ON cashbox_reconciliations(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cashbox_reconciliations_correlation
  ON cashbox_reconciliations(correlation_id, created_at DESC);

ALTER TABLE drawer_reconciliations ADD COLUMN journal_id TEXT NULL;
ALTER TABLE drawer_reconciliations ADD COLUMN movement_id TEXT NULL;
