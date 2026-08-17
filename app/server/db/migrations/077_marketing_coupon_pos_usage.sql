ALTER TABLE marketing_coupons ADD COLUMN used_sale_id TEXT NULL;
ALTER TABLE marketing_coupons ADD COLUMN used_at TEXT NULL;

ALTER TABLE sales ADD COLUMN marketing_coupon_id TEXT NULL;
ALTER TABLE sales ADD COLUMN marketing_coupon_code TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_coupons_used_sale
  ON marketing_coupons(used_sale_id);

CREATE INDEX IF NOT EXISTS idx_sales_marketing_coupon
  ON sales(marketing_coupon_id);
