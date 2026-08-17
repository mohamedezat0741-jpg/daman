-- V8.2 Sales Transaction Safety
-- Idempotency is mandatory at service level and enforced at DB level.

ALTER TABLE sales ADD COLUMN idempotency_key TEXT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_idempotency_key_unique
  ON sales(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sales_created_user_total ON sales(user_id, created_at DESC, total);
