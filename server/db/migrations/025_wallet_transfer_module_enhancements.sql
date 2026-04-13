ALTER TABLE wallet_transfer_operations ADD COLUMN reference_code TEXT NULL;
ALTER TABLE wallet_transfer_operations ADD COLUMN commission_mode TEXT NOT NULL DEFAULT 'deducted';

CREATE INDEX IF NOT EXISTS idx_wallet_transfer_operations_reference_code
  ON wallet_transfer_operations(reference_code);
