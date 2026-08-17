-- Migration 094: Assistant Draft Management Enhancements

-- Add expires_at column if missing
ALTER TABLE assistant_drafts
  ADD COLUMN expires_at TEXT;

-- Create index for expiry queries
CREATE INDEX IF NOT EXISTS idx_assistant_drafts_expires_at ON assistant_drafts(expires_at);

-- Nullable expiry timestamp for soft-delete and expiration tracking
