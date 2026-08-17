CREATE TABLE IF NOT EXISTS business_anomalies (
  id TEXT PRIMARY KEY,
  anomaly_type TEXT NOT NULL,
  module TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'low' CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  entity_type TEXT,
  entity_id TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  baseline_value REAL,
  current_value REAL,
  delta_percent REAL,
  confidence_score REAL NOT NULL DEFAULT 0,
  explanation_json TEXT NOT NULL DEFAULT '{}',
  recommended_action_json TEXT NOT NULL DEFAULT '{}',
  source_memory_json TEXT NOT NULL DEFAULT '{}',
  source_forecast_json TEXT NOT NULL DEFAULT '{}',
  source_recommendation_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'resolved', 'dismissed', 'expired')),
  first_detected_at TEXT NOT NULL,
  last_detected_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_business_anomalies_status_severity
  ON business_anomalies(status, severity, last_detected_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_anomalies_type_status
  ON business_anomalies(anomaly_type, status);

CREATE INDEX IF NOT EXISTS idx_business_anomalies_module_status
  ON business_anomalies(module, status);

CREATE INDEX IF NOT EXISTS idx_business_anomalies_entity
  ON business_anomalies(entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_business_anomalies_created
  ON business_anomalies(created_at DESC);

CREATE TABLE IF NOT EXISTS business_anomaly_events (
  id TEXT PRIMARY KEY,
  anomaly_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (anomaly_id) REFERENCES business_anomalies(id)
);

CREATE INDEX IF NOT EXISTS idx_business_anomaly_events_anomaly
  ON business_anomaly_events(anomaly_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_anomaly_events_type
  ON business_anomaly_events(event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS business_anomaly_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_anomaly_snapshots_type_created
  ON business_anomaly_snapshots(snapshot_type, created_at DESC);
