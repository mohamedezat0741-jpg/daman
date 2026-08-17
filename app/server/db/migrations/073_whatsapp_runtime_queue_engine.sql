ALTER TABLE whatsapp_queue ADD COLUMN scheduled_at TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN locked_at TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN sent_at TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN failed_reason TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN source_module TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN employee_id TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN shift_date TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN shift_start_time TEXT;

UPDATE whatsapp_queue
SET scheduled_at = COALESCE(scheduled_at, next_attempt_at, queued_at)
WHERE scheduled_at IS NULL;

UPDATE whatsapp_queue
SET sent_at = COALESCE(sent_at, processed_at)
WHERE sent_at IS NULL AND processed_at IS NOT NULL;

UPDATE whatsapp_queue
SET failed_reason = COALESCE(failed_reason, last_error)
WHERE failed_reason IS NULL AND last_error IS NOT NULL;

UPDATE whatsapp_queue
SET source_module = COALESCE(source_module, entity_type, 'system')
WHERE source_module IS NULL OR trim(source_module) = '';

UPDATE whatsapp_queue
SET status = 'sending'
WHERE status = 'processing';

UPDATE whatsapp_queue
SET status = 'scheduled'
WHERE status = 'pending'
  AND scheduled_at IS NOT NULL
  AND queued_at IS NOT NULL
  AND scheduled_at > queued_at;

CREATE INDEX IF NOT EXISTS idx_whatsapp_queue_due_runtime
  ON whatsapp_queue(status, scheduled_at, locked_at, queued_at ASC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_queue_employee_shift
  ON whatsapp_queue(employee_id, shift_date, shift_start_time, message_type);

CREATE TABLE IF NOT EXISTS whatsapp_queue_attempt_logs (
  id TEXT PRIMARY KEY,
  queue_id TEXT NOT NULL,
  attempt_no INTEGER NOT NULL DEFAULT 0,
  lifecycle_status TEXT NOT NULL,
  error_message TEXT NULL,
  created_at TEXT NOT NULL,
  source_module TEXT NULL,
  FOREIGN KEY (queue_id) REFERENCES whatsapp_queue(id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_queue_attempt_logs_queue_time
  ON whatsapp_queue_attempt_logs(queue_id, created_at DESC);

ALTER TABLE whatsapp_message_logs ADD COLUMN queue_id TEXT;
ALTER TABLE whatsapp_message_logs ADD COLUMN attempt_no INTEGER;
ALTER TABLE whatsapp_message_logs ADD COLUMN source_module TEXT;

CREATE INDEX IF NOT EXISTS idx_whatsapp_message_logs_queue_time
  ON whatsapp_message_logs(queue_id, created_at DESC);
