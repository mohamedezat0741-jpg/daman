-- V8.6.5 Attendance Scanner + WhatsApp + Anti-Fraud gap closure
CREATE TABLE IF NOT EXISTS attendance_scanner_devices (
  id TEXT PRIMARY KEY,
  device_key TEXT NOT NULL UNIQUE,
  label TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','trusted','blocked')),
  first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TEXT,
  trusted_by TEXT,
  trusted_at TEXT,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_attendance_scanner_devices_status ON attendance_scanner_devices(status, last_seen_at DESC);
