CREATE TABLE IF NOT EXISTS intelligence_execution_locks (
  execution_key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  entity_type TEXT NULL,
  entity_id TEXT NULL,
  log_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
  locked_by TEXT NULL,
  locked_at TEXT NOT NULL,
  completed_at TEXT NULL,
  failed_at TEXT NULL,
  error_message TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_intelligence_execution_locks_scope
  ON intelligence_execution_locks(scope, status, locked_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_actor_created
  ON intelligence_logs(actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_machine_created
  ON intelligence_logs(machine_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_cashbox_created
  ON intelligence_logs(cashbox_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_entity_created
  ON intelligence_logs(entity_type, entity_id, created_at DESC);
