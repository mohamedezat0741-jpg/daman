CREATE TABLE IF NOT EXISTS company_brain_snapshots (
  id TEXT PRIMARY KEY,
  overall_health_score REAL NOT NULL DEFAULT 0,
  inventory_health_score REAL NOT NULL DEFAULT 0,
  sales_health_score REAL NOT NULL DEFAULT 0,
  customer_health_score REAL NOT NULL DEFAULT 0,
  supplier_health_score REAL NOT NULL DEFAULT 0,
  staff_health_score REAL NOT NULL DEFAULT 0,
  operations_risk_score REAL NOT NULL DEFAULT 0,
  critical_issues_count INTEGER NOT NULL DEFAULT 0,
  high_issues_count INTEGER NOT NULL DEFAULT 0,
  recommendations_count INTEGER NOT NULL DEFAULT 0,
  anomaly_count INTEGER NOT NULL DEFAULT 0,
  summary_json TEXT NOT NULL DEFAULT '{}',
  top_priorities_json TEXT NOT NULL DEFAULT '[]',
  top_opportunities_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_company_brain_snapshots_created
  ON company_brain_snapshots(created_at DESC);

CREATE TABLE IF NOT EXISTS company_brain_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_company_brain_events_type_created
  ON company_brain_events(event_type, created_at DESC);
