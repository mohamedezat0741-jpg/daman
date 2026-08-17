CREATE TABLE IF NOT EXISTS business_alert_groups (
  id TEXT PRIMARY KEY,
  group_key TEXT NOT NULL UNIQUE,
  group_type TEXT NOT NULL,
  module TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  alert_count INTEGER NOT NULL DEFAULT 0,
  critical_count INTEGER NOT NULL DEFAULT 0,
  high_count INTEGER NOT NULL DEFAULT 0,
  priority_score REAL NOT NULL DEFAULT 0,
  urgency_score REAL NOT NULL DEFAULT 0,
  impact_score REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  representative_alert_id TEXT NULL,
  recommended_action_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'dismissed', 'resolved', 'expired')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NULL,
  FOREIGN KEY (representative_alert_id) REFERENCES business_alerts(id)
);

CREATE INDEX IF NOT EXISTS idx_business_alert_groups_status_priority
  ON business_alert_groups(status, priority_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_alert_groups_module_status
  ON business_alert_groups(module, status, priority_score DESC);

CREATE TABLE IF NOT EXISTS business_alert_group_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  alert_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (group_id) REFERENCES business_alert_groups(id),
  FOREIGN KEY (alert_id) REFERENCES business_alerts(id),
  UNIQUE(group_id, alert_id)
);

CREATE INDEX IF NOT EXISTS idx_business_alert_group_members_group
  ON business_alert_group_members(group_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_alert_group_members_alert
  ON business_alert_group_members(alert_id);

CREATE TABLE IF NOT EXISTS business_alert_prioritization_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_alert_prioritization_snapshots_created
  ON business_alert_prioritization_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS business_alert_prioritization_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_alert_prioritization_events_created
  ON business_alert_prioritization_events(created_at DESC);
