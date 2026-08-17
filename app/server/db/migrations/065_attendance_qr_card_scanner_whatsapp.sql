-- V8.6.3 Attendance QR Card + Scanner + WhatsApp delivery
CREATE TABLE IF NOT EXISTS staff_identity_cards (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  card_token TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked','rotated')),
  issued_by TEXT NOT NULL,
  issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_by TEXT,
  revoked_at TEXT,
  last_used_at TEXT,
  last_action TEXT,
  FOREIGN KEY (staff_id) REFERENCES staff(id)
);
CREATE INDEX IF NOT EXISTS idx_staff_identity_cards_staff ON staff_identity_cards(staff_id, status);
