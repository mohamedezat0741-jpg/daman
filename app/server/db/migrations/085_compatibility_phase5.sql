PRAGMA foreign_keys = ON;

-- Phase 5: Runtime confidence events and compatibility event log

CREATE TABLE IF NOT EXISTS compatibility_confidence_events (
  id TEXT PRIMARY KEY,
  source_product_id TEXT NOT NULL,
  target_product_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  delta REAL NOT NULL DEFAULT 0 CHECK (delta >= -1 AND delta <= 1),
  reason TEXT NULL,
  reference_type TEXT NULL,
  reference_id TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (source_product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (target_product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_compat_confidence_events_pair
  ON compatibility_confidence_events(source_product_id, target_product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS compatibility_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  actor_user_id TEXT NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_compat_events_type
  ON compatibility_events(event_type, created_at DESC);
