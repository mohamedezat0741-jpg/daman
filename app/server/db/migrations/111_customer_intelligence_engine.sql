CREATE TABLE IF NOT EXISTS customer_memory (
  customer_id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  total_sales REAL NOT NULL DEFAULT 0,
  invoices_count INTEGER NOT NULL DEFAULT 0,
  avg_invoice_value REAL NOT NULL DEFAULT 0,
  last_purchase_at TEXT,
  days_since_last_purchase INTEGER,
  sales_30d REAL NOT NULL DEFAULT 0,
  sales_90d REAL NOT NULL DEFAULT 0,
  lifetime_value REAL NOT NULL DEFAULT 0,
  loyalty_score REAL NOT NULL DEFAULT 0,
  vip_score REAL NOT NULL DEFAULT 0,
  churn_score REAL NOT NULL DEFAULT 0,
  growth_score REAL NOT NULL DEFAULT 0,
  risk_score REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_forecasts (
  customer_id TEXT PRIMARY KEY,
  purchase_probability REAL NOT NULL DEFAULT 0,
  churn_probability REAL NOT NULL DEFAULT 0,
  reactivation_probability REAL NOT NULL DEFAULT 0,
  expected_value_next_30d REAL NOT NULL DEFAULT 0,
  forecast_confidence REAL NOT NULL DEFAULT 0,
  forecast_reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_recommendations (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  recommendation_type TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS customer_alerts (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  alert_type TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS customer_decisions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  decision_type TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS customer_intelligence_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_intelligence_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_recommendations_active_key
  ON customer_recommendations(customer_id, recommendation_type)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_alerts_active_key
  ON customer_alerts(customer_id, alert_type)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_decisions_recommended_key
  ON customer_decisions(customer_id, decision_type)
  WHERE status = 'recommended';

CREATE INDEX IF NOT EXISTS idx_customer_memory_scores
  ON customer_memory(vip_score DESC, churn_score DESC, loyalty_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_forecasts_risk
  ON customer_forecasts(churn_probability DESC, reactivation_probability DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_recommendations_status_priority
  ON customer_recommendations(status, priority, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_alerts_status_severity
  ON customer_alerts(status, severity, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_decisions_status_scores
  ON customer_decisions(status, impact_score DESC, risk_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_intelligence_events_type_created
  ON customer_intelligence_events(event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_intelligence_snapshots_type_created
  ON customer_intelligence_snapshots(snapshot_type, created_at DESC);
