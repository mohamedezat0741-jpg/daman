-- V8.3.3 Final Payroll Run System
-- Payroll is no longer a live estimate only. It is a controlled run: draft -> approved -> paid.

CREATE TABLE IF NOT EXISTS staff_payroll_runs (
  id TEXT PRIMARY KEY,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  staff_count INTEGER NOT NULL DEFAULT 0,
  gross_total REAL NOT NULL DEFAULT 0,
  additions_total REAL NOT NULL DEFAULT 0,
  deductions_total REAL NOT NULL DEFAULT 0,
  net_total REAL NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_by TEXT NULL,
  approved_at TEXT NULL,
  paid_by TEXT NULL,
  paid_at TEXT NULL,
  payment_ref TEXT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  FOREIGN KEY (paid_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS staff_payroll_items (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  staff_id TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  salary_mode TEXT NOT NULL,
  base_salary REAL NOT NULL DEFAULT 0,
  daily_rate REAL NOT NULL DEFAULT 0,
  hourly_rate REAL NOT NULL DEFAULT 0,
  worked_days REAL NOT NULL DEFAULT 0,
  expected_days REAL NOT NULL DEFAULT 0,
  absence_days REAL NOT NULL DEFAULT 0,
  hours_worked REAL NOT NULL DEFAULT 0,
  expected_hours REAL NOT NULL DEFAULT 0,
  overtime_hours REAL NOT NULL DEFAULT 0,
  base_amount REAL NOT NULL DEFAULT 0,
  overtime_amount REAL NOT NULL DEFAULT 0,
  additions REAL NOT NULL DEFAULT 0,
  deductions REAL NOT NULL DEFAULT 0,
  attendance_penalty REAL NOT NULL DEFAULT 0,
  gross_amount REAL NOT NULL DEFAULT 0,
  net_salary REAL NOT NULL DEFAULT 0,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES staff_payroll_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  UNIQUE (run_id, staff_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_payroll_runs_period_status
  ON staff_payroll_runs(period_start DESC, period_end DESC, status);

CREATE INDEX IF NOT EXISTS idx_staff_payroll_items_staff_run
  ON staff_payroll_items(staff_id, run_id);
