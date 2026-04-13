CREATE TABLE IF NOT EXISTS financial_integrity_snapshots (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  critical_count INTEGER NOT NULL DEFAULT 0,
  warning_count INTEGER NOT NULL DEFAULT 0,
  mismatch_count INTEGER NOT NULL DEFAULT 0,
  issue_count INTEGER NOT NULL DEFAULT 0,
  unmapped_entry_count INTEGER NOT NULL DEFAULT 0,
  integrity_violation_count INTEGER NOT NULL DEFAULT 0,
  missing_correlation_count INTEGER NOT NULL DEFAULT 0,
  negative_cashbox_count INTEGER NOT NULL DEFAULT 0,
  negative_wallet_count INTEGER NOT NULL DEFAULT 0,
  open_drawer_count INTEGER NOT NULL DEFAULT 0,
  skipped_financial_control_count INTEGER NOT NULL DEFAULT 0,
  report_json TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_financial_integrity_snapshots_created_at
  ON financial_integrity_snapshots(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_integrity_snapshots_severity
  ON financial_integrity_snapshots(critical_count DESC, warning_count DESC, created_at DESC);
