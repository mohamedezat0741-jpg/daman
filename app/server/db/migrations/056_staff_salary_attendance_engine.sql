-- V8.3.1 Salary + Attendance Engine
-- Salary is now calculated from attendance days and hours, not only a flat hourly estimate.

CREATE TABLE IF NOT EXISTS staff_salary_configs (
  staff_id TEXT PRIMARY KEY,
  salary_mode TEXT NOT NULL DEFAULT 'days_hours' CHECK (salary_mode IN ('fixed_monthly', 'days', 'hours', 'days_hours')),
  base_salary REAL NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  working_days_per_month INTEGER NOT NULL DEFAULT 26 CHECK (working_days_per_month BETWEEN 1 AND 31),
  working_hours_per_day REAL NOT NULL DEFAULT 8 CHECK (working_hours_per_day > 0 AND working_hours_per_day <= 24),
  overtime_multiplier REAL NOT NULL DEFAULT 1.25 CHECK (overtime_multiplier >= 1),
  absence_policy TEXT NOT NULL DEFAULT 'deduct_daily_rate' CHECK (absence_policy IN ('none', 'deduct_daily_rate')),
  late_policy TEXT NOT NULL DEFAULT 'deduct_hourly_rate' CHECK (late_policy IN ('none', 'deduct_hourly_rate')),
  updated_by TEXT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (updated_by) REFERENCES users(id)
);

INSERT OR IGNORE INTO staff_salary_configs (
  staff_id, salary_mode, base_salary, working_days_per_month, working_hours_per_day, overtime_multiplier, absence_policy, late_policy, updated_at
)
SELECT id, 'days_hours', COALESCE(base_salary, 0), 26, 8, 1.25, 'deduct_daily_rate', 'deduct_hourly_rate', COALESCE(updated_at, created_at, datetime('now'))
FROM staff;

CREATE INDEX IF NOT EXISTS idx_staff_shift_assignments_staff_assigned
  ON staff_shift_assignments(staff_id, assigned_at DESC);
