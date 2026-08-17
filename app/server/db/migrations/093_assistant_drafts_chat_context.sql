-- Migration 093: Add Telegram and session context to assistant drafts

ALTER TABLE assistant_drafts
  ADD COLUMN chat_id TEXT;

ALTER TABLE assistant_drafts
  ADD COLUMN user_id TEXT;

ALTER TABLE assistant_drafts
  ADD COLUMN source_command TEXT;

CREATE INDEX IF NOT EXISTS idx_assistant_drafts_chat_id ON assistant_drafts(chat_id);
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_user_id ON assistant_drafts(user_id);
