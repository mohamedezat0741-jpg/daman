CREATE INDEX IF NOT EXISTS idx_return_items_sale_item_return
  ON return_items(sale_item_id, return_id);

CREATE INDEX IF NOT EXISTS idx_repairs_created_customer_status
  ON repairs(created_at DESC, customer_id, status);

CREATE INDEX IF NOT EXISTS idx_financial_control_actions_kind_status
  ON financial_control_actions(action_kind, status);

CREATE INDEX IF NOT EXISTS idx_wallet_transfer_operations_status
  ON wallet_transfer_operations(status);

CREATE INDEX IF NOT EXISTS idx_service_machine_transactions_status
  ON service_machine_transactions(status);
