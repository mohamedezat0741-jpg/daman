-- Phase 95B: public, non-sequential tracking code for invoices (read-only lookup foundation).
-- Additive + nullable. Does NOT affect sales totals/tax/discount/payments or any financial logic.
-- migrate.ts skips "duplicate column name" errors, so re-running ADD COLUMN is safe (idempotent).
ALTER TABLE sales ADD COLUMN public_tracking_code TEXT;

-- Uniqueness enforced only when a code is set; many NULLs allowed (no backfill required).
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_public_tracking_code
  ON sales(public_tracking_code)
  WHERE public_tracking_code IS NOT NULL;
