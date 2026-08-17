ALTER TABLE perfume_raw_materials_v2 ADD COLUMN internal_code TEXT NULL;
ALTER TABLE perfume_raw_materials_v2 ADD COLUMN supplier_name TEXT NULL;
ALTER TABLE perfume_raw_materials_v2 ADD COLUMN origin_country TEXT NULL;
ALTER TABLE perfume_raw_materials_v2 ADD COLUMN batch_no TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_perfume_raw_materials_internal_code_unique
ON perfume_raw_materials_v2(internal_code)
WHERE internal_code IS NOT NULL AND internal_code <> '';
