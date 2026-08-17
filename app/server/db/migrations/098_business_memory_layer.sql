CREATE TABLE IF NOT EXISTS business_memory_snapshots (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  module TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT,
  context_id TEXT,
  context_type TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_memory_snapshots_created_at ON business_memory_snapshots(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_business_memory_snapshots_source ON business_memory_snapshots(source);
CREATE INDEX IF NOT EXISTS idx_business_memory_snapshots_module ON business_memory_snapshots(module);

CREATE TABLE IF NOT EXISTS business_memory_events (
  id TEXT PRIMARY KEY,
  snapshot_id TEXT,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT,
  context_id TEXT,
  context_type TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(snapshot_id) REFERENCES business_memory_snapshots(id)
);

CREATE INDEX IF NOT EXISTS idx_business_memory_events_created_at ON business_memory_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_business_memory_events_type ON business_memory_events(event_type);

CREATE TABLE IF NOT EXISTS business_product_memory (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  sku TEXT,
  name TEXT,
  current_qty REAL NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  reorder_qty REAL NOT NULL DEFAULT 0,
  average_daily_sales_30 REAL,
  stock_days_remaining REAL,
  stockout_risk TEXT,
  movement_class TEXT,
  supplier_name TEXT,
  last_sale_at TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_product_memory_product_id ON business_product_memory(product_id);
CREATE INDEX IF NOT EXISTS idx_business_product_memory_risk ON business_product_memory(stockout_risk);
CREATE INDEX IF NOT EXISTS idx_business_product_memory_movement ON business_product_memory(movement_class);

CREATE TABLE IF NOT EXISTS business_supplier_memory (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL,
  code TEXT,
  name TEXT,
  phone TEXT,
  balance REAL NOT NULL DEFAULT 0,
  last_purchase_at TEXT,
  pending_purchases INTEGER NOT NULL DEFAULT 0,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_level TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_supplier_memory_supplier_id ON business_supplier_memory(supplier_id);
CREATE INDEX IF NOT EXISTS idx_business_supplier_memory_risk_level ON business_supplier_memory(risk_level);

CREATE TABLE IF NOT EXISTS business_customer_memory (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  code TEXT,
  name TEXT,
  phone TEXT,
  last_purchase_at TEXT,
  dormant_days INTEGER,
  total_sales REAL NOT NULL DEFAULT 0,
  status TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_customer_memory_customer_id ON business_customer_memory(customer_id);
CREATE INDEX IF NOT EXISTS idx_business_customer_memory_status ON business_customer_memory(status);

CREATE TABLE IF NOT EXISTS business_staff_memory (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  name TEXT,
  role TEXT,
  status TEXT,
  sales_count_30d INTEGER NOT NULL DEFAULT 0,
  total_sales_30d REAL NOT NULL DEFAULT 0,
  performance_rank INTEGER,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_staff_memory_staff_id ON business_staff_memory(staff_id);
CREATE INDEX IF NOT EXISTS idx_business_staff_memory_rank ON business_staff_memory(performance_rank);
