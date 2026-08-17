-- Migration 092: Assistant Draft Approval Bridge

CREATE TABLE IF NOT EXISTS assistant_drafts (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  channel TEXT NOT NULL CHECK(channel IN ('telegram', 'voice', 'in_app', 'developer')),
  draft_type TEXT NOT NULL CHECK(draft_type IN (
    'marketing.campaign_draft',
    'purchase.order_draft',
    'inventory.transfer_draft',
    'products.price_change_draft',
    'developer.codex_prompt_draft',
    'approval.request_draft'
  )),
  module TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  risk_level TEXT NOT NULL CHECK(risk_level IN ('LEVEL_0_READ_ONLY', 'LEVEL_1_NAVIGATION', 'LEVEL_2_DRAFT', 'LEVEL_3_CONFIRMATION_REQUIRED', 'LEVEL_4_APPROVAL_REQUIRED', 'LEVEL_5_FORBIDDEN')),
  approval_required INTEGER NOT NULL DEFAULT 0,
  approval_request_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('draft', 'approval_requested', 'approved', 'rejected', 'cancelled', 'expired')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(session_id) REFERENCES assistant_sessions(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_session_id ON assistant_drafts(session_id);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_channel ON assistant_drafts(channel);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_draft_type ON assistant_drafts(draft_type);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_status ON assistant_drafts(status);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_approval_request_id ON assistant_drafts(approval_request_id);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_created_at ON assistant_drafts(created_at);

CREATE TABLE IF NOT EXISTS assistant_draft_events (
  id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_user_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(draft_id) REFERENCES assistant_drafts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_assistant_draft_events_draft_id ON assistant_draft_events(draft_id);
CREATE INDEX IF NOT EXISTS idx_assistant_draft_events_event_type ON assistant_draft_events(event_type);
CREATE INDEX IF NOT EXISTS idx_assistant_draft_events_created_at ON assistant_draft_events(created_at);
