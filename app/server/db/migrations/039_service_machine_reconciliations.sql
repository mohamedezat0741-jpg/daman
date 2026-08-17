CREATE TABLE IF NOT EXISTS service_machine_reconciliations (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  expected_balance REAL NOT NULL DEFAULT 0,
  actual_balance REAL NOT NULL DEFAULT 0,
  difference_amount REAL NOT NULL DEFAULT 0,
  collected_amount REAL NOT NULL DEFAULT 0,
  sale_amount REAL NOT NULL DEFAULT 0,
  sale_count INTEGER NOT NULL DEFAULT 0,
  commission_mode TEXT NOT NULL DEFAULT 'percentage',
  commission_percentage REAL NOT NULL DEFAULT 0,
  fixed_commission_fee REAL NOT NULL DEFAULT 0,
  commission_amount REAL NOT NULL DEFAULT 0,
  net_settlement REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'matched',
  note TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (machine_id) REFERENCES service_machines(id)
);

CREATE INDEX IF NOT EXISTS idx_service_machine_reconciliations_machine_created_at
  ON service_machine_reconciliations(machine_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_machine_reconciliations_status
  ON service_machine_reconciliations(status);
