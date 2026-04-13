ALTER TABLE perfume_sizes ADD COLUMN bottle_cost REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN liquid_cost_total REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN bottle_cost_per_unit REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN bottle_cost_total REAL NOT NULL DEFAULT 0;
