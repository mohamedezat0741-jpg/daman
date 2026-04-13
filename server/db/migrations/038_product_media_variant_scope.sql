ALTER TABLE product_marketing_assets ADD COLUMN variant_type TEXT NOT NULL DEFAULT 'general';
ALTER TABLE product_marketing_assets ADD COLUMN variant_value TEXT;
ALTER TABLE product_marketing_assets ADD COLUMN caption TEXT;
ALTER TABLE product_marketing_assets ADD COLUMN marketing_note TEXT;
CREATE INDEX IF NOT EXISTS idx_product_marketing_assets_variant_scope ON product_marketing_assets(product_id, variant_type, variant_value, sort_order);
