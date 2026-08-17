-- V8.7 Returns Transaction Safety
-- Idempotency is mandatory at service level and enforced at DB level.
-- Mirrors 054_sales_idempotency_transaction_safety.sql for the returns/refund path.

ALTER TABLE returns ADD COLUMN idempotency_key TEXT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_returns_idempotency_key_unique
  ON returns(idempotency_key)
  WHERE idempotency_key IS NOT NULL;
