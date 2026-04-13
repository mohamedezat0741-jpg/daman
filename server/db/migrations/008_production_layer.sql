ALTER TABLE customers ADD COLUMN customer_type TEXT NOT NULL DEFAULT 'retail';
ALTER TABLE customers ADD COLUMN credit_limit REAL NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN auto_block_on_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN notes TEXT NULL;
ALTER TABLE customers ADD COLUMN tags_json TEXT NULL;

ALTER TABLE suppliers ADD COLUMN notes TEXT NULL;
ALTER TABLE suppliers ADD COLUMN tags_json TEXT NULL;

ALTER TABLE wallets ADD COLUMN max_transfer_limit REAL NOT NULL DEFAULT 0;
ALTER TABLE wallets ADD COLUMN transfer_limit_used REAL NOT NULL DEFAULT 0;
ALTER TABLE wallets ADD COLUMN transfer_limit_is_locked INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS wallet_transfer_operations (
  id TEXT PRIMARY KEY,
  wallet_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  amount REAL NOT NULL,
  commission_amount REAL NOT NULL DEFAULT 0,
  net_amount REAL NOT NULL,
  cashbox_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  note TEXT NULL,
  reversed_from_id TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (wallet_id) REFERENCES wallets(id),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (reversed_from_id) REFERENCES wallet_transfer_operations(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_wallet_transfer_operations_wallet_created_at ON wallet_transfer_operations(wallet_id, created_at DESC);

CREATE TABLE IF NOT EXISTS service_machines (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  balance REAL NOT NULL DEFAULT 0,
  commission_rate REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_machine_transactions (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  tx_type TEXT NOT NULL,
  service_name TEXT NULL,
  amount REAL NOT NULL,
  cash_collected REAL NOT NULL DEFAULT 0,
  commission_amount REAL NOT NULL DEFAULT 0,
  customer_id TEXT NULL,
  note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  reversed_from_id TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (machine_id) REFERENCES service_machines(id),
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (reversed_from_id) REFERENCES service_machine_transactions(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_service_machine_transactions_machine_created_at ON service_machine_transactions(machine_id, created_at DESC);

CREATE TABLE IF NOT EXISTS product_marketing_assets (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  asset_path TEXT NOT NULL,
  asset_kind TEXT NOT NULL DEFAULT 'image',
  is_primary INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_product_marketing_assets_product ON product_marketing_assets(product_id, is_primary DESC, created_at DESC);
