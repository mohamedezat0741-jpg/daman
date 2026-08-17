CREATE INDEX IF NOT EXISTS idx_sale_items_sale_product
  ON sale_items(sale_id, product_id);

CREATE INDEX IF NOT EXISTS idx_sale_items_product_sale
  ON sale_items(product_id, sale_id);

CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase_product
  ON purchase_items(purchase_id, product_id);

CREATE INDEX IF NOT EXISTS idx_purchase_items_product_purchase
  ON purchase_items(product_id, purchase_id);

CREATE INDEX IF NOT EXISTS idx_inventory_balances_product_qty
  ON inventory_balances(product_id, qty_on_hand);

CREATE INDEX IF NOT EXISTS idx_expenses_created_category
  ON expenses(created_at, category_id);

CREATE INDEX IF NOT EXISTS idx_staff_payroll_payment_events_paid_at
  ON staff_payroll_payment_events(paid_at);
