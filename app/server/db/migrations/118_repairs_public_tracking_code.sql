-- Phase 101: public, non-sequential tracking code for repairs (read-only lookup foundation).
-- Additive + nullable. Does NOT affect repair status/payments/ledger/cashbox or any financial logic.
-- migrate.ts skips "duplicate column name" errors, so re-running ADD COLUMN is safe (idempotent).
ALTER TABLE repairs ADD COLUMN public_tracking_code TEXT;

-- Uniqueness enforced only when a code is set; many NULLs allowed (no backfill required).
CREATE UNIQUE INDEX IF NOT EXISTS idx_repairs_public_tracking_code
  ON repairs(public_tracking_code)
  WHERE public_tracking_code IS NOT NULL;
