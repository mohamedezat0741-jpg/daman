CREATE TABLE IF NOT EXISTS financial_ledger_entries (
  id TEXT PRIMARY KEY,
  account_type TEXT NOT NULL,
  account_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount REAL NOT NULL,
  fee_amount REAL NOT NULL DEFAULT 0,
  net_amount REAL NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  ref_type TEXT NOT NULL,
  reference_code TEXT NULL,
  note TEXT NULL,
  counterparty_account_type TEXT NULL,
  counterparty_account_id TEXT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_account_created
  ON financial_ledger_entries(account_type, account_id, created_at);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_entity
  ON financial_ledger_entries(entity_type, entity_id, created_at);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_ref
  ON financial_ledger_entries(ref_type, created_at);
