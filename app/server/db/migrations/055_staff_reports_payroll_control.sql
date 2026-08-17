-- V8.3 Staff Reports + Attendance Payroll Control
-- This is payroll control input, not full payroll finalization yet.

CREATE TABLE IF NOT EXISTS staff_payroll_adjustments (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('deduction', 'fine', 'bonus', 'allowance')),
  amount REAL NOT NULL CHECK (amount >= 0),
  reason TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  voided_at TEXT NULL,
  voided_by TEXT NULL,
  void_reason TEXT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (voided_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_payroll_adjustments_staff_date
  ON staff_payroll_adjustments(staff_id, effective_date DESC, created_at DESC)
  WHERE voided_at IS NULL;
