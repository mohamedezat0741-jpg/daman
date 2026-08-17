CREATE TABLE IF NOT EXISTS cashbox_accounts (
  cashbox_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE,
  account_key TEXT NOT NULL UNIQUE,
  account_type TEXT NOT NULL DEFAULT 'cash',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id)
);

INSERT OR IGNORE INTO cashbox_accounts (cashbox_id, account_id, account_key, account_type, created_at)
SELECT id, 'ACC_CASH_' || REPLACE(UPPER(code), '-', '_'), 'cash:' || 'ACC_CASH_' || REPLACE(UPPER(code), '-', '_'), 'cash', datetime('now')
FROM cashboxes;

CREATE INDEX IF NOT EXISTS idx_cashbox_accounts_account
  ON cashbox_accounts(account_type, account_id);

CREATE INDEX IF NOT EXISTS idx_financial_journal_lines_key
  ON financial_journal_lines(account_key, created_at);
