CREATE TABLE IF NOT EXISTS business_recommendations (
  id TEXT PRIMARY KEY,
  recommendation_type TEXT NOT NULL,
  module TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  priority TEXT NOT NULL DEFAULT 'low' CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  impact_score REAL NOT NULL DEFAULT 0,
  urgency_score REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  estimated_value REAL,
  reason_json TEXT NOT NULL DEFAULT '{}',
  suggested_action_json TEXT NOT NULL DEFAULT '{}',
  source_memory_json TEXT NOT NULL DEFAULT '{}',
  source_forecast_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dismissed', 'converted_to_plan', 'expired')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_business_recommendations_status_priority
  ON business_recommendations(status, priority, urgency_score DESC, impact_score DESC);

CREATE INDEX IF NOT EXISTS idx_business_recommendations_type_status
  ON business_recommendations(recommendation_type, status);

CREATE INDEX IF NOT EXISTS idx_business_recommendations_module_status
  ON business_recommendations(module, status);

CREATE INDEX IF NOT EXISTS idx_business_recommendations_entity
  ON business_recommendations(entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_business_recommendations_created
  ON business_recommendations(created_at DESC);

CREATE TABLE IF NOT EXISTS business_recommendation_events (
  id TEXT PRIMARY KEY,
  recommendation_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (recommendation_id) REFERENCES business_recommendations(id)
);

CREATE INDEX IF NOT EXISTS idx_business_recommendation_events_recommendation
  ON business_recommendation_events(recommendation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_recommendation_events_type
  ON business_recommendation_events(event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS business_recommendation_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_recommendation_snapshots_type_created
  ON business_recommendation_snapshots(snapshot_type, created_at DESC);
