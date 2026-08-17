-- Migration 095: Assistant Operations Planning Engine

CREATE TABLE IF NOT EXISTS assistant_plans (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  channel TEXT NOT NULL CHECK(channel IN ('telegram', 'voice', 'in_app', 'developer')),
  chat_id TEXT,
  user_id TEXT,
  plan_type TEXT NOT NULL,
  module TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  findings_json TEXT NOT NULL DEFAULT '[]',
  recommendations_json TEXT NOT NULL DEFAULT '[]',
  estimated_impact_json TEXT NOT NULL DEFAULT '{}',
  risk_level TEXT NOT NULL CHECK(risk_level IN ('LEVEL_0_READ_ONLY', 'LEVEL_1_NAVIGATION', 'LEVEL_2_DRAFT', 'LEVEL_3_CONFIRMATION_REQUIRED', 'LEVEL_4_APPROVAL_REQUIRED', 'LEVEL_5_FORBIDDEN')),
  confidence REAL NOT NULL DEFAULT 0,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  draft_payload_json TEXT NOT NULL DEFAULT '{}',
  safety_notes_json TEXT NOT NULL DEFAULT '[]',
  linked_draft_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('planned', 'draft_created', 'approval_requested', 'cancelled', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  FOREIGN KEY(session_id) REFERENCES assistant_sessions(id) ON DELETE SET NULL,
  FOREIGN KEY(linked_draft_id) REFERENCES assistant_drafts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS assistant_plan_events (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(plan_id) REFERENCES assistant_plans(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_assistant_plans_session ON assistant_plans(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_assistant_plans_chat ON assistant_plans(chat_id, created_at);
CREATE INDEX IF NOT EXISTS idx_assistant_plans_status ON assistant_plans(status, created_at);
CREATE INDEX IF NOT EXISTS idx_assistant_plans_linked_draft ON assistant_plans(linked_draft_id);
CREATE INDEX IF NOT EXISTS idx_assistant_plan_events_plan ON assistant_plan_events(plan_id, created_at);
