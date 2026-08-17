CREATE TABLE IF NOT EXISTS intelligence_replay_locks (
  log_id TEXT PRIMARY KEY,
  locked_by TEXT NOT NULL,
  locked_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_intelligence_replay_locks_locked_at
  ON intelligence_replay_locks(locked_at DESC);
