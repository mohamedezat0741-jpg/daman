ALTER TABLE marketing_logs ADD COLUMN queue_id TEXT NULL;
ALTER TABLE marketing_logs ADD COLUMN message_body TEXT NULL;
ALTER TABLE marketing_logs ADD COLUMN failure_reason TEXT NULL;
ALTER TABLE marketing_logs ADD COLUMN coupon_id TEXT NULL;
ALTER TABLE marketing_logs ADD COLUMN coupon_code TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_logs_queue_id
  ON marketing_logs(queue_id);

CREATE INDEX IF NOT EXISTS idx_marketing_logs_campaign_status
  ON marketing_logs(campaign_id, send_status);

CREATE INDEX IF NOT EXISTS idx_marketing_coupons_code_status
  ON marketing_coupons(coupon_code, status);
