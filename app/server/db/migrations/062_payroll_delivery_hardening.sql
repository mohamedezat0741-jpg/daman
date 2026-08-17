-- V8.4 Payroll Delivery Hardening
-- Official export/correction metadata for payroll runs.

ALTER TABLE staff_payroll_runs ADD COLUMN run_type TEXT NOT NULL DEFAULT 'regular';
ALTER TABLE staff_payroll_runs ADD COLUMN correction_of_run_id TEXT NULL;
ALTER TABLE staff_payroll_runs ADD COLUMN correction_reason TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_staff_payroll_runs_correction
  ON staff_payroll_runs(correction_of_run_id, run_type);
