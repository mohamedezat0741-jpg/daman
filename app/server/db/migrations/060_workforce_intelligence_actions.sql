-- V8.4 Workforce Intelligence Automated Actions
-- Decisions are not just charts: every generated action has severity, enforcement level and audit status.

CREATE TABLE IF NOT EXISTS staff_intelligence_snapshots (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_sales REAL NOT NULL DEFAULT 0,
  total_hours REAL NOT NULL DEFAULT 0,
  salary_cost REAL NOT NULL DEFAULT 0,
  performance_score REAL NOT NULL DEFAULT 0,
  efficiency_score REAL NOT NULL DEFAULT 0,
  risk_score REAL NOT NULL DEFAULT 0,
  flags_json TEXT,
  insights_json TEXT,
  decisions_json TEXT,
  formula_version TEXT NOT NULL DEFAULT 'workforce-intelligence-v8.4.0',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (staff_id) REFERENCES staff(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_intelligence_snapshots_staff_period
  ON staff_intelligence_snapshots(staff_id, period_start, period_end);

CREATE TABLE IF NOT EXISTS staff_intelligence_actions (
  id TEXT PRIMARY KEY,
  staff_id TEXT,
  rule_key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'low', 'medium', 'high', 'critical')),
  enforcement_level TEXT NOT NULL CHECK (enforcement_level IN ('alert', 'approval_required', 'block')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'approved', 'rejected', 'resolved', 'auto_resolved')),
  period_start TEXT,
  period_end TEXT,
  source_snapshot_id TEXT,
  decision_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT,
  resolved_by TEXT,
  resolution_note TEXT,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (source_snapshot_id) REFERENCES staff_intelligence_snapshots(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_intelligence_actions_status
  ON staff_intelligence_actions(status, severity, enforcement_level);

CREATE INDEX IF NOT EXISTS idx_staff_intelligence_actions_staff
  ON staff_intelligence_actions(staff_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS ux_staff_intelligence_actions_active_rule
  ON staff_intelligence_actions(COALESCE(staff_id, 'system'), rule_key)
  WHERE status = 'active';
