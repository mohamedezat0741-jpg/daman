CREATE TABLE IF NOT EXISTS loyalty_ledgers (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  points_delta INTEGER NOT NULL,
  points_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_type TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_loyalty_ledgers_customer_created_at
  ON loyalty_ledgers(customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  body_text TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS whatsapp_queue (
  id TEXT PRIMARY KEY,
  recipient_phone TEXT NOT NULL,
  recipient_name TEXT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NULL,
  message_type TEXT NOT NULL,
  message_body TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  queued_at TEXT NOT NULL,
  processed_at TEXT NULL,
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_queue_status_queued_at
  ON whatsapp_queue(status, queued_at ASC);
