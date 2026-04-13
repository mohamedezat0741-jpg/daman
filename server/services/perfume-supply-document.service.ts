import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { type AuditService } from './audit.service.js';
import { nowIso, PACKAGING_COMPONENTS, type PackagingComponentType } from './perfume.shared.js';
import { type PermissionService } from './permission.service.js';

type SupplyDeps = {
  auditService: AuditService;
  permissionService: PermissionService;
};

type ResolveExistingRawMaterial = (input: { name: string; internalCode?: string | null }) => { id: string } | null;
type SyncDefaultPackagingBatchCost = (sizeId: string, componentType: PackagingComponentType) => void;

export function createSupplyDocument(
  deps: SupplyDeps,
  input: { supplierName?: string | null; purchaseDate?: string | null; notes?: string | null; actorUserId: string }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_purchases', 'ليس لديك صلاحية إدارة مشتريات قسم العطور');
  return withTransaction(() => {
    const id = crypto.randomUUID();
    const ts = nowIso();
    db.prepare(`
      INSERT INTO perfume_supply_documents (id, supplier_name, purchase_date, notes, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'draft', ?, ?)
    `).run(id, (input.supplierName ?? '').trim() || null, (input.purchaseDate ?? '').trim() || null, input.notes ?? null, ts, ts);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.supply-document.created', moduleKey: 'Perfumes', entityType: 'perfume_supply_document', entityId: id, metadata: { supplierName: input.supplierName ?? null, purchaseDate: input.purchaseDate ?? null }, createdAt: ts });
    return { id };
  });
}

export function addSupplyDocumentLine(
  deps: SupplyDeps,
  input: {
    documentId: string;
    lineType: 'raw_material' | 'packaging';
    existingMaterialId?: string | null;
    rawName?: string | null;
    materialType?: 'oil' | 'alcohol' | 'fixative' | 'other';
    internalCode?: string | null;
    originCountry?: string | null;
    batchNo?: string | null;
    rawCostPerMl?: number | null;
    rawQuantityMl?: number | null;
    rawMinStockMl?: number | null;
    sizeId?: string | null;
    componentType?: PackagingComponentType | null;
    packagingUnitCost?: number | null;
    packagingQuantityUnits?: number | null;
    makeDefault?: boolean;
    notes?: string | null;
    actorUserId: string;
  }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_purchases', 'ليس لديك صلاحية إدارة مشتريات قسم العطور');
  return withTransaction(() => {
    const document = db.prepare(`SELECT id, status FROM perfume_supply_documents WHERE id = ?`).get(input.documentId) as { id: string; status: 'draft' | 'posted' } | undefined;
    if (!document) throw new Error('مستند الشراء غير موجود');
    if (document.status !== 'draft') throw new Error('لا يمكن تعديل مستند شراء معتمد');
    const lineId = crypto.randomUUID();
    const ts = nowIso();
    if (input.lineType === 'raw_material') {
      const name = String(input.rawName ?? '').trim();
      if (!name) throw new Error('اسم الخامة مطلوب');
      const quantity = Number(input.rawQuantityMl ?? 0);
      const cost = Number(input.rawCostPerMl ?? 0);
      const minStock = Number(input.rawMinStockMl ?? 0);
      if (!(quantity > 0)) throw new Error('كمية الخامة يجب أن تكون أكبر من صفر');
      if (cost < 0) throw new Error('تكلفة المللي لا يمكن أن تكون سالبة');
      if (minStock < 0) throw new Error('الحد الأدنى لا يمكن أن يكون سالبًا');
      if (input.existingMaterialId) {
        const material = db.prepare(`SELECT id FROM perfume_raw_materials_v2 WHERE id = ?`).get(input.existingMaterialId) as { id: string } | undefined;
        if (!material) throw new Error('الخامة المختارة غير موجودة');
      }
      db.prepare(`
        INSERT INTO perfume_supply_document_lines (id, document_id, line_type, existing_material_id, raw_name, material_type, internal_code, origin_country, batch_no, raw_cost_per_ml, raw_quantity_ml, raw_min_stock_ml, notes, created_at, updated_at)
        VALUES (?, ?, 'raw_material', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(lineId, input.documentId, input.existingMaterialId ?? null, name, input.materialType ?? 'oil', (input.internalCode ?? '').trim() || null, (input.originCountry ?? '').trim() || null, (input.batchNo ?? '').trim() || null, cost, quantity, minStock, input.notes ?? null, ts, ts);
    } else {
      const sizeId = String(input.sizeId ?? '').trim();
      const componentType = input.componentType as PackagingComponentType | undefined;
      const quantity = Number(input.packagingQuantityUnits ?? 0);
      const cost = Number(input.packagingUnitCost ?? 0);
      if (!sizeId) throw new Error('الحجم مطلوب لبند التغليف');
      const size = db.prepare(`SELECT id FROM perfume_sizes WHERE id = ?`).get(sizeId) as { id: string } | undefined;
      if (!size) throw new Error('الحجم غير موجود');
      if (!componentType || !PACKAGING_COMPONENTS.includes(componentType)) throw new Error('نوع عنصر التغليف غير صحيح');
      if (!(quantity > 0)) throw new Error('كمية التغليف يجب أن تكون أكبر من صفر');
      if (cost < 0) throw new Error('تكلفة الوحدة لا يمكن أن تكون سالبة');
      db.prepare(`
        INSERT INTO perfume_supply_document_lines (id, document_id, line_type, size_id, component_type, batch_no, packaging_unit_cost, packaging_quantity_units, make_default, notes, created_at, updated_at)
        VALUES (?, ?, 'packaging', ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(lineId, input.documentId, sizeId, componentType, (input.batchNo ?? '').trim() || null, cost, quantity, input.makeDefault ? 1 : 0, input.notes ?? null, ts, ts);
    }
    db.prepare(`UPDATE perfume_supply_documents SET updated_at = ? WHERE id = ?`).run(ts, input.documentId);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.supply-document.line-added', moduleKey: 'Perfumes', entityType: 'perfume_supply_document', entityId: input.documentId, metadata: { lineId, lineType: input.lineType }, createdAt: ts });
    return { id: lineId };
  });
}

export function deleteSupplyDocumentLine(
  deps: SupplyDeps,
  input: { lineId: string; actorUserId: string }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_purchases', 'ليس لديك صلاحية إدارة مشتريات قسم العطور');
  return withTransaction(() => {
    const line = db.prepare(`SELECT id, document_id as documentId FROM perfume_supply_document_lines WHERE id = ?`).get(input.lineId) as { id: string; documentId: string } | undefined;
    if (!line) throw new Error('بند المستند غير موجود');
    const document = db.prepare(`SELECT status FROM perfume_supply_documents WHERE id = ?`).get(line.documentId) as { status: 'draft' | 'posted' } | undefined;
    if (!document) throw new Error('مستند الشراء غير موجود');
    if (document.status !== 'draft') throw new Error('لا يمكن حذف بند من مستند معتمد');
    const ts = nowIso();
    db.prepare(`DELETE FROM perfume_supply_document_lines WHERE id = ?`).run(input.lineId);
    db.prepare(`UPDATE perfume_supply_documents SET updated_at = ? WHERE id = ?`).run(ts, line.documentId);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.supply-document.line-deleted', moduleKey: 'Perfumes', entityType: 'perfume_supply_document', entityId: line.documentId, metadata: { lineId: input.lineId }, createdAt: ts });
    return { id: input.lineId };
  });
}

export function postSupplyDocument(
  deps: SupplyDeps,
  input: { documentId: string; actorUserId: string },
  callbacks: {
    resolveExistingRawMaterial: ResolveExistingRawMaterial;
    syncDefaultPackagingBatchCost: SyncDefaultPackagingBatchCost;
  }
) {
  deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_purchases', 'ليس لديك صلاحية إدارة مشتريات قسم العطور');
  return withTransaction(() => {
    const document = db.prepare(`SELECT id, supplier_name as supplierName, purchase_date as purchaseDate, status FROM perfume_supply_documents WHERE id = ?`).get(input.documentId) as { id: string; supplierName?: string | null; purchaseDate?: string | null; status: 'draft' | 'posted' } | undefined;
    if (!document) throw new Error('مستند الشراء غير موجود');
    if (document.status !== 'draft') throw new Error('مستند الشراء معتمد بالفعل');
    const lines = db.prepare(`SELECT * FROM perfume_supply_document_lines WHERE document_id = ? ORDER BY created_at ASC`).all(input.documentId) as Array<any>;
    if (!lines.length) throw new Error('لا يمكن اعتماد مستند بدون بنود');
    const ts = nowIso();
    for (const line of lines) {
      if (line.line_type === 'raw_material') {
        const explicitId = String(line.existing_material_id ?? '').trim() || null;
        let materialId = explicitId;
        if (materialId) {
          const existing = db.prepare(`SELECT id FROM perfume_raw_materials_v2 WHERE id = ?`).get(materialId) as { id: string } | undefined;
          if (!existing) throw new Error(`الخامة المرتبطة بالبند غير موجودة: ${line.raw_name ?? ''}`);
        }
        if (!materialId) {
          const resolved = callbacks.resolveExistingRawMaterial({ name: String(line.raw_name ?? ''), internalCode: line.internal_code ?? null });
          materialId = resolved?.id ?? null;
        }
        if (materialId) {
          db.prepare(`
            UPDATE perfume_raw_materials_v2
            SET name = COALESCE(NULLIF(?, ''), name),
                material_type = COALESCE(?, material_type),
                internal_code = COALESCE(NULLIF(?, ''), internal_code),
                supplier_name = COALESCE(NULLIF(?, ''), supplier_name),
                origin_country = COALESCE(NULLIF(?, ''), origin_country),
                batch_no = COALESCE(NULLIF(?, ''), batch_no),
                cost_per_ml = ?,
                stock_ml = stock_ml + ?,
                min_stock_ml = CASE WHEN ? > 0 THEN ? ELSE min_stock_ml END,
                updated_at = ?
            WHERE id = ?
          `).run(String(line.raw_name ?? ''), line.material_type ?? null, String(line.internal_code ?? ''), String(document.supplierName ?? ''), String(line.origin_country ?? ''), String(line.batch_no ?? ''), Number(line.raw_cost_per_ml ?? 0), Number(line.raw_quantity_ml ?? 0), Number(line.raw_min_stock_ml ?? 0), Number(line.raw_min_stock_ml ?? 0), ts, materialId);
        } else {
          materialId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO perfume_raw_materials_v2 (id, name, material_type, internal_code, supplier_name, origin_country, batch_no, cost_per_ml, stock_ml, min_stock_ml, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(materialId, String(line.raw_name ?? '').trim(), line.material_type ?? 'oil', String(line.internal_code ?? '').trim() || null, String(document.supplierName ?? '').trim() || null, String(line.origin_country ?? '').trim() || null, String(line.batch_no ?? '').trim() || null, Number(line.raw_cost_per_ml ?? 0), Number(line.raw_quantity_ml ?? 0), Number(line.raw_min_stock_ml ?? 0), line.notes ?? null, ts, ts);
        }
      } else if (line.line_type === 'packaging') {
        const sizeId = String(line.size_id ?? '').trim();
        const componentType = line.component_type as PackagingComponentType;
        if (!sizeId) throw new Error('الحجم مفقود في بند التغليف');
        if (!PACKAGING_COMPONENTS.includes(componentType)) throw new Error('نوع عنصر التغليف غير صحيح في بند التغليف');
        if (Number(line.make_default ?? 0)) {
          db.prepare(`UPDATE perfume_packaging_batches SET is_default = 0, updated_at = ? WHERE size_id = ? AND component_type = ?`).run(ts, sizeId, componentType);
        }
        const batchId = crypto.randomUUID();
        db.prepare(`
          INSERT INTO perfume_packaging_batches (id, size_id, component_type, supplier_name, batch_no, purchase_date, unit_cost, purchased_units, remaining_units, notes, is_active, is_default, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
        `).run(batchId, sizeId, componentType, String(document.supplierName ?? '').trim() || null, String(line.batch_no ?? '').trim() || null, String(document.purchaseDate ?? '').trim() || null, Number(line.packaging_unit_cost ?? 0), Number(line.packaging_quantity_units ?? 0), Number(line.packaging_quantity_units ?? 0), line.notes ?? null, Number(line.make_default ?? 0) ? 1 : 0, ts, ts);
        if (Number(line.make_default ?? 0)) callbacks.syncDefaultPackagingBatchCost(sizeId, componentType);
      }
    }
    db.prepare(`UPDATE perfume_supply_documents SET status = 'posted', posted_at = ?, updated_at = ? WHERE id = ?`).run(ts, ts, input.documentId);
    deps.auditService.record({ actorUserId: input.actorUserId, actionType: 'perfume.supply-document.posted', moduleKey: 'Perfumes', entityType: 'perfume_supply_document', entityId: input.documentId, metadata: { lineCount: lines.length }, createdAt: ts });
    return { id: input.documentId, postedLines: lines.length };
  });
}
