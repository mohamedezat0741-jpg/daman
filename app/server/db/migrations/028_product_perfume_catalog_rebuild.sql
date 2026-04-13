ALTER TABLE products ADD COLUMN short_name TEXT;
ALTER TABLE products ADD COLUMN brand_name TEXT;
ALTER TABLE products ADD COLUMN supplier_name TEXT;
ALTER TABLE products ADD COLUMN tax_rate REAL NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN reorder_qty REAL NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN shelf_code TEXT;
ALTER TABLE products ADD COLUMN purchase_unit_name TEXT;
ALTER TABLE products ADD COLUMN sale_unit_name TEXT;
ALTER TABLE products ADD COLUMN package_units_count REAL NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN unit_size_value REAL;
ALTER TABLE products ADD COLUMN unit_size_unit TEXT;
ALTER TABLE products ADD COLUMN alternate_barcode TEXT;
ALTER TABLE products ADD COLUMN origin_country TEXT;
ALTER TABLE products ADD COLUMN requires_expiry INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN requires_batch_no INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN allow_price_override INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0;

ALTER TABLE perfume_brands ADD COLUMN code TEXT;
ALTER TABLE perfume_brands ADD COLUMN origin_country TEXT;
ALTER TABLE perfume_brands ADD COLUMN notes TEXT;
ALTER TABLE perfume_brands ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;

ALTER TABLE perfume_items ADD COLUMN code TEXT;
ALTER TABLE perfume_items ADD COLUMN fragrance_family TEXT;
ALTER TABLE perfume_items ADD COLUMN concentration_type TEXT;
ALTER TABLE perfume_items ADD COLUMN gender_target TEXT;
ALTER TABLE perfume_items ADD COLUMN launch_year INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_alternate_barcode ON products(alternate_barcode) WHERE alternate_barcode IS NOT NULL AND alternate_barcode <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_perfume_brands_code ON perfume_brands(code) WHERE code IS NOT NULL AND code <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_perfume_items_code ON perfume_items(code) WHERE code IS NOT NULL AND code <> '';
