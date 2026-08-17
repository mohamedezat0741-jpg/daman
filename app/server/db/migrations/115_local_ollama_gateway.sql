CREATE TABLE IF NOT EXISTS ai_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NULL,
  role TEXT NOT NULL,
  purpose TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_hash TEXT NOT NULL,
  prompt_preview TEXT NOT NULL,
  context_summary_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'blocked', 'degraded')),
  created_at TEXT NOT NULL,
  completed_at TEXT NULL,
  error_message TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_requests_created
  ON ai_requests(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_requests_status_created
  ON ai_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_requests_purpose_created
  ON ai_requests(purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_responses (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  response_text TEXT NOT NULL,
  response_preview TEXT NOT NULL,
  token_estimate INTEGER NULL,
  duration_ms INTEGER NULL,
  safety_status TEXT NOT NULL CHECK (safety_status IN ('allowed', 'blocked', 'redacted', 'degraded')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (request_id) REFERENCES ai_requests(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ai_responses_request
  ON ai_responses(request_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_events (
  id TEXT PRIMARY KEY,
  request_id TEXT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (request_id) REFERENCES ai_requests(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_events_request_created
  ON ai_events(request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_events_type_created
  ON ai_events(event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS ai_model_status (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('online', 'offline', 'degraded', 'unknown')),
  latency_ms INTEGER NULL,
  last_checked_at TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_ai_model_status_checked
  ON ai_model_status(provider, model, last_checked_at DESC);
