ALTER TABLE service_machine_reconciliations ADD COLUMN decision_action TEXT NOT NULL DEFAULT 'review_only';
ALTER TABLE service_machine_reconciliations ADD COLUMN decision_status TEXT NOT NULL DEFAULT 'review';
ALTER TABLE service_machine_reconciliations ADD COLUMN decision_reason TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN apply_to_system INTEGER NOT NULL DEFAULT 0;
ALTER TABLE service_machine_reconciliations ADD COLUMN balance_adjustment_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE service_machine_reconciliations ADD COLUMN machine_balance_before REAL NOT NULL DEFAULT 0;
ALTER TABLE service_machine_reconciliations ADD COLUMN machine_balance_after REAL NOT NULL DEFAULT 0;
ALTER TABLE service_machine_reconciliations ADD COLUMN journal_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_service_machine_reconciliations_decision_status
  ON service_machine_reconciliations(decision_status);
