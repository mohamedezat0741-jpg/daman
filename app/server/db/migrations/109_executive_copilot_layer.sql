CREATE TABLE IF NOT EXISTS executive_copilot_briefs (
  id TEXT PRIMARY KEY,
  brief_type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  overall_health_score REAL NOT NULL DEFAULT 0,
  top_risk_json TEXT NOT NULL DEFAULT '{}',
  top_decision_json TEXT NOT NULL DEFAULT '{}',
  next_best_action_json TEXT NOT NULL DEFAULT '{}',
  supporting_chain_json TEXT NOT NULL DEFAULT '{}',
  confidence_score REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS executive_copilot_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS executive_copilot_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_executive_copilot_briefs_type_created
  ON executive_copilot_briefs(brief_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_executive_copilot_events_type_created
  ON executive_copilot_events(event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_executive_copilot_snapshots_type_created
  ON executive_copilot_snapshots(snapshot_type, created_at DESC);
