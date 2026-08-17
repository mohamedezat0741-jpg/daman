CREATE TABLE IF NOT EXISTS staff_work_schedules (
  staff_id TEXT PRIMARY KEY,
  work_days_json TEXT NOT NULL DEFAULT '[]',
  shift_start_time TEXT NOT NULL DEFAULT '09:00',
  shift_end_time TEXT NOT NULL DEFAULT '17:00',
  send_qr_minutes_before INTEGER NOT NULL DEFAULT 30,
  auto_qr_enabled INTEGER NOT NULL DEFAULT 0,
  whatsapp_phone TEXT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (updated_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS staff_schedule_qr_deliveries (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  work_date TEXT NOT NULL,
  shift_start_time TEXT NOT NULL,
  shift_end_time TEXT NOT NULL,
  delivery_at TEXT NOT NULL,
  delivery_key TEXT NOT NULL UNIQUE,
  queue_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TEXT NOT NULL,
  sent_at TEXT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (queue_id) REFERENCES whatsapp_queue(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_work_schedules_auto_qr
  ON staff_work_schedules(auto_qr_enabled, shift_start_time);

CREATE INDEX IF NOT EXISTS idx_staff_schedule_qr_deliveries_staff_date
  ON staff_schedule_qr_deliveries(staff_id, work_date DESC);
