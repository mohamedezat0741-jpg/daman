CREATE TABLE IF NOT EXISTS business_decisions (
  id TEXT PRIMARY KEY,
  decision_type TEXT NOT NULL,
  module TEXT NOT NULL,
  entity_type TEXT NULL,
  entity_id TEXT NULL,
  title TEXT NOT NULL,
  problem_summary TEXT NOT NULL,
  recommended_option_id TEXT NULL,
  confidence_score REAL NOT NULL DEFAULT 0,
  risk_score REAL NOT NULL DEFAULT 0,
  impact_score REAL NOT NULL DEFAULT 0,
  estimated_value REAL NULL,
  decision_reason_json TEXT NOT NULL DEFAULT '{}',
  source_root_cause_id TEXT NULL,
  source_recommendation_id TEXT NULL,
  source_alert_group_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'recommended' CHECK (status IN ('recommended', 'reviewed', 'dismissed', 'converted_to_plan', 'expired')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NULL,
  FOREIGN KEY (source_root_cause_id) REFERENCES business_root_causes(id),
  FOREIGN KEY (source_recommendation_id) REFERENCES business_recommendations(id),
  FOREIGN KEY (source_alert_group_id) REFERENCES business_alert_groups(id)
);

CREATE INDEX IF NOT EXISTS idx_business_decisions_status_scores
  ON business_decisions(status, impact_score DESC, confidence_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_decisions_module_status
  ON business_decisions(module, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_decisions_sources
  ON business_decisions(source_root_cause_id, source_recommendation_id, source_alert_group_id);

CREATE TABLE IF NOT EXISTS business_decision_options (
  id TEXT PRIMARY KEY,
  decision_id TEXT NOT NULL,
  option_name TEXT NOT NULL,
  option_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  pros_json TEXT NOT NULL DEFAULT '[]',
  cons_json TEXT NOT NULL DEFAULT '[]',
  risk_score REAL NOT NULL DEFAULT 0,
  impact_score REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  estimated_value REAL NULL,
  recommended INTEGER NOT NULL DEFAULT 0,
  rank_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (decision_id) REFERENCES business_decisions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_business_decision_options_decision_rank
  ON business_decision_options(decision_id, rank_order);

CREATE TABLE IF NOT EXISTS business_decision_events (
  id TEXT PRIMARY KEY,
  decision_id TEXT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (decision_id) REFERENCES business_decisions(id)
);

CREATE INDEX IF NOT EXISTS idx_business_decision_events_decision_created
  ON business_decision_events(decision_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_decision_events_created
  ON business_decision_events(created_at DESC);

CREATE TABLE IF NOT EXISTS business_decision_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_decision_snapshots_created
  ON business_decision_snapshots(created_at DESC);
