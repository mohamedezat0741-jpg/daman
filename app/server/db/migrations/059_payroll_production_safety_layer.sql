-- V8.3.5 Payroll Production Safety Layer
-- Adds immutable audit fields, partial payment tracking, and payment event history.

ALTER TABLE staff_payroll_runs ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid';
ALTER TABLE staff_payroll_runs ADD COLUMN outstanding_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE staff_payroll_runs ADD COLUMN locked_snapshot_json TEXT NULL;
ALTER TABLE staff_payroll_runs ADD COLUMN locked_at TEXT NULL;
ALTER TABLE staff_payroll_runs ADD COLUMN formula_version TEXT NOT NULL DEFAULT 'staff-payroll-v8.3.5';

ALTER TABLE staff_payroll_items ADD COLUMN formula_version TEXT NOT NULL DEFAULT 'staff-payroll-v8.3.5';
ALTER TABLE staff_payroll_items ADD COLUMN locked_snapshot_json TEXT NULL;

CREATE TABLE IF NOT EXISTS staff_payroll_payment_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  cashbox_id TEXT NULL,
  transaction_id TEXT NULL,
  amount REAL NOT NULL DEFAULT 0,
  payment_ref TEXT NULL,
  paid_by TEXT NOT NULL,
  paid_at TEXT NOT NULL,
  actor_staff_id TEXT NULL,
  snapshot_json TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES staff_payroll_runs(id),
  FOREIGN KEY (paid_by) REFERENCES users(id),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (actor_staff_id) REFERENCES staff(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_payroll_payment_events_run
  ON staff_payroll_payment_events(run_id, paid_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_payroll_payment_events_transaction
  ON staff_payroll_payment_events(transaction_id)
  WHERE transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_staff_payroll_runs_payment_status
  ON staff_payroll_runs(payment_status, status);
