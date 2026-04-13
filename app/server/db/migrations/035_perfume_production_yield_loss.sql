ALTER TABLE perfume_production_batches_v2 ADD COLUMN target_output_ml REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN actual_output_ml REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN loss_percent REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN loss_ml REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN loss_cost_total REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN consumed_liquid_ml REAL NOT NULL DEFAULT 0;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN effective_yield_percent REAL NOT NULL DEFAULT 100;
ALTER TABLE perfume_production_batches_v2 ADD COLUMN notes TEXT;

UPDATE perfume_production_batches_v2
SET target_output_ml = COALESCE(target_output_ml, produced_ml, 0),
    actual_output_ml = COALESCE(actual_output_ml, produced_ml, 0),
    consumed_liquid_ml = COALESCE(consumed_liquid_ml, produced_ml, 0),
    loss_percent = COALESCE(loss_percent, 0),
    loss_ml = COALESCE(loss_ml, 0),
    loss_cost_total = COALESCE(loss_cost_total, 0),
    effective_yield_percent = CASE
      WHEN COALESCE(consumed_liquid_ml, produced_ml, 0) <= 0 THEN 100
      ELSE ROUND((COALESCE(actual_output_ml, produced_ml, 0) * 100.0) / COALESCE(consumed_liquid_ml, produced_ml, 0), 4)
    END
WHERE target_output_ml = 0 OR actual_output_ml = 0 OR consumed_liquid_ml = 0;
