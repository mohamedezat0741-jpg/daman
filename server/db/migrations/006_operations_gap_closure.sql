CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  purchase_no TEXT NOT NULL UNIQUE,
  supplier_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  subtotal REAL NOT NULL DEFAULT 0,
  discount_total REAL NOT NULL DEFAULT 0,
  tax_total REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  paid_cash REAL NOT NULL DEFAULT 0,
  paid_credit REAL NOT NULL DEFAULT 0,
  notes TEXT NULL,
  posted_at TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  name_snapshot TEXT NOT NULL,
  qty REAL NOT NULL,
  cost REAL NOT NULL,
  line_total REAL NOT NULL,
  FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS purchase_payments (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL,
  method TEXT NOT NULL,
  amount REAL NOT NULL,
  cashbox_id TEXT NULL,
  wallet_id TEXT NULL,
  reference_code TEXT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (wallet_id) REFERENCES wallets(id)
);

CREATE TABLE IF NOT EXISTS supplier_returns (
  id TEXT PRIMARY KEY,
  return_no TEXT NOT NULL UNIQUE,
  purchase_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  total REAL NOT NULL,
  refund_method TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (purchase_id) REFERENCES purchases(id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS supplier_return_items (
  id TEXT PRIMARY KEY,
  supplier_return_id TEXT NOT NULL,
  purchase_item_id TEXT NOT NULL,
  qty REAL NOT NULL,
  refund_total REAL NOT NULL,
  FOREIGN KEY (supplier_return_id) REFERENCES supplier_returns(id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_item_id) REFERENCES purchase_items(id)
);

CREATE TABLE IF NOT EXISTS stock_count_sessions (
  id TEXT PRIMARY KEY,
  session_no TEXT NOT NULL UNIQUE,
  warehouse_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  note TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  posted_at TEXT NULL,
  posted_by TEXT NULL,
  FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (posted_by) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS stock_count_lines (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  expected_qty REAL NOT NULL,
  counted_qty REAL NOT NULL,
  variance_qty REAL NOT NULL,
  FOREIGN KEY (session_id) REFERENCES stock_count_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id)
);
