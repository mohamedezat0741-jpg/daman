-- V8.3.4 Payroll Payment Integration
-- Approved payroll runs now create a real controlled cashbox/ledger movement when paid.

ALTER TABLE staff_payroll_runs ADD COLUMN payment_cashbox_id TEXT NULL;
ALTER TABLE staff_payroll_runs ADD COLUMN payment_method TEXT NULL DEFAULT 'cash';
ALTER TABLE staff_payroll_runs ADD COLUMN payment_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE staff_payroll_runs ADD COLUMN paid_transaction_id TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_payroll_runs_paid_transaction
  ON staff_payroll_runs(paid_transaction_id)
  WHERE paid_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_staff_payroll_runs_payment_cashbox
  ON staff_payroll_runs(payment_cashbox_id, status);
