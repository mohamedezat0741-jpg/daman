-- V8.6 Attendance Identity Methods: QR+PIN + Fingerprint Sync
-- Important: device logs do not post directly to payroll. They become attendance sessions first.

ALTER TABLE staff_attendance_sessions ADD COLUMN attendance_source TEXT DEFAULT 'manual';
ALTER TABLE staff_attendance_sessions ADD COLUMN source_confidence INTEGER DEFAULT 40;
ALTER TABLE staff_attendance_sessions ADD COLUMN device_id TEXT;
ALTER TABLE staff_attendance_sessions ADD COLUMN credential_id TEXT;
ALTER TABLE staff_attendance_sessions ADD COLUMN biometric_log_id TEXT;
ALTER TABLE staff_attendance_sessions ADD COLUMN fraud_flags_json TEXT;
ALTER TABLE staff_attendance_sessions ADD COLUMN method_note TEXT;

CREATE TABLE IF NOT EXISTS staff_attendance_credentials (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('qr_pin')),
  qr_code TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','rotated')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rotated_at TEXT,
  FOREIGN KEY (staff_id) REFERENCES staff(id)
);
CREATE INDEX IF NOT EXISTS idx_staff_attendance_credentials_staff ON staff_attendance_credentials(staff_id, status);

CREATE TABLE IF NOT EXISTS attendance_devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  device_type TEXT NOT NULL DEFAULT 'fingerprint' CHECK (device_type IN ('fingerprint','face','card','hybrid')),
  location TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','offline','disabled')),
  last_sync_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS staff_biometric_device_mappings (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  external_staff_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(device_id, external_staff_id),
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (device_id) REFERENCES attendance_devices(id)
);
CREATE INDEX IF NOT EXISTS idx_staff_biometric_mappings_staff ON staff_biometric_device_mappings(staff_id, status);

CREATE TABLE IF NOT EXISTS biometric_attendance_logs (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  external_staff_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('IN','OUT')),
  occurred_at TEXT NOT NULL,
  raw_payload_json TEXT,
  processed INTEGER NOT NULL DEFAULT 0,
  processed_at TEXT,
  attendance_session_id TEXT,
  processing_error TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(device_id, external_staff_id, direction, occurred_at),
  FOREIGN KEY (device_id) REFERENCES attendance_devices(id)
);
CREATE INDEX IF NOT EXISTS idx_biometric_logs_processing ON biometric_attendance_logs(processed, occurred_at);
CREATE INDEX IF NOT EXISTS idx_biometric_logs_device_staff ON biometric_attendance_logs(device_id, external_staff_id, occurred_at);

CREATE TABLE IF NOT EXISTS attendance_fraud_flags (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  attendance_session_id TEXT,
  biometric_log_id TEXT,
  severity TEXT NOT NULL CHECK (severity IN ('info','warning','critical')),
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed','dismissed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  FOREIGN KEY (staff_id) REFERENCES staff(id)
);
CREATE INDEX IF NOT EXISTS idx_attendance_fraud_flags_staff ON attendance_fraud_flags(staff_id, status, created_at);
