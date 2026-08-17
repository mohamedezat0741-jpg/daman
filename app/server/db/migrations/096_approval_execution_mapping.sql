-- Migration 096: approval execution mappings

CREATE TABLE IF NOT EXISTS approval_execution_mappings (
  id TEXT PRIMARY KEY,
  approval_request_id TEXT NOT NULL,
  draft_id TEXT,
  plan_id TEXT,
  draft_type TEXT,
  action_type TEXT,
  execution_mode TEXT,
  risk_policy TEXT,
  status TEXT NOT NULL,
  reason TEXT,
  result_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_approval_execution_mappings_approval_request_id ON approval_execution_mappings(approval_request_id);
CREATE INDEX IF NOT EXISTS idx_approval_execution_mappings_draft_id ON approval_execution_mappings(draft_id);
CREATE INDEX IF NOT EXISTS idx_approval_execution_mappings_status ON approval_execution_mappings(status);

CREATE TABLE IF NOT EXISTS approval_execution_mapping_events (
  id TEXT PRIMARY KEY,
  mapping_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_approval_execution_mapping_events_mapping_id ON approval_execution_mapping_events(mapping_id);
