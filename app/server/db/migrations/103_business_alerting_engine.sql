CREATE TABLE IF NOT EXISTS business_alerts (
  id TEXT PRIMARY KEY,
  alert_type TEXT NOT NULL,
  module TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NULL,
  entity_type TEXT NULL,
  entity_id TEXT NULL,
  trigger_rule TEXT NOT NULL,
  trigger_value_json TEXT NOT NULL DEFAULT '{}',
  recommended_action_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'dismissed', 'resolved', 'expired')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_alerts_status_severity
  ON business_alerts(status, severity, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_alerts_source
  ON business_alerts(source_type, source_id, alert_type, status);

CREATE INDEX IF NOT EXISTS idx_business_alerts_module_status
  ON business_alerts(module, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS business_alert_events (
  id TEXT PRIMARY KEY,
  alert_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (alert_id) REFERENCES business_alerts(id)
);

CREATE INDEX IF NOT EXISTS idx_business_alert_events_alert_created
  ON business_alert_events(alert_id, created_at DESC);

CREATE TABLE IF NOT EXISTS business_alert_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_alert_snapshots_created
  ON business_alert_snapshots(created_at DESC);
