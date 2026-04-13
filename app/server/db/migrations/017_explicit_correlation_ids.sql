ALTER TABLE audit_logs ADD COLUMN correlation_id TEXT NULL;
ALTER TABLE financial_ledger_entries ADD COLUMN correlation_id TEXT NULL;
ALTER TABLE financial_control_actions ADD COLUMN correlation_id TEXT NULL;
ALTER TABLE financial_adjustments ADD COLUMN correlation_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_correlation_created
  ON audit_logs(correlation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_correlation_created
  ON financial_ledger_entries(correlation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_control_correlation_created
  ON financial_control_actions(correlation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_adjustments_correlation_created
  ON financial_adjustments(correlation_id, created_at DESC);
