CREATE TABLE IF NOT EXISTS executive_copilot_final_snapshots (
  id TEXT PRIMARY KEY,
  overall_status TEXT NOT NULL,
  company_score REAL NOT NULL DEFAULT 0,
  executive_summary TEXT NOT NULL,
  next_best_action_json TEXT NOT NULL DEFAULT '{}',
  top_risks_json TEXT NOT NULL DEFAULT '[]',
  top_opportunities_json TEXT NOT NULL DEFAULT '[]',
  top_decision_json TEXT NOT NULL DEFAULT '{}',
  top_alert_group_json TEXT NOT NULL DEFAULT '{}',
  workforce_summary_json TEXT NOT NULL DEFAULT '{}',
  customer_summary_json TEXT NOT NULL DEFAULT '{}',
  marketing_summary_json TEXT NOT NULL DEFAULT '{}',
  data_quality_json TEXT NOT NULL DEFAULT '{}',
  confidence_score REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_executive_copilot_final_snapshots_created
  ON executive_copilot_final_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS executive_copilot_final_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_executive_copilot_final_events_type_created
  ON executive_copilot_final_events(event_type, created_at DESC);
