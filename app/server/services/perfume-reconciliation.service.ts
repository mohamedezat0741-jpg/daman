import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { InventoryRepository } from '../repositories/inventory.repository.js';
import { AuditService } from './audit.service.js';
import { nowIso } from './perfume.shared.js';
import { PermissionService } from './permission.service.js';

type ReconcileDeps = {
  auditService: AuditService;
  inventoryRepo: InventoryRepository;
  permissionService: PermissionService;
};

type ReconcileInput = {
  batchId: string;
  actualQuantityBottles: number;
  actualLossMl?: number;
  notes?: string | null;
  actorUserId: string;
  warehouseId?: string;
};

type ProductionBatchRow = {
  id: string;
  batchNo: string;
  sizeId: string;
  quantityBottles: number;
  targetOutputMl: number;
  actualOutputMl: number;
  plannedLossMl: number;
  productId: string;
  sizeMl: number;
};

type ExistingReconciliationRow = {
  id: string;
  actualQuantityBottles: number;
  inventoryAdjustmentQty: number;
};

export function reconcilePerfumeProduction(deps: ReconcileDeps, input: ReconcileInput) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'reconcile_production', 'ليس لديك صلاحية تسوية دفعات إنتاج العطور');
  const batchId = String(input.batchId ?? '').trim();
  const actualQty = Number(input.actualQuantityBottles ?? 0);
  const actualLossMl = Number(input.actualLossMl ?? 0);
  if (!batchId) throw new Error('معرّف الدفعة مطلوب');
  if (!Number.isFinite(actualQty) || actualQty < 0) throw new Error('الكمية الفعلية يجب أن تكون صفر أو أكبر');
  if (!Number.isFinite(actualLossMl) || actualLossMl < 0) throw new Error('الفاقد الفعلي يجب أن يكون صفر أو أكبر');
  const warehouseId = String(input.warehouseId ?? 'wh-main');
  return withTransaction(() => {
    const batch = db.prepare(`
      SELECT pp.id, pp.batch_no as batchNo, pp.size_id as sizeId, pp.quantity_bottles as quantityBottles,
             pp.target_output_ml as targetOutputMl, pp.actual_output_ml as actualOutputMl, pp.loss_ml as plannedLossMl,
             ps.product_id as productId, ps.size_ml as sizeMl
      FROM perfume_production_batches_v2 pp
      INNER JOIN perfume_sizes ps ON ps.id = pp.size_id
      WHERE pp.id = ?
    `).get(batchId) as ProductionBatchRow | undefined;
    if (!batch) throw new Error('دفعة الإنتاج غير موجودة');

    const reconciledOutputMl = Number(batch.sizeMl ?? 0) * actualQty;
    const existing = db.prepare(`
      SELECT id, actual_quantity_bottles as actualQuantityBottles, inventory_adjustment_qty as inventoryAdjustmentQty
      FROM perfume_production_reconciliations
      WHERE production_id = ?
    `).get(batchId) as ExistingReconciliationRow | undefined;
    const previousActualQty = Number(existing?.actualQuantityBottles ?? batch.quantityBottles);
    const inventoryAdjustmentQty = actualQty - previousActualQty;
    const ts = nowIso();

    if (inventoryAdjustmentQty > 0) {
      deps.inventoryRepo.moveIn({ warehouseId, productId: batch.productId, qty: inventoryAdjustmentQty, refType: 'perfume_production_reconciliation', refId: batchId, userId: input.actorUserId, createdAt: ts });
    } else if (inventoryAdjustmentQty < 0) {
      deps.inventoryRepo.ensureAvailable(batch.productId, warehouseId, Math.abs(inventoryAdjustmentQty));
      deps.inventoryRepo.moveOut({ warehouseId, productId: batch.productId, qty: Math.abs(inventoryAdjustmentQty), refType: 'perfume_production_reconciliation', refId: batchId, userId: input.actorUserId, createdAt: ts });
    }

    const note = String(input.notes ?? '').trim() || null;
    if (existing) {
      db.prepare(`
        UPDATE perfume_production_reconciliations
        SET actual_quantity_bottles = ?, actual_output_ml = ?, actual_loss_ml = ?, inventory_adjustment_qty = inventory_adjustment_qty + ?, notes = ?, updated_at = ?, updated_by = ?
        WHERE production_id = ?
      `).run(actualQty, reconciledOutputMl, actualLossMl, inventoryAdjustmentQty, note, ts, input.actorUserId, batchId);
    } else {
      db.prepare(`
        INSERT INTO perfume_production_reconciliations (
          id, production_id, actual_quantity_bottles, actual_output_ml, actual_loss_ml, inventory_adjustment_qty,
          notes, created_at, created_by, updated_at, updated_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), batchId, actualQty, reconciledOutputMl, actualLossMl, inventoryAdjustmentQty, note, ts, input.actorUserId, ts, input.actorUserId);
    }

    deps.auditService.record({
      actorUserId: input.actorUserId,
      actionType: 'perfume.production.reconciled',
      moduleKey: 'Perfumes',
      entityType: 'perfume_production_reconciliation',
      entityId: batchId,
      metadata: {
        batchNo: batch.batchNo,
        batchId,
        plannedQuantityBottles: batch.quantityBottles,
        previousActualQuantityBottles: previousActualQty,
        actualQuantityBottles: actualQty,
        plannedLossMl: batch.plannedLossMl,
        actualLossMl,
        inventoryAdjustmentQty,
        warehouseId,
        notes: note
      },
      createdAt: ts
    });

    const reconciliationId = existing?.id ?? (db.prepare(`SELECT id FROM perfume_production_reconciliations WHERE production_id = ?`).get(batchId) as { id: string }).id;
    return { reconciliationId, batchId, inventoryAdjustmentQty, reconciledQuantityBottles: actualQty, reconciledLossMl: actualLossMl };
  });
}
