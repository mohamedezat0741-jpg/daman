-- Migration 097: Controlled manual execution handoff

CREATE TABLE IF NOT EXISTS manual_execution_handoffs (
  id TEXT PRIMARY KEY,
  mapping_id TEXT NOT NULL,
  approval_request_id TEXT NOT NULL,
  draft_id TEXT,
  plan_id TEXT,
  handoff_type TEXT NOT NULL,
  target_module TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK(status IN ('prepared', 'opened', 'completed_manually', 'cancelled', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_manual_execution_handoffs_mapping
  ON manual_execution_handoffs(mapping_id);

CREATE INDEX IF NOT EXISTS idx_manual_execution_handoffs_approval
  ON manual_execution_handoffs(approval_request_id);

CREATE INDEX IF NOT EXISTS idx_manual_execution_handoffs_draft
  ON manual_execution_handoffs(draft_id);

CREATE INDEX IF NOT EXISTS idx_manual_execution_handoffs_status
  ON manual_execution_handoffs(status, created_at);

CREATE TABLE IF NOT EXISTS manual_execution_handoff_events (
  id TEXT PRIMARY KEY,
  handoff_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_manual_execution_handoff_events_handoff
  ON manual_execution_handoff_events(handoff_id, created_at);
