ALTER TABLE product_marketing_assets ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE product_marketing_assets ADD COLUMN thumbnail_path TEXT NULL;
ALTER TABLE product_marketing_assets ADD COLUMN duration_seconds REAL NULL;
CREATE INDEX IF NOT EXISTS idx_product_marketing_assets_product_sort ON product_marketing_assets(product_id, asset_kind, is_primary DESC, sort_order ASC, created_at DESC);
