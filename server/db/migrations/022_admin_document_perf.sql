CREATE INDEX IF NOT EXISTS idx_audit_logs_correlation_created
  ON audit_logs(correlation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_control_actions_created
  ON financial_control_actions(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_control_actions_entity_created
  ON financial_control_actions(target_entity_type, target_entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_control_actions_correlation_created
  ON financial_control_actions(correlation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_created_invoice_customer
  ON sales(created_at DESC, invoice_no, customer_id);

CREATE INDEX IF NOT EXISTS idx_returns_created_return_customer
  ON returns(created_at DESC, return_no, customer_id);

CREATE INDEX IF NOT EXISTS idx_purchases_created_purchase_supplier
  ON purchases(created_at DESC, purchase_no, supplier_id);

CREATE INDEX IF NOT EXISTS idx_supplier_returns_created_return_supplier
  ON supplier_returns(created_at DESC, return_no, supplier_id, purchase_id);
