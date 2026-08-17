CREATE TABLE IF NOT EXISTS workforce_employee_memory (
  employee_id TEXT PRIMARY KEY,
  employee_name TEXT NOT NULL,
  role TEXT,
  sales_30d REAL NOT NULL DEFAULT 0,
  invoices_30d INTEGER NOT NULL DEFAULT 0,
  avg_invoice_value REAL NOT NULL DEFAULT 0,
  returns_30d REAL NOT NULL DEFAULT 0,
  attendance_days_30d REAL,
  absence_days_30d REAL,
  late_days_30d REAL,
  target_amount REAL,
  target_achievement_percent REAL,
  commission_estimate REAL,
  salary_base REAL,
  advances_30d REAL,
  deductions_30d REAL,
  cash_variance_30d REAL,
  performance_score REAL NOT NULL DEFAULT 0,
  attendance_score REAL NOT NULL DEFAULT 0,
  trust_score REAL NOT NULL DEFAULT 0,
  growth_score REAL NOT NULL DEFAULT 0,
  risk_score REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workforce_forecasts (
  employee_id TEXT PRIMARY KEY,
  employee_name TEXT NOT NULL,
  target_probability TEXT NOT NULL DEFAULT 'unknown',
  performance_drop_risk TEXT NOT NULL DEFAULT 'unknown',
  absence_risk TEXT NOT NULL DEFAULT 'unknown',
  burnout_risk TEXT NOT NULL DEFAULT 'unknown',
  commission_forecast REAL,
  payroll_risk TEXT NOT NULL DEFAULT 'unknown',
  forecast_confidence REAL NOT NULL DEFAULT 0,
  forecast_reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workforce_recommendations (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS workforce_alerts (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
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

CREATE TABLE IF NOT EXISTS workforce_decisions (
  id TEXT PRIMARY KEY,
  employee_id TEXT,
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

CREATE TABLE IF NOT EXISTS workforce_intelligence_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workforce_intelligence_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workforce_recommendations_active_key
  ON workforce_recommendations(employee_id, recommendation_type)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_workforce_alerts_active_key
  ON workforce_alerts(employee_id, alert_type)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_workforce_decisions_recommended_key
  ON workforce_decisions(COALESCE(employee_id, ''), decision_type)
  WHERE status = 'recommended';

CREATE INDEX IF NOT EXISTS idx_workforce_employee_memory_scores
  ON workforce_employee_memory(performance_score DESC, risk_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workforce_forecasts_risk
  ON workforce_forecasts(performance_drop_risk, absence_risk, payroll_risk, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workforce_recommendations_status_priority
  ON workforce_recommendations(status, priority, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workforce_alerts_status_severity
  ON workforce_alerts(status, severity, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workforce_decisions_status_scores
  ON workforce_decisions(status, impact_score DESC, risk_score DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_workforce_intelligence_events_type_created
  ON workforce_intelligence_events(event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workforce_intelligence_snapshots_type_created
  ON workforce_intelligence_snapshots(snapshot_type, created_at DESC);
