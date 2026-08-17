CREATE TABLE IF NOT EXISTS intelligence_logs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  source TEXT NOT NULL,
  actor_user_id TEXT NULL,
  session_id TEXT NULL,
  cashbox_id TEXT NULL,
  machine_id TEXT NULL,
  entity_type TEXT NULL,
  entity_id TEXT NULL,
  amount REAL NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'review', 'approval_required', 'block')),
  reasons_json TEXT NULL,
  signals_json TEXT NULL,
  payload_json TEXT NULL,
  replay_payload_json TEXT NULL,
  approval_status TEXT NOT NULL DEFAULT 'not_required' CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected', 'replayed')),
  approval_requested_at TEXT NULL,
  approval_resolved_at TEXT NULL,
  approval_resolved_by TEXT NULL,
  replayed_at TEXT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_event
  ON intelligence_logs(event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_actor
  ON intelligence_logs(actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_entity
  ON intelligence_logs(entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_decision
  ON intelligence_logs(decision, approval_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_intelligence_logs_correlation
  ON intelligence_logs(actor_user_id, cashbox_id, machine_id, session_id, created_at DESC);
