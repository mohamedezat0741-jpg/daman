-- Migration 090: Approval action execution orchestration
CREATE TABLE IF NOT EXISTS approval_action_executions (
  id TEXT PRIMARY KEY,
  approval_request_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  action_label TEXT,
  executed_by TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'success',
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_approval_action_executions_request_id ON approval_action_executions(approval_request_id);
CREATE INDEX IF NOT EXISTS idx_approval_action_executions_status ON approval_action_executions(status);
