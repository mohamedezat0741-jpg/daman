ALTER TABLE service_machines ADD COLUMN machine_number TEXT NULL;
ALTER TABLE service_machines ADD COLUMN agent_name TEXT NULL;

ALTER TABLE service_machine_transactions ADD COLUMN reference_code TEXT NULL;

CREATE TABLE IF NOT EXISTS service_machine_settlements (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'cash',
  reference_code TEXT NULL,
  cashbox_id TEXT NULL,
  note TEXT NULL,
  status TEXT NOT NULL DEFAULT 'posted',
  reversed_from_id TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (machine_id) REFERENCES service_machines(id),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (reversed_from_id) REFERENCES service_machine_settlements(id)
);

CREATE INDEX IF NOT EXISTS idx_service_machines_machine_number
  ON service_machines(machine_number);
CREATE INDEX IF NOT EXISTS idx_service_machines_provider_agent
  ON service_machines(provider, agent_name);
CREATE INDEX IF NOT EXISTS idx_service_machine_transactions_reference_code
  ON service_machine_transactions(reference_code);
CREATE INDEX IF NOT EXISTS idx_service_machine_settlements_machine_created_at
  ON service_machine_settlements(machine_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_machine_settlements_status
  ON service_machine_settlements(status);
CREATE INDEX IF NOT EXISTS idx_service_machine_settlements_cashbox_created_at
  ON service_machine_settlements(cashbox_id, created_at DESC);
