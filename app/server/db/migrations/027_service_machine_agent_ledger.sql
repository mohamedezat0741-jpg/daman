ALTER TABLE service_machines ADD COLUMN allow_negative_balance INTEGER NOT NULL DEFAULT 0;

ALTER TABLE service_machine_transactions ADD COLUMN funding_source TEXT NULL;
ALTER TABLE service_machine_transactions ADD COLUMN agent_ledger_delta REAL NOT NULL DEFAULT 0;

UPDATE service_machine_transactions
SET funding_source = CASE WHEN tx_type = 'recharge' THEN 'cashbox' ELSE funding_source END
WHERE funding_source IS NULL;

CREATE TABLE IF NOT EXISTS service_machine_settlements_new (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'cash',
  settlement_kind TEXT NOT NULL DEFAULT 'cashbox_payment',
  reference_code TEXT NULL,
  cashbox_id TEXT NULL,
  note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  reversed_from_id TEXT NULL,
  machine_delta REAL NOT NULL DEFAULT 0,
  agent_ledger_delta REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (machine_id) REFERENCES service_machines(id),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (reversed_from_id) REFERENCES service_machine_settlements_new(id)
);

INSERT INTO service_machine_settlements_new (
  id, machine_id, provider, agent_name, amount, payment_method, settlement_kind,
  reference_code, cashbox_id, note, status, reversed_from_id, machine_delta,
  agent_ledger_delta, created_at, created_by
)
SELECT
  id, machine_id, provider, agent_name, amount, payment_method, 'cashbox_payment',
  reference_code, cashbox_id, note, status, reversed_from_id, 0,
  0, created_at, created_by
FROM service_machine_settlements;

DROP TABLE service_machine_settlements;
ALTER TABLE service_machine_settlements_new RENAME TO service_machine_settlements;

CREATE INDEX IF NOT EXISTS idx_service_machine_settlements_machine_created_at
  ON service_machine_settlements(machine_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_machine_settlements_status
  ON service_machine_settlements(status);
CREATE INDEX IF NOT EXISTS idx_service_machine_settlements_cashbox_created_at
  ON service_machine_settlements(cashbox_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_machine_transactions_funding_source
  ON service_machine_transactions(funding_source);
