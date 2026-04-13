import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { nowIso, PACKAGING_COMPONENTS, type PackagingComponentType } from './perfume.shared.js';
import { PermissionService } from './permission.service.js';

export type PackagingBatchMutationDeps = {
  auditService: AuditService;
  permissionService: PermissionService;
};

export type SyncDefaultPackagingBatchCost = (sizeId: string, componentType: PackagingComponentType) => string | null;

function ensureValidPackagingBatchInput(componentType: PackagingComponentType, unitCost: number, purchasedUnits: number, remainingUnits: number) {
  if (!PACKAGING_COMPONENTS.includes(componentType)) throw new Error('نوع عنصر التغليف غير صحيح');
  if (Number(unitCost) < 0) throw new Error('تكلفة الوحدة لا يمكن أن تكون سالبة');
  if (Number(purchasedUnits) < 0) throw new Error('الكمية المشتراة لا يمكن أن تكون سالبة');
  if (Number(remainingUnits) < 0) throw new Error('الرصيد المتبقي لا يمكن أن يكون سالبًا');
  if (Number(remainingUnits) > Number(purchasedUnits)) throw new Error('الرصيد المتبقي لا يمكن أن يتجاوز الكمية المشتراة');
}

export function createPackagingBatch(
  deps: PackagingBatchMutationDeps,
  input: { sizeId: string; componentType: PackagingComponentType; supplierName?: string | null; batchNo?: string | null; purchaseDate?: string | null; unitCost: number; purchasedUnits: number; remainingUnits?: number | null; notes?: string | null; isActive?: boolean; isDefault?: boolean; actorUserId: string },
  syncCost: SyncDefaultPackagingBatchCost
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_packaging', 'ليس لديك صلاحية إدارة دفعات تغليف العطور');
  const remainingUnits = input.remainingUnits == null ? Number(input.purchasedUnits) : Number(input.remainingUnits);
  ensureValidPackagingBatchInput(input.componentType, Number(input.unitCost), Number(input.purchasedUnits), remainingUnits);
  return withTransaction(() => {
    const size = db.prepare(`SELECT ps.id, ps.size_ml as sizeMl, pi.id as perfumeId, pi.name as perfumeName FROM perfume_sizes ps INNER JOIN perfume_items pi ON pi.id = ps.perfume_id WHERE ps.id = ?`).get(input.sizeId) as { id: string; sizeMl: number; perfumeId: string; perfumeName: string } | undefined;
    if (!size) throw new Error('الحجم غير موجود');
    const id = crypto.randomUUID();
    const ts = nowIso();
    if (input.isDefault) {
      db.prepare(`UPDATE perfume_packaging_batches SET is_default = 0, updated_at = ? WHERE size_id = ? AND component_type = ?`).run(ts, input.sizeId, input.componentType);
    }
    db.prepare(`
      INSERT INTO perfume_packaging_batches (id, size_id, component_type, supplier_name, batch_no, purchase_date, unit_cost, purchased_units, remaining_units, notes, is_active, is_default, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.sizeId, input.componentType, (input.supplierName ?? '').trim() || null, (input.batchNo ?? '').trim() || null, (input.purchaseDate ?? '').trim() || null, Number(input.unitCost), Number(input.purchasedUnits), remainingUnits, input.notes ?? null, input.isActive === false ? 0 : 1, input.isDefault ? 1 : 0, ts, ts);
    if (input.isDefault) syncCost(input.sizeId, input.componentType);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.packaging-batch.created', moduleKey: 'Perfumes', entityType: 'perfume_packaging_batch', entityId: id, metadata: { sizeId: input.sizeId, componentType: input.componentType, unitCost: Number(input.unitCost), purchasedUnits: Number(input.purchasedUnits), remainingUnits, supplierName: input.supplierName ?? null, batchNo: input.batchNo ?? null, isDefault: Boolean(input.isDefault) }, createdAt: ts });
    return { id };
  });
}

export function updatePackagingBatch(
  deps: PackagingBatchMutationDeps,
  input: { batchId: string; sizeId: string; componentType: PackagingComponentType; supplierName?: string | null; batchNo?: string | null; purchaseDate?: string | null; unitCost: number; purchasedUnits: number; remainingUnits: number; notes?: string | null; isActive?: boolean; isDefault?: boolean; actorUserId: string },
  syncCost: SyncDefaultPackagingBatchCost
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_packaging', 'ليس لديك صلاحية إدارة دفعات تغليف العطور');
  ensureValidPackagingBatchInput(input.componentType, Number(input.unitCost), Number(input.purchasedUnits), Number(input.remainingUnits));
  return withTransaction(() => {
    const existing = db.prepare(`SELECT id, size_id as sizeId, component_type as componentType FROM perfume_packaging_batches WHERE id = ?`).get(input.batchId) as { id: string; sizeId: string; componentType: PackagingComponentType } | undefined;
    if (!existing) throw new Error('دفعة التغليف غير موجودة');
    const size = db.prepare(`SELECT id FROM perfume_sizes WHERE id = ?`).get(input.sizeId) as { id: string } | undefined;
    if (!size) throw new Error('الحجم غير موجود');
    const ts = nowIso();
    if (input.isDefault) {
      db.prepare(`UPDATE perfume_packaging_batches SET is_default = 0, updated_at = ? WHERE size_id = ? AND component_type = ? AND id <> ?`).run(ts, input.sizeId, input.componentType, input.batchId);
    }
    db.prepare(`
      UPDATE perfume_packaging_batches
      SET size_id = ?, component_type = ?, supplier_name = ?, batch_no = ?, purchase_date = ?, unit_cost = ?, purchased_units = ?, remaining_units = ?, notes = ?, is_active = ?, is_default = ?, updated_at = ?
      WHERE id = ?
    `).run(input.sizeId, input.componentType, (input.supplierName ?? '').trim() || null, (input.batchNo ?? '').trim() || null, (input.purchaseDate ?? '').trim() || null, Number(input.unitCost), Number(input.purchasedUnits), Number(input.remainingUnits), input.notes ?? null, input.isActive === false ? 0 : 1, input.isDefault ? 1 : 0, ts, input.batchId);
    syncCost(existing.sizeId, existing.componentType);
    syncCost(input.sizeId, input.componentType);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.packaging-batch.updated', moduleKey: 'Perfumes', entityType: 'perfume_packaging_batch', entityId: input.batchId, metadata: { sizeId: input.sizeId, componentType: input.componentType, unitCost: Number(input.unitCost), purchasedUnits: Number(input.purchasedUnits), remainingUnits: Number(input.remainingUnits), supplierName: input.supplierName ?? null, batchNo: input.batchNo ?? null, isDefault: Boolean(input.isDefault), isActive: input.isActive !== false }, createdAt: ts });
    return { id: input.batchId };
  });
}

export function deletePackagingBatch(
  deps: PackagingBatchMutationDeps,
  input: { batchId: string; actorUserId: string },
  syncCost: SyncDefaultPackagingBatchCost
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_packaging', 'ليس لديك صلاحية إدارة دفعات تغليف العطور');
  return withTransaction(() => {
    const existing = db.prepare(`SELECT id, size_id as sizeId, component_type as componentType, purchased_units as purchasedUnits, remaining_units as remainingUnits FROM perfume_packaging_batches WHERE id = ?`).get(input.batchId) as { id: string; sizeId: string; componentType: PackagingComponentType; purchasedUnits: number; remainingUnits: number } | undefined;
    if (!existing) throw new Error('دفعة التغليف غير موجودة');
    if (Number(existing.remainingUnits) < Number(existing.purchasedUnits)) throw new Error('لا يمكن حذف دفعة تم استهلاك جزء منها في الإنتاج');
    db.prepare(`DELETE FROM perfume_packaging_batches WHERE id = ?`).run(input.batchId);
    syncCost(existing.sizeId, existing.componentType);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.packaging-batch.deleted', moduleKey: 'Perfumes', entityType: 'perfume_packaging_batch', entityId: input.batchId, metadata: { sizeId: existing.sizeId, componentType: existing.componentType }, createdAt: nowIso() });
    return { id: input.batchId };
  });
}
