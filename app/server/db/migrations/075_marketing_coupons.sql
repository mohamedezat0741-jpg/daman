CREATE TABLE IF NOT EXISTS marketing_coupons (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  campaign_id TEXT NULL,
  goal TEXT NOT NULL,
  coupon_code TEXT NOT NULL,
  coupon_type TEXT NOT NULL,
  discount_type TEXT NOT NULL,
  discount_value REAL NOT NULL,
  min_basket_value REAL NOT NULL,
  expires_at TEXT NULL,
  reason TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  expected_revenue REAL NOT NULL,
  expected_margin REAL NOT NULL,
  expected_profit REAL NOT NULL,
  risk_score REAL NOT NULL,
  confidence_score REAL NOT NULL,
  confidence_level TEXT NOT NULL,
  safety_level TEXT NOT NULL,
  margin_safety TEXT NOT NULL,
  inventory_impact TEXT NOT NULL,
  target_reason TEXT NOT NULL,
  recommended_message TEXT NOT NULL,
  warnings_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'suggested',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_marketing_coupons_customer_goal_status ON marketing_coupons (customer_id, goal, status);
CREATE INDEX IF NOT EXISTS idx_marketing_coupons_campaign_id ON marketing_coupons (campaign_id);
