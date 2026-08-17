PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS runtime_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  source_module TEXT NOT NULL DEFAULT 'runtime',
  aggregate_type TEXT NULL,
  aggregate_id TEXT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  payload_json TEXT NOT NULL DEFAULT '{}',
  processed_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_runtime_events_created_at
  ON runtime_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_runtime_events_unprocessed
  ON runtime_events(processed_at, created_at DESC);
