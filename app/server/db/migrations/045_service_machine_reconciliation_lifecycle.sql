ALTER TABLE service_machine_reconciliations ADD COLUMN period_start_at TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN period_end_at TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN first_sale_at TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN last_sale_at TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN review_status TEXT NOT NULL DEFAULT 'closed';
ALTER TABLE service_machine_reconciliations ADD COLUMN resolved_at TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN resolved_by TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN resolution_note TEXT NULL;
ALTER TABLE service_machine_reconciliations ADD COLUMN resolution_journal_id TEXT NULL;

UPDATE service_machine_reconciliations
SET review_status = CASE
  WHEN decision_status = 'review_pending' THEN 'pending'
  WHEN decision_status = 'review_rejected' THEN 'rejected'
  WHEN apply_to_system = 1 THEN 'approved'
  ELSE 'closed'
END
WHERE review_status IS NULL OR review_status = 'closed';

UPDATE service_machine_reconciliations
SET period_end_at = COALESCE(period_end_at, created_at)
WHERE period_end_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_service_machine_reconciliations_period
  ON service_machine_reconciliations(machine_id, period_end_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_machine_reconciliations_review_status
  ON service_machine_reconciliations(machine_id, review_status);
