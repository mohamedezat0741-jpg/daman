CREATE TABLE IF NOT EXISTS sales_staff (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  phone TEXT NULL,
  commission_rate REAL NOT NULL DEFAULT 0,
  monthly_target REAL NOT NULL DEFAULT 0,
  user_id TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sales_staff_commissions (
  id TEXT PRIMARY KEY,
  sales_staff_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  commission_amount REAL NOT NULL,
  commission_rate REAL NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (sales_staff_id) REFERENCES sales_staff(id) ON DELETE CASCADE,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
);
