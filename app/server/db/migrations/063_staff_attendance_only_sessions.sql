-- V8.5 Staff Attendance Desk for non-cashbox employees
CREATE TABLE IF NOT EXISTS staff_attendance_sessions (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  checked_in_at TEXT NOT NULL,
  checked_out_at TEXT,
  checked_in_by TEXT NOT NULL,
  checked_out_by TEXT,
  mode TEXT NOT NULL DEFAULT 'attendance_only',
  note TEXT,
  is_test_session INTEGER NOT NULL DEFAULT 0,
  min_payroll_minutes INTEGER NOT NULL DEFAULT 30,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (staff_id) REFERENCES staff(id)
);
CREATE INDEX IF NOT EXISTS idx_staff_attendance_sessions_staff_open ON staff_attendance_sessions(staff_id, checked_out_at);
CREATE INDEX IF NOT EXISTS idx_staff_attendance_sessions_period ON staff_attendance_sessions(checked_in_at, checked_out_at);
