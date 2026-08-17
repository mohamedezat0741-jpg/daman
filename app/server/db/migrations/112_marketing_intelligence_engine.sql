CREATE TABLE IF NOT EXISTS marketing_audience_memory (
  id TEXT PRIMARY KEY,
  segment_key TEXT NOT NULL UNIQUE,
  segment_name TEXT NOT NULL,
  customer_count INTEGER NOT NULL DEFAULT 0,
  estimated_value REAL NOT NULL DEFAULT 0,
  avg_customer_value REAL NOT NULL DEFAULT 0,
  churn_risk_avg REAL NOT NULL DEFAULT 0,
  vip_score_avg REAL NOT NULL DEFAULT 0,
  loyalty_score_avg REAL NOT NULL DEFAULT 0,
  data_quality_score REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_opportunities (
  id TEXT PRIMARY KEY,
  opportunity_type TEXT NOT NULL,
  segment_key TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  estimated_reach INTEGER NOT NULL DEFAULT 0,
  estimated_value REAL NOT NULL DEFAULT 0,
  expected_conversion_rate REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  priority TEXT NOT NULL CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  reason_json TEXT NOT NULL DEFAULT '{}',
  suggested_offer_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dismissed', 'converted_to_plan', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_recommendations (
  id TEXT PRIMARY KEY,
  recommendation_type TEXT NOT NULL,
  segment_key TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  impact_score REAL NOT NULL DEFAULT 0,
  urgency_score REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  reason_json TEXT NOT NULL DEFAULT '{}',
  suggested_action_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dismissed', 'converted_to_plan', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_alerts (
  id TEXT PRIMARY KEY,
  alert_type TEXT NOT NULL,
  segment_key TEXT,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  trigger_rule TEXT NOT NULL,
  trigger_value_json TEXT NOT NULL DEFAULT '{}',
  recommended_action_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'dismissed', 'resolved', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_decisions (
  id TEXT PRIMARY KEY,
  decision_type TEXT NOT NULL,
  segment_key TEXT,
  title TEXT NOT NULL,
  problem_summary TEXT NOT NULL,
  recommended_option_json TEXT NOT NULL DEFAULT '{}',
  alternatives_json TEXT NOT NULL DEFAULT '[]',
  confidence_score REAL NOT NULL DEFAULT 0,
  risk_score REAL NOT NULL DEFAULT 0,
  impact_score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'recommended' CHECK (status IN ('recommended', 'reviewed', 'dismissed', 'converted_to_plan', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_intelligence_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marketing_intelligence_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_opportunities_active_key
  ON marketing_opportunities(opportunity_type, segment_key)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_recommendations_active_key
  ON marketing_recommendations(recommendation_type, segment_key)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_alerts_active_key
  ON marketing_alerts(alert_type, COALESCE(segment_key, ''))
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_marketing_decisions_recommended_key
  ON marketing_decisions(decision_type, COALESCE(segment_key, ''))
  WHERE status = 'recommended';

CREATE INDEX IF NOT EXISTS idx_marketing_audience_scores
  ON marketing_audience_memory(confidence_score DESC, estimated_value DESC, customer_count DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_opportunities_status_priority
  ON marketing_opportunities(status, priority, confidence_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_recommendations_status_priority
  ON marketing_recommendations(status, priority, impact_score DESC, urgency_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_alerts_status_severity
  ON marketing_alerts(status, severity, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_decisions_status_scores
  ON marketing_decisions(status, impact_score DESC, risk_score DESC, confidence_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_intelligence_events_type_created
  ON marketing_intelligence_events(event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_intelligence_snapshots_type_created
  ON marketing_intelligence_snapshots(snapshot_type, created_at DESC);
