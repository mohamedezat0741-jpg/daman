-- V8.7 Operations Layer + Live Control
CREATE TABLE IF NOT EXISTS attendance_manager_overrides (
  id TEXT PRIMARY KEY,
  decision_id TEXT NULL,
  staff_id TEXT NOT NULL,
  attendance_session_id TEXT NULL,
  request_reason TEXT NOT NULL,
  requested_action TEXT NOT NULL DEFAULT 'allow_once',
  risk_score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  requested_by TEXT NOT NULL,
  resolved_by TEXT NULL,
  resolved_at TEXT NULL,
  resolution_note TEXT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (attendance_session_id) REFERENCES staff_attendance_sessions(id),
  FOREIGN KEY (decision_id) REFERENCES attendance_enforcement_decisions(id)
);
CREATE INDEX IF NOT EXISTS idx_attendance_manager_overrides_status_created ON attendance_manager_overrides(status, created_at);
CREATE INDEX IF NOT EXISTS idx_attendance_manager_overrides_staff ON attendance_manager_overrides(staff_id, created_at);
CREATE INDEX IF NOT EXISTS idx_attendance_events_log_created ON attendance_events_log(created_at);
CREATE INDEX IF NOT EXISTS idx_attendance_events_log_staff_created ON attendance_events_log(staff_id, created_at);
CREATE INDEX IF NOT EXISTS idx_attendance_events_log_enforcement ON attendance_events_log(enforcement_action, created_at);
CREATE INDEX IF NOT EXISTS idx_attendance_fraud_flags_staff_created ON attendance_fraud_flags(staff_id, created_at);
ALTER TABLE attendance_scanner_devices ADD COLUMN last_ip TEXT;
ALTER TABLE attendance_scanner_devices ADD COLUMN app_instance_id TEXT;
ALTER TABLE attendance_scanner_devices ADD COLUMN trust_note TEXT;
