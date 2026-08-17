ALTER TABLE cashboxes ADD COLUMN parent_id TEXT NULL;
ALTER TABLE cashboxes ADD COLUMN state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'locked', 'reconciling', 'closed'));
ALTER TABLE cashboxes ADD COLUMN allow_negative INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cashboxes ADD COLUMN max_transaction_amount REAL NOT NULL DEFAULT 0;
ALTER TABLE cashboxes ADD COLUMN require_approval_above REAL NOT NULL DEFAULT 0;
ALTER TABLE cashboxes ADD COLUMN currency TEXT NOT NULL DEFAULT 'EGP';
ALTER TABLE cashboxes ADD COLUMN updated_at TEXT NULL;

UPDATE cashboxes
SET state = COALESCE(state, 'active'),
    allow_negative = COALESCE(allow_negative, 0),
    max_transaction_amount = COALESCE(max_transaction_amount, 0),
    require_approval_above = COALESCE(require_approval_above, 0),
    currency = COALESCE(currency, 'EGP'),
    updated_at = COALESCE(updated_at, datetime('now'));

CREATE TABLE IF NOT EXISTS cashbox_audit_logs (
  id TEXT PRIMARY KEY,
  cashbox_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_user_id TEXT NULL,
  before_json TEXT NULL,
  after_json TEXT NULL,
  reason TEXT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_cashbox_audit_logs_cashbox_created
  ON cashbox_audit_logs(cashbox_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cashbox_audit_logs_action_created
  ON cashbox_audit_logs(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cashboxes_state_kind
  ON cashboxes(state, cashbox_kind, is_active);
