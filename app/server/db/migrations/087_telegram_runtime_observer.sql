-- Migration 087: Telegram runtime observer delivery log
CREATE TABLE IF NOT EXISTS telegram_delivery_log (
  id TEXT PRIMARY KEY,
  runtime_event_id TEXT,
  chat_id TEXT NOT NULL,
  status TEXT NOT NULL,
  response_json TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(runtime_event_id, chat_id)
);
CREATE INDEX IF NOT EXISTS idx_telegram_delivery_runtime_event ON telegram_delivery_log(runtime_event_id);
