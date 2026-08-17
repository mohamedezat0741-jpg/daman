CREATE TABLE IF NOT EXISTS business_root_causes (
  id TEXT PRIMARY KEY,
  root_cause_type TEXT NOT NULL,
  module TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  primary_cause TEXT NOT NULL,
  contributing_factors_json TEXT NOT NULL DEFAULT '[]',
  evidence_json TEXT NOT NULL DEFAULT '{}',
  impact_json TEXT NOT NULL DEFAULT '{}',
  confidence_score REAL NOT NULL DEFAULT 0,
  recommended_action_json TEXT NOT NULL DEFAULT '{}',
  source_alert_group_id TEXT NULL,
  source_anomaly_id TEXT NULL,
  source_recommendation_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'dismissed', 'resolved', 'expired')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (source_alert_group_id) REFERENCES business_alert_groups(id),
  FOREIGN KEY (source_anomaly_id) REFERENCES business_anomalies(id),
  FOREIGN KEY (source_recommendation_id) REFERENCES business_recommendations(id)
);

CREATE INDEX IF NOT EXISTS idx_business_root_causes_status_severity
  ON business_root_causes(status, severity, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_root_causes_module_status
  ON business_root_causes(module, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_root_causes_sources
  ON business_root_causes(source_alert_group_id, source_anomaly_id, source_recommendation_id);

CREATE TABLE IF NOT EXISTS business_root_cause_events (
  id TEXT PRIMARY KEY,
  root_cause_id TEXT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (root_cause_id) REFERENCES business_root_causes(id)
);

CREATE INDEX IF NOT EXISTS idx_business_root_cause_events_created
  ON business_root_cause_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_root_cause_events_cause
  ON business_root_cause_events(root_cause_id, created_at DESC);

CREATE TABLE IF NOT EXISTS business_root_cause_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_root_cause_snapshots_created
  ON business_root_cause_snapshots(created_at DESC);
