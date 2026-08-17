ALTER TABLE customers ADD COLUMN customer_mode TEXT NOT NULL DEFAULT 'registered';
ALTER TABLE customers ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN is_quick_customer INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN marketing_opt_in INTEGER NOT NULL DEFAULT 1;
ALTER TABLE customers ADD COLUMN created_from TEXT NULL;
ALTER TABLE customers ADD COLUMN normalized_phone TEXT NULL;

UPDATE customers
SET normalized_phone = NULLIF(
  REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''),
  ''
)
WHERE normalized_phone IS NULL;

UPDATE customers
SET customer_mode = 'anonymous',
    is_anonymous = 1,
    is_quick_customer = 0,
    marketing_opt_in = 0,
    created_from = COALESCE(created_from, 'system_cash_customer')
WHERE id = 'cust-cash'
   OR UPPER(TRIM(COALESCE(code, ''))) = 'CASH'
   OR TRIM(COALESCE(name, '')) IN ('عميل نقدي', 'Cash Customer', 'cash customer', 'CASH CUSTOMER');

CREATE INDEX IF NOT EXISTS idx_customers_runtime_mode ON customers(customer_mode, is_anonymous, is_quick_customer, marketing_opt_in);
CREATE INDEX IF NOT EXISTS idx_customers_normalized_phone ON customers(normalized_phone);
