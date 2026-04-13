CREATE TABLE IF NOT EXISTS whatsapp_message_logs (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NULL,
  recipient_name TEXT NULL,
  recipient_phone TEXT NOT NULL,
  message_type TEXT NOT NULL,
  message_body TEXT NOT NULL,
  whatsapp_message_id TEXT NULL,
  status TEXT NOT NULL,
  error_message TEXT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT NULL,
  actor_user_id TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_message_logs_created_at
  ON whatsapp_message_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_message_logs_recipient_phone
  ON whatsapp_message_logs(recipient_phone);
