ALTER TABLE service_machine_transactions ADD COLUMN cashbox_id TEXT NULL;

UPDATE service_machine_transactions
SET cashbox_id = COALESCE(cashbox_id, 'cashbox-main')
WHERE cashbox_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_service_machine_transactions_cashbox_created_at
  ON service_machine_transactions(cashbox_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_cashbox_transactions_ref_direction_created
  ON cashbox_transactions(ref_type, direction, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_ref_direction_created
  ON wallet_transactions(ref_type, direction, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_repair_payments_repair_method_created
  ON repair_payments(repair_id, method, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_account_ref_created
  ON financial_ledger_entries(account_type, ref_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_ledger_entity_ref_created
  ON financial_ledger_entries(entity_type, ref_type, created_at DESC);
