CREATE TABLE IF NOT EXISTS financial_journal_entries (
  id TEXT PRIMARY KEY,
  entry_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  ref_type TEXT NOT NULL,
  reference_code TEXT NULL,
  total_debit REAL NOT NULL DEFAULT 0,
  total_credit REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'posted',
  metadata_json TEXT NULL,
  correlation_id TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS financial_journal_lines (
  id TEXT PRIMARY KEY,
  journal_id TEXT NOT NULL,
  account_type TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_key TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('debit', 'credit')),
  amount REAL NOT NULL,
  note TEXT NULL,
  line_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (journal_id) REFERENCES financial_journal_entries(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_financial_journal_entity
  ON financial_journal_entries(entity_type, entity_id, created_at);

CREATE INDEX IF NOT EXISTS idx_financial_journal_ref
  ON financial_journal_entries(ref_type, created_at);

CREATE INDEX IF NOT EXISTS idx_financial_journal_correlation
  ON financial_journal_entries(correlation_id, created_at);

CREATE INDEX IF NOT EXISTS idx_financial_journal_lines_account
  ON financial_journal_lines(account_type, account_id, created_at);
