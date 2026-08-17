-- Migration 088: Backup & Recovery Runtime
CREATE TABLE IF NOT EXISTS backup_records (
  id TEXT PRIMARY KEY,
  backup_path TEXT NOT NULL UNIQUE,
  backup_type TEXT NOT NULL DEFAULT 'full',
  reason TEXT,
  db_size_bytes INTEGER NOT NULL,
  checksum TEXT NOT NULL,
  migration_count INTEGER NOT NULL,
  runtime_health_status TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified_at TEXT,
  status TEXT NOT NULL DEFAULT 'created',
  error_message TEXT,
  CONSTRAINT valid_status CHECK (status IN ('created', 'verified', 'failed', 'restored', 'deleted'))
);

CREATE INDEX IF NOT EXISTS idx_backup_status ON backup_records(status);
CREATE INDEX IF NOT EXISTS idx_backup_created_at ON backup_records(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_backup_verified_at ON backup_records(verified_at);

CREATE TABLE IF NOT EXISTS restore_records (
  id TEXT PRIMARY KEY,
  backup_id TEXT NOT NULL,
  restore_mode TEXT NOT NULL DEFAULT 'full',
  status TEXT NOT NULL DEFAULT 'started',
  started_at TEXT NOT NULL,
  completed_at TEXT,
  actor_user_id TEXT NOT NULL,
  error_message TEXT,
  CONSTRAINT valid_restore_status CHECK (status IN ('started', 'in_progress', 'completed', 'failed', 'rolled_back')),
  FOREIGN KEY (backup_id) REFERENCES backup_records(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_restore_backup_id ON restore_records(backup_id);
CREATE INDEX IF NOT EXISTS idx_restore_status ON restore_records(status);
CREATE INDEX IF NOT EXISTS idx_restore_started_at ON restore_records(started_at DESC);
