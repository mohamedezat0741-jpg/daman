BEGIN;

CREATE TABLE IF NOT EXISTS service_forecasts (
    id TEXT PRIMARY KEY,
    repair_id TEXT,
    machine_id TEXT,
    forecast_type TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0,
    score REAL NOT NULL DEFAULT 0,
    explanation TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_recommendations (
    id TEXT PRIMARY KEY,
    repair_id TEXT,
    machine_id TEXT,
    recommendation_type TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'medium',
    confidence REAL NOT NULL DEFAULT 0,
    explanation TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_alerts (
    id TEXT PRIMARY KEY,
    repair_id TEXT,
    machine_id TEXT,
    alert_type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    explanation TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_decisions (
    id TEXT PRIMARY KEY,
    repair_id TEXT,
    machine_id TEXT,
    decision_type TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 0,
    impact_score REAL NOT NULL DEFAULT 0,
    risk_score REAL NOT NULL DEFAULT 0,
    recommended_option TEXT,
    explanation TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_intelligence_snapshots (
    id TEXT PRIMARY KEY,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS service_intelligence_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    entity_id TEXT,
    payload_json TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;