-- Migration 091: Assistant Runtime Foundation
-- Core tables for unified assistant across all channels

CREATE TABLE IF NOT EXISTS assistant_sessions (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK(channel IN ('telegram', 'voice', 'in_app', 'developer')),
  user_id TEXT,
  chat_id TEXT,
  current_context_json TEXT,
  last_intent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assistant_sessions_channel ON assistant_sessions(channel);
CREATE INDEX IF NOT EXISTS idx_assistant_sessions_user_id ON assistant_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_assistant_sessions_chat_id ON assistant_sessions(chat_id);
CREATE INDEX IF NOT EXISTS idx_assistant_sessions_created_at ON assistant_sessions(created_at);

CREATE TABLE IF NOT EXISTS assistant_audit_log (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  channel TEXT NOT NULL CHECK(channel IN ('telegram', 'voice', 'in_app', 'developer')),
  input_text TEXT NOT NULL,
  normalized_text TEXT,
  detected_intent TEXT,
  module TEXT,
  risk_level TEXT CHECK(risk_level IN ('LEVEL_0_READ_ONLY', 'LEVEL_1_NAVIGATION', 'LEVEL_2_DRAFT', 'LEVEL_3_CONFIRMATION_REQUIRED', 'LEVEL_4_APPROVAL_REQUIRED', 'LEVEL_5_FORBIDDEN')),
  requires_approval INTEGER DEFAULT 0,
  decision TEXT,
  response_text TEXT,
  action_plan_json TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(session_id) REFERENCES assistant_sessions(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_audit_log_session_id ON assistant_audit_log(session_id);
CREATE INDEX IF NOT EXISTS idx_assistant_audit_log_channel ON assistant_audit_log(channel);
CREATE INDEX IF NOT EXISTS idx_assistant_audit_log_intent ON assistant_audit_log(detected_intent);
CREATE INDEX IF NOT EXISTS idx_assistant_audit_log_risk_level ON assistant_audit_log(risk_level);
CREATE INDEX IF NOT EXISTS idx_assistant_audit_log_created_at ON assistant_audit_log(created_at);

CREATE TABLE IF NOT EXISTS assistant_intent_logs (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK(channel IN ('telegram', 'voice', 'in_app', 'developer')),
  raw_text TEXT NOT NULL,
  normalized_text TEXT,
  detected_intent TEXT,
  confidence REAL,
  module TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assistant_intent_logs_channel ON assistant_intent_logs(channel);
CREATE INDEX IF NOT EXISTS idx_assistant_intent_logs_intent ON assistant_intent_logs(detected_intent);
CREATE INDEX IF NOT EXISTS idx_assistant_intent_logs_created_at ON assistant_intent_logs(created_at);
