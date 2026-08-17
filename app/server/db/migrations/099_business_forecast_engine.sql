CREATE TABLE IF NOT EXISTS business_product_forecasts (
  product_id TEXT PRIMARY KEY,
  product_name TEXT,
  stock_qty REAL NOT NULL DEFAULT 0,
  avg_daily_qty_30d REAL NOT NULL DEFAULT 0,
  forecast_qty_7d REAL NOT NULL DEFAULT 0,
  forecast_qty_14d REAL NOT NULL DEFAULT 0,
  forecast_qty_30d REAL NOT NULL DEFAULT 0,
  days_to_stockout REAL,
  reorder_recommended_at TEXT,
  reorder_qty_suggested INTEGER NOT NULL DEFAULT 0,
  dead_stock_probability REAL NOT NULL DEFAULT 0,
  stockout_probability REAL NOT NULL DEFAULT 0,
  forecast_confidence REAL NOT NULL DEFAULT 0,
  forecast_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_product_forecasts_stockout
  ON business_product_forecasts(stockout_probability DESC, days_to_stockout ASC);

CREATE INDEX IF NOT EXISTS idx_business_product_forecasts_dead_stock
  ON business_product_forecasts(dead_stock_probability DESC);

CREATE TABLE IF NOT EXISTS business_customer_forecasts (
  customer_id TEXT PRIMARY KEY,
  customer_name TEXT,
  segment TEXT,
  last_sale_at TEXT,
  churn_risk REAL NOT NULL DEFAULT 0,
  expected_next_purchase_at TEXT,
  expected_spend_30d REAL NOT NULL DEFAULT 0,
  customer_health_score INTEGER NOT NULL DEFAULT 0,
  forecast_confidence REAL NOT NULL DEFAULT 0,
  forecast_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_customer_forecasts_churn
  ON business_customer_forecasts(churn_risk DESC, customer_health_score ASC);

CREATE TABLE IF NOT EXISTS business_supplier_forecasts (
  supplier_id TEXT PRIMARY KEY,
  supplier_name TEXT,
  risk_level TEXT,
  dependency_score REAL NOT NULL DEFAULT 0,
  purchase_recommendation_score REAL NOT NULL DEFAULT 0,
  forecast_confidence REAL NOT NULL DEFAULT 0,
  forecast_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_supplier_forecasts_recommendation
  ON business_supplier_forecasts(purchase_recommendation_score DESC);

CREATE INDEX IF NOT EXISTS idx_business_supplier_forecasts_risk
  ON business_supplier_forecasts(risk_level);

CREATE TABLE IF NOT EXISTS business_staff_forecasts (
  staff_id TEXT PRIMARY KEY,
  staff_name TEXT,
  sales_30d REAL NOT NULL DEFAULT 0,
  performance_trend TEXT,
  target_probability REAL NOT NULL DEFAULT 0,
  commission_forecast REAL,
  performance_risk REAL NOT NULL DEFAULT 0,
  forecast_confidence REAL NOT NULL DEFAULT 0,
  forecast_reason TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_staff_forecasts_risk
  ON business_staff_forecasts(performance_risk DESC);

CREATE TABLE IF NOT EXISTS business_forecast_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_forecast_snapshots_type_created
  ON business_forecast_snapshots(snapshot_type, created_at DESC);
