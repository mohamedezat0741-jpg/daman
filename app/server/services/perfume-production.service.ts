import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { InventoryRepository } from '../repositories/inventory.repository.js';
import { AuditService } from './audit.service.js';
import { nowIso, type PackagingComponentType } from './perfume.shared.js';
import { PermissionService } from './permission.service.js';

export type PerfumeProductionDeps = {
  auditService: AuditService;
  inventoryRepo: InventoryRepository;
  permissionService: PermissionService;
};

type DefaultPackagingBatch = {
  id: string;
  unitCost: number;
  remainingUnits: number;
  supplierName?: string | null;
  batchNo?: string | null;
};

export type GetDefaultPackagingBatch = (
  sizeId: string,
  componentType: PackagingComponentType
) => DefaultPackagingBatch | undefined;

export function producePerfumeBatch(
  deps: PerfumeProductionDeps,
  input: {
    perfumeId: string;
    sizeId: string;
    quantityBottles: number;
    lossPercent?: number;
    notes?: string | null;
    userId: string;
    warehouseId?: string;
  },
  getDefaultPackagingBatch: GetDefaultPackagingBatch
) {
  deps.permissionService.ensure(input.userId, 'Perfumes', 'manage_production', 'ليس لديك صلاحية إدارة إنتاج العطور');
  if (!(input.quantityBottles > 0)) throw new Error('عدد الزجاجات يجب أن يكون أكبر من صفر');
  const lossPercent = Number(input.lossPercent ?? 0);
  if (Number.isNaN(lossPercent) || lossPercent < 0 || lossPercent > 100) throw new Error('نسبة الفاقد يجب أن تكون بين 0 و 100');

  return withTransaction(() => {
    const warehouseId = input.warehouseId ?? 'wh-main';
    const size = db.prepare(`
      SELECT ps.id, ps.size_ml as sizeMl, ps.product_id as productId, ps.price,
             ps.bottle_cost as bottleCost, ps.sprayer_cost as sprayerCost, ps.cap_cost as capCost,
             ps.box_cost as boxCost, ps.label_cost as labelCost,
             pi.id as perfumeId, pi.name as perfumeName
      FROM perfume_sizes ps
      INNER JOIN perfume_items pi ON pi.id = ps.perfume_id
      WHERE ps.id = ?
    `).get(input.sizeId) as { id: string; sizeMl: number; productId: string; price: number; bottleCost?: number; sprayerCost?: number; capCost?: number; boxCost?: number; labelCost?: number; perfumeId: string; perfumeName: string } | undefined;
    if (!size) throw new Error('حجم العطر غير موجود');
    if (size.perfumeId !== input.perfumeId) throw new Error('الحجم لا يتبع العطر المحدد');

    const formula = db.prepare(`SELECT id, cost_per_ml as costPerMl FROM perfume_formulas_v2 WHERE perfume_id = ?`).get(input.perfumeId) as { id: string; costPerMl: number } | undefined;
    if (!formula) throw new Error('لا توجد تركيبة محفوظة لهذا العطر');

    const lines = db.prepare(`
      SELECT pfl.material_id as materialId, pfl.percentage, prm.name as materialName, prm.stock_ml as stockMl, prm.cost_per_ml as costPerMl
      FROM perfume_formula_lines_v2 pfl
      INNER JOIN perfume_raw_materials_v2 prm ON prm.id = pfl.material_id
      WHERE pfl.formula_id = ?
      ORDER BY pfl.sort_order ASC
    `).all(formula.id) as Array<{ materialId: string; percentage: number; materialName: string; stockMl: number; costPerMl: number }>;
    if (!lines.length) throw new Error('التركيبة فارغة');

    const targetOutputMl = Number(size.sizeMl) * Number(input.quantityBottles);
    const lossMl = targetOutputMl * (lossPercent / 100);
    const consumedLiquidMl = targetOutputMl + lossMl;
    const actualOutputMl = targetOutputMl;
    const effectiveYieldPercent = consumedLiquidMl > 0 ? (actualOutputMl * 100) / consumedLiquidMl : 100;
    const ts = nowIso();

    let liquidCostTotal = 0;
    const consumptions = lines.map((line) => {
      const consumedMl = (consumedLiquidMl * Number(line.percentage)) / 100;
      if (Number(line.stockMl) < consumedMl) {
        throw new Error(`المخزون الخام غير كافٍ للخامة: ${line.materialName}`);
      }
      const cost = consumedMl * Number(line.costPerMl);
      liquidCostTotal += cost;
      return { ...line, consumedMl, cost };
    });

    consumptions.forEach((item) => {
      db.prepare(`UPDATE perfume_raw_materials_v2 SET stock_ml = stock_ml - ?, updated_at = ? WHERE id = ?`)
        .run(item.consumedMl, ts, item.materialId);
    });

    const batchId = crypto.randomUUID();
    const batchNo = `PBF-${Date.now()}`;
    const quantity = Number(input.quantityBottles);
    const bottleBatch = getDefaultPackagingBatch(size.id, 'bottle');
    const sprayerBatch = getDefaultPackagingBatch(size.id, 'sprayer');
    const capBatch = getDefaultPackagingBatch(size.id, 'cap');
    const boxBatch = getDefaultPackagingBatch(size.id, 'box');
    const labelBatch = getDefaultPackagingBatch(size.id, 'label');

    const bottleCostPerUnit = bottleBatch ? Number(bottleBatch.unitCost ?? 0) : Number(size.bottleCost ?? 0);
    const sprayerCostPerUnit = sprayerBatch ? Number(sprayerBatch.unitCost ?? 0) : Number(size.sprayerCost ?? 0);
    const capCostPerUnit = capBatch ? Number(capBatch.unitCost ?? 0) : Number(size.capCost ?? 0);
    const boxCostPerUnit = boxBatch ? Number(boxBatch.unitCost ?? 0) : Number(size.boxCost ?? 0);
    const labelCostPerUnit = labelBatch ? Number(labelBatch.unitCost ?? 0) : Number(size.labelCost ?? 0);

    const requiredBatches = [
      { componentType: 'bottle' as const, row: bottleBatch },
      { componentType: 'sprayer' as const, row: sprayerBatch },
      { componentType: 'cap' as const, row: capBatch },
      { componentType: 'box' as const, row: boxBatch },
      { componentType: 'label' as const, row: labelBatch }
    ];

    for (const item of requiredBatches) {
      if (item.row && Number(item.row.remainingUnits ?? 0) < quantity) {
        throw new Error(`رصيد دفعة التغليف غير كافٍ لعنصر ${item.componentType}`);
      }
    }

    const packagingCostPerUnit = bottleCostPerUnit + sprayerCostPerUnit + capCostPerUnit + boxCostPerUnit + labelCostPerUnit;
    const bottleCostTotal = bottleCostPerUnit * quantity;
    const sprayerCostTotal = sprayerCostPerUnit * quantity;
    const capCostTotal = capCostPerUnit * quantity;
    const boxCostTotal = boxCostPerUnit * quantity;
    const labelCostTotal = labelCostPerUnit * quantity;
    const packagingCostTotal = packagingCostPerUnit * quantity;
    const lossCostTotal = liquidCostTotal * (lossPercent / Math.max(100 + lossPercent, 1));
    const totalCost = liquidCostTotal + packagingCostTotal;
    const unitCost = totalCost / quantity;

    db.prepare(`
      INSERT INTO perfume_production_batches_v2 (
        id, perfume_id, size_id, batch_no, quantity_bottles, produced_ml, target_output_ml, actual_output_ml, loss_percent, loss_ml, loss_cost_total, consumed_liquid_ml, effective_yield_percent, total_cost, liquid_cost_total, bottle_cost_per_unit, bottle_cost_total, packaging_cost_per_unit, packaging_cost_total, sprayer_cost_total, cap_cost_total, box_cost_total, label_cost_total, bottle_batch_id, sprayer_batch_id, cap_batch_id, box_batch_id, label_batch_id, cost_per_ml, unit_cost, notes, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(batchId, input.perfumeId, input.sizeId, batchNo, quantity, actualOutputMl, targetOutputMl, actualOutputMl, lossPercent, lossMl, lossCostTotal, consumedLiquidMl, effectiveYieldPercent, totalCost, liquidCostTotal, bottleCostPerUnit, bottleCostTotal, packagingCostPerUnit, packagingCostTotal, sprayerCostTotal, capCostTotal, boxCostTotal, labelCostTotal, bottleBatch?.id ?? null, sprayerBatch?.id ?? null, capBatch?.id ?? null, boxBatch?.id ?? null, labelBatch?.id ?? null, formula.costPerMl, unitCost, (input.notes ?? '').trim() || null, ts, input.userId);

    for (const item of requiredBatches) {
      if (item.row) {
        db.prepare(`UPDATE perfume_packaging_batches SET remaining_units = remaining_units - ?, updated_at = ? WHERE id = ?`).run(quantity, ts, item.row.id);
      }
    }

    consumptions.forEach((item) => {
      db.prepare(`
        INSERT INTO perfume_production_consumptions_v2 (id, production_id, material_id, consumed_ml, cost_snapshot)
        VALUES (?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), batchId, item.materialId, item.consumedMl, item.cost);
    });

    db.prepare(`UPDATE products SET cost_price = ?, updated_at = ? WHERE id = ?`).run(unitCost, ts, size.productId);
    deps.inventoryRepo.moveIn({
      warehouseId,
      productId: size.productId,
      qty: input.quantityBottles,
      refType: 'perfume_production',
      refId: batchId,
      userId: input.userId,
      createdAt: ts
    });

    deps.auditService.record({
      actorUserId: input.userId,
      actionType: 'perfume.production.created',
      moduleKey: 'Perfumes',
      entityType: 'perfume_production',
      entityId: batchId,
      metadata: {
        perfumeId: input.perfumeId,
        sizeId: input.sizeId,
        quantityBottles: input.quantityBottles,
        batchNo,
        totalCost,
        liquidCostTotal,
        bottleCostPerUnit,
        bottleCostTotal,
        packagingCostPerUnit,
        packagingCostTotal,
        sprayerCostTotal,
        capCostTotal,
        boxCostTotal,
        labelCostTotal,
        bottleBatchId: bottleBatch?.id ?? null,
        sprayerBatchId: sprayerBatch?.id ?? null,
        capBatchId: capBatch?.id ?? null,
        boxBatchId: boxBatch?.id ?? null,
        labelBatchId: labelBatch?.id ?? null,
        targetOutputMl,
        actualOutputMl,
        consumedLiquidMl,
        lossPercent,
        lossMl,
        lossCostTotal,
        effectiveYieldPercent,
        notes: (input.notes ?? '').trim() || null,
        warehouseId
      },
      createdAt: ts
    });

    return { batchId, batchNo, unitCost, totalCost, lossMl, lossPercent, effectiveYieldPercent };
  });
}
