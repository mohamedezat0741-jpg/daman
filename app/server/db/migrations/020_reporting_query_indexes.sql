CREATE INDEX IF NOT EXISTS idx_customer_ledgers_ref_type_ref_id_entry_type
  ON customer_ledgers(ref_type, ref_id, entry_type);

CREATE INDEX IF NOT EXISTS idx_supplier_ledgers_ref_type_ref_id_entry_type
  ON supplier_ledgers(ref_type, ref_id, entry_type);

CREATE INDEX IF NOT EXISTS idx_cashbox_transactions_ref_id_ref_type_direction
  ON cashbox_transactions(ref_id, ref_type, direction);

CREATE INDEX IF NOT EXISTS idx_wallet_transactions_ref_id_ref_type_direction
  ON wallet_transactions(ref_id, ref_type, direction);

CREATE INDEX IF NOT EXISTS idx_purchase_payments_purchase_method_created
  ON purchase_payments(purchase_id, method, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sale_payments_sale_method
  ON sale_payments(sale_id, method);

CREATE INDEX IF NOT EXISTS idx_repair_payments_method_created
  ON repair_payments(method, created_at DESC);
