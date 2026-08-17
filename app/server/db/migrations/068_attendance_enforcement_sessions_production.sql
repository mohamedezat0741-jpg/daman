-- V8.6.6 Attendance Enforcement + Sessions + Production Hardening

CREATE TABLE IF NOT EXISTS attendance_enforcement_decisions (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  attendance_session_id TEXT,
  source TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  risk_score INTEGER NOT NULL DEFAULT 0,
  enforcement_action TEXT NOT NULL CHECK (enforcement_action IN ('allow','review','approval_required','block')),
  blocked INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  device_id TEXT,
  credential_id TEXT,
  qr_card_id TEXT,
  actor_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (staff_id) REFERENCES staff(id)
);
CREATE INDEX IF NOT EXISTS idx_attendance_enforcement_staff_time ON attendance_enforcement_decisions(staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_enforcement_action ON attendance_enforcement_decisions(enforcement_action, blocked, created_at DESC);

CREATE TABLE IF NOT EXISTS attendance_events_log (
  id TEXT PRIMARY KEY,
  staff_id TEXT,
  attendance_session_id TEXT,
  source TEXT NOT NULL,
  direction TEXT CHECK (direction IS NULL OR direction IN ('IN','OUT')),
  event_action TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  enforcement_action TEXT NOT NULL DEFAULT 'allow',
  blocked INTEGER NOT NULL DEFAULT 0,
  decision_reason TEXT,
  device_id TEXT,
  credential_id TEXT,
  qr_card_id TEXT,
  actor_user_id TEXT NOT NULL,
  raw_payload_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_attendance_events_staff_time ON attendance_events_log(staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_events_session ON attendance_events_log(attendance_session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_events_action ON attendance_events_log(event_action, blocked, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_sessions_open_guard
  ON staff_attendance_sessions(staff_id, checked_out_at, checked_in_at DESC);

ALTER TABLE attendance_scanner_devices ADD COLUMN fingerprint_json TEXT;
ALTER TABLE attendance_scanner_devices ADD COLUMN blocked_by TEXT;
ALTER TABLE attendance_scanner_devices ADD COLUMN blocked_at TEXT;
ALTER TABLE attendance_scanner_devices ADD COLUMN block_reason TEXT;

ALTER TABLE whatsapp_queue ADD COLUMN next_attempt_at TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;
ALTER TABLE whatsapp_queue ADD COLUMN dedupe_key TEXT;
CREATE INDEX IF NOT EXISTS idx_whatsapp_queue_retry_due ON whatsapp_queue(status, next_attempt_at, queued_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_queue_dedupe_active
  ON whatsapp_queue(dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('pending','processing','retrying');
