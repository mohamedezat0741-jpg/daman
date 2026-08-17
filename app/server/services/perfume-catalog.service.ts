import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { nowIso, slugifyAscii } from './perfume.shared.js';
import { PermissionService } from './permission.service.js';
import type { ExistingRawMaterialMatch } from './perfume-material-import.service.js';

type CatalogDeps = {
  auditService: AuditService;
  permissionService: PermissionService;
};

type CatalogCallbacks = {
  ensurePerfumeCategory: () => string;
  syncPerfumeLinkedProducts: (perfumeId: string, updatedAt?: string) => void;
  ensureUniquePerfumeBrandCode: (code?: string | null, excludeId?: string) => string | null;
  ensureUniquePerfumeCode: (code?: string | null, excludeId?: string) => string | null;
  recalculateFormulaCost: (formulaId: string) => number;
  resolveExistingRawMaterial: (input: { name: string; internalCode?: string | null }) => ExistingRawMaterialMatch | null;
};

export function createBrand(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { code?: string | null; name: string; originCountry?: string | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة براندات العطور');
    const name = (input.name ?? '').trim();
    if (!name) throw new Error('اسم البراند مطلوب');
    return withTransaction(() => {
      const id = crypto.randomUUID();
      const ts = nowIso();
      const code = callbacks.ensureUniquePerfumeBrandCode(input.code);
      db.prepare(`INSERT INTO perfume_brands (id, code, name, origin_country, notes, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, code, name, (input.originCountry ?? '').trim() || null, input.notes ?? null, input.isActive === false ? 0 : 1, ts, ts);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.brand.created',
        moduleKey: 'Perfumes',
        entityType: 'perfume_brand',
        entityId: id,
        metadata: { code, name, originCountry: input.originCountry ?? null },
        createdAt: ts
      });
      return { id, name };
    });
  }


export function updateBrand(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { brandId?: string; code?: string | null; name: string; originCountry?: string | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة براندات العطور');
    const brandId = String(input.brandId ?? '').trim();
    const name = (input.name ?? '').trim();
    if (!brandId) throw new Error('معرّف البراند مطلوب');
    if (!name) throw new Error('اسم البراند مطلوب');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id FROM perfume_brands WHERE id = ?`).get(brandId) as { id: string } | undefined;
      if (!existing) throw new Error('البراند غير موجود');
      const ts = nowIso();
      const code = callbacks.ensureUniquePerfumeBrandCode(input.code, brandId);
      db.prepare(`UPDATE perfume_brands SET code = ?, name = ?, origin_country = ?, notes = ?, is_active = ?, updated_at = ? WHERE id = ?`)
        .run(code, name, (input.originCountry ?? '').trim() || null, input.notes ?? null, input.isActive === false ? 0 : 1, ts, brandId);
      const affectedPerfumes = db.prepare(`SELECT id FROM perfume_items WHERE brand_id = ?`).all(brandId) as Array<{ id: string }>;
      for (const perfume of affectedPerfumes) callbacks.syncPerfumeLinkedProducts(perfume.id, ts);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.brand.updated',
        moduleKey: 'Perfumes',
        entityType: 'perfume_brand',
        entityId: brandId,
        metadata: { code, name, originCountry: input.originCountry ?? null },
        createdAt: ts
      });
      return { id: brandId };
    });
  }


export function createPerfume(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { code?: string | null; name: string; brandId?: string | null; category: string; fragranceFamily?: string | null; concentrationType?: string | null; genderTarget?: string | null; launchYear?: number | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة كتالوج العطور');
    const name = (input.name ?? '').trim();
    const category = (input.category ?? '').trim();
    if (!name) throw new Error('اسم العطر مطلوب');
    if (!category) throw new Error('تصنيف العطر مطلوب');
    return withTransaction(() => {
      const id = crypto.randomUUID();
      const ts = nowIso();
      const code = callbacks.ensureUniquePerfumeCode(input.code);
      db.prepare(`
        INSERT INTO perfume_items (id, code, name, brand_id, category, fragrance_family, concentration_type, gender_target, launch_year, is_active, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, code, name, input.brandId ?? null, category, (input.fragranceFamily ?? '').trim() || null, (input.concentrationType ?? '').trim() || null, (input.genderTarget ?? '').trim() || null, input.launchYear ?? null, input.isActive === false ? 0 : 1, input.notes ?? null, ts, ts);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.item.created',
        moduleKey: 'Perfumes',
        entityType: 'perfume_item',
        entityId: id,
        metadata: { code, name, category, brandId: input.brandId ?? null },
        createdAt: ts
      });
      return { id, name };
    });
  }


export function createPerfumeSize(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { perfumeId: string; sizeMl: number; barcode: string; price: number; bottleCost?: number; sprayerCost?: number; capCost?: number; boxCost?: number; labelCost?: number; actorUserId: string; warehouseId?: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة أحجام العطور');
    if (!(input.sizeMl > 0)) throw new Error('الحجم يجب أن يكون أكبر من صفر');
    const barcode = (input.barcode ?? '').trim();
    if (!barcode) throw new Error('الباركود مطلوب');
    if (input.price < 0) throw new Error('السعر لا يمكن أن يكون سالبًا');
    if (Number(input.bottleCost ?? 0) < 0) throw new Error('تكلفة الزجاجة لا يمكن أن تكون سالبة');
    if (Number(input.sprayerCost ?? 0) < 0) throw new Error('تكلفة الرشاش لا يمكن أن تكون سالبة');
    if (Number(input.capCost ?? 0) < 0) throw new Error('تكلفة الغطاء لا يمكن أن تكون سالبة');
    if (Number(input.boxCost ?? 0) < 0) throw new Error('تكلفة العلبة الخارجية لا يمكن أن تكون سالبة');
    if (Number(input.labelCost ?? 0) < 0) throw new Error('تكلفة الملصق لا يمكن أن تكون سالبة');
    return withTransaction(() => {
      const perfume = db.prepare(`SELECT pi.name, COALESCE(pb.name, NULL) as brandName FROM perfume_items pi LEFT JOIN perfume_brands pb ON pb.id = pi.brand_id WHERE pi.id = ?`).get(input.perfumeId) as { name: string; brandName?: string | null } | undefined;
      if (!perfume) throw new Error('العطر غير موجود');
      const duplicateBarcode = db.prepare(`SELECT id FROM product_barcodes WHERE code = ? LIMIT 1`).get(barcode) as { id: string } | undefined;
      if (duplicateBarcode) throw new Error('الباركود مستخدم بالفعل');
      const sizeId = crypto.randomUUID();
      const productId = crypto.randomUUID();
      const ts = nowIso();
      const warehouseId = input.warehouseId ?? 'wh-main';
      const categoryId = callbacks.ensurePerfumeCategory();
      const sku = `PERF-${slugifyAscii(perfume.name)}-${Math.round(input.sizeMl)}`.toUpperCase();
      const productName = `${perfume.name} ${Math.round(input.sizeMl)}ml`;
      db.prepare(`
        INSERT INTO products (
          id, sku, name, short_name, category_id, product_type, unit_name, purchase_unit_name, sale_unit_name, brand_name, price_retail, price_wholesale, cost_price, tax_rate, min_stock, reorder_qty, unit_size_value, unit_size_unit, package_units_count, is_active, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'perfume', 'عبوة', 'عبوة', 'عبوة', ?, ?, ?, 0, 14, 0, 0, ?, 'ml', 1, 1, NULL, ?, ?)
      `).run(productId, sku, productName, perfume.name, categoryId, perfume.brandName ?? null, input.price, input.price, Math.round(input.sizeMl), ts, ts);
      db.prepare(`INSERT INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES (?, ?, ?, 'EAN13', 1)`)
        .run(crypto.randomUUID(), productId, barcode);
      db.prepare(`
        INSERT INTO perfume_sizes (id, perfume_id, size_ml, barcode, price, bottle_cost, sprayer_cost, cap_cost, box_cost, label_cost, product_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(sizeId, input.perfumeId, input.sizeMl, barcode, input.price, Number(input.bottleCost ?? 0), Number(input.sprayerCost ?? 0), Number(input.capCost ?? 0), Number(input.boxCost ?? 0), Number(input.labelCost ?? 0), productId, ts, ts);
      db.prepare(`
        INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
        VALUES (?, ?, ?, 0, 0)
        ON CONFLICT(warehouse_id, product_id) DO NOTHING
      `).run(crypto.randomUUID(), warehouseId, productId);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.size.created',
        moduleKey: 'Perfumes',
        entityType: 'perfume_size',
        entityId: sizeId,
        metadata: {
          perfumeId: input.perfumeId,
          sizeMl: input.sizeMl,
          barcode,
          price: input.price,
          bottleCost: Number(input.bottleCost ?? 0),
          sprayerCost: Number(input.sprayerCost ?? 0),
          capCost: Number(input.capCost ?? 0),
          boxCost: Number(input.boxCost ?? 0),
          labelCost: Number(input.labelCost ?? 0),
          productId
        },
        createdAt: ts
      });
      return { sizeId, productId, productName };
    });
  }





export function createRawMaterial(deps: CatalogDeps, callbacks: CatalogCallbacks, input: {
    name: string;
    materialType: 'oil' | 'alcohol' | 'fixative' | 'other';
    internalCode?: string | null;
    supplierName?: string | null;
    originCountry?: string | null;
    batchNo?: string | null;
    costPerMl: number;
    stockMl: number;
    minStockMl?: number;
    notes?: string | null;
    actorUserId: string;
  }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_raw_materials', 'ليس لديك صلاحية إدارة خامات العطور');
    const name = (input.name ?? '').trim();
    const internalCode = (input.internalCode ?? '').trim() || null;
    if (!name) throw new Error('اسم الخامة مطلوب');
    if (input.costPerMl < 0) throw new Error('تكلفة المللي لا يمكن أن تكون سالبة');
    if (input.stockMl < 0) throw new Error('المخزون لا يمكن أن يكون سالبًا');
    return withTransaction(() => {
      const duplicate = callbacks.resolveExistingRawMaterial({ name, internalCode });
      if (duplicate) throw new Error(duplicate.matchMode === 'update_code' ? 'الكود الداخلي مستخدم بالفعل' : 'اسم الخامة مستخدم بالفعل');
      const id = crypto.randomUUID();
      const ts = nowIso();
      db.prepare(`
        INSERT INTO perfume_raw_materials_v2 (id, name, material_type, internal_code, supplier_name, origin_country, batch_no, cost_per_ml, stock_ml, min_stock_ml, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, name, input.materialType, internalCode, (input.supplierName ?? '').trim() || null, (input.originCountry ?? '').trim() || null, (input.batchNo ?? '').trim() || null, input.costPerMl, input.stockMl, input.minStockMl ?? 0, input.notes ?? null, ts, ts);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.material.created',
        moduleKey: 'Perfumes',
        entityType: 'perfume_material',
        entityId: id,
        metadata: { name, materialType: input.materialType, internalCode, supplierName: input.supplierName ?? null, originCountry: input.originCountry ?? null, batchNo: input.batchNo ?? null, costPerMl: input.costPerMl, stockMl: input.stockMl },
        createdAt: ts
      });
      return { id, name };
    });
  }



export function updatePerfume(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { perfumeId: string; code?: string | null; name: string; brandId?: string | null; category: string; fragranceFamily?: string | null; concentrationType?: string | null; genderTarget?: string | null; launchYear?: number | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة كتالوج العطور');
    const name = (input.name ?? '').trim();
    const category = (input.category ?? '').trim();
    if (!name) throw new Error('اسم العطر مطلوب');
    if (!category) throw new Error('تصنيف العطر مطلوب');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id FROM perfume_items WHERE id = ?`).get(input.perfumeId) as { id: string } | undefined;
      if (!existing) throw new Error('العطر غير موجود');
      const ts = nowIso();
      const code = callbacks.ensureUniquePerfumeCode(input.code, input.perfumeId);
      db.prepare(`
        UPDATE perfume_items
        SET code = ?, name = ?, brand_id = ?, category = ?, fragrance_family = ?, concentration_type = ?, gender_target = ?, launch_year = ?, is_active = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(code, name, input.brandId ?? null, category, (input.fragranceFamily ?? '').trim() || null, (input.concentrationType ?? '').trim() || null, (input.genderTarget ?? '').trim() || null, input.launchYear ?? null, input.isActive === false ? 0 : 1, input.notes ?? null, ts, input.perfumeId);
      callbacks.syncPerfumeLinkedProducts(input.perfumeId, ts);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.item.updated',
        moduleKey: 'Perfumes',
        entityType: 'perfume_item',
        entityId: input.perfumeId,
        metadata: { code, name, category, brandId: input.brandId ?? null },
        createdAt: ts
      });
      return { id: input.perfumeId };
    });
  }


export function setPerfumeActive(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { perfumeId: string; isActive: boolean; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة كتالوج العطور');
    const perfumeId = String(input.perfumeId ?? '').trim();
    if (!perfumeId) throw new Error('معرّف العطر مطلوب');
    return withTransaction(() => {
      const perfume = db.prepare(`SELECT id, name, COALESCE(is_active, 1) as isActive FROM perfume_items WHERE id = ?`).get(perfumeId) as { id: string; name: string; isActive: number } | undefined;
      if (!perfume) throw new Error('العطر غير موجود');
      if (!input.isActive) {
        const stock = db.prepare(`
          SELECT COALESCE(SUM(ib.qty_on_hand), 0) as qty
          FROM perfume_sizes ps
          LEFT JOIN inventory_balances ib ON ib.product_id = ps.product_id
          WHERE ps.perfume_id = ?
        `).get(perfumeId) as { qty: number };
        if (Math.abs(Number(stock.qty ?? 0)) > 0.0001) throw new Error('لا يمكن أرشفة عطر ما زال له مخزون على الأحجام');
      }
      const ts = nowIso();
      db.prepare(`UPDATE perfume_items SET is_active = ?, updated_at = ? WHERE id = ?`).run(input.isActive ? 1 : 0, ts, perfumeId);
      db.prepare(`UPDATE products SET is_active = ?, updated_at = ? WHERE id IN (SELECT product_id FROM perfume_sizes WHERE perfume_id = ?)`)
        .run(input.isActive ? 1 : 0, ts, perfumeId);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: input.isActive ? 'perfume.item.reactivated' : 'perfume.item.archived',
        moduleKey: 'Perfumes',
        entityType: 'perfume_item',
        entityId: perfumeId,
        metadata: { name: perfume.name, isActive: input.isActive },
        createdAt: ts
      });
      return { id: perfumeId, updatedAt: ts };
    });
  }


export function deletePerfume(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { perfumeId: string; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة كتالوج العطور');
    return withTransaction(() => {
      const perfume = db.prepare(`SELECT id, name FROM perfume_items WHERE id = ?`).get(input.perfumeId) as { id: string; name: string } | undefined;
      if (!perfume) throw new Error('العطر غير موجود');
      const sold = db.prepare(`
        SELECT COUNT(*) as count
        FROM sale_items si
        INNER JOIN perfume_sizes ps ON ps.product_id = si.product_id
        WHERE ps.perfume_id = ?
      `).get(input.perfumeId) as { count: number };
      if (Number(sold.count) > 0) throw new Error('لا يمكن حذف عطر دخل في مبيعات فعلية');
      const batches = db.prepare(`SELECT COUNT(*) as count FROM perfume_production_batches_v2 WHERE perfume_id = ?`).get(input.perfumeId) as { count: number };
      if (Number(batches.count) > 0) throw new Error('لا يمكن حذف عطر له دفعات إنتاج');
      const stock = db.prepare(`
        SELECT COALESCE(SUM(ib.qty_on_hand), 0) as qty
        FROM perfume_sizes ps
        LEFT JOIN inventory_balances ib ON ib.product_id = ps.product_id
        WHERE ps.perfume_id = ?
      `).get(input.perfumeId) as { qty: number };
      if (Number(stock.qty) > 0) throw new Error('لا يمكن حذف عطر ما زال له مخزون');
      const sizes = db.prepare(`SELECT product_id as productId FROM perfume_sizes WHERE perfume_id = ?`).all(input.perfumeId) as Array<{ productId: string }>;
      for (const size of sizes) {
        db.prepare(`DELETE FROM inventory_balances WHERE product_id = ?`).run(size.productId);
        db.prepare(`DELETE FROM product_barcodes WHERE product_id = ?`).run(size.productId);
        db.prepare(`DELETE FROM products WHERE id = ?`).run(size.productId);
      }
      db.prepare(`DELETE FROM perfume_items WHERE id = ?`).run(input.perfumeId);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.item.deleted',
        moduleKey: 'Perfumes',
        entityType: 'perfume_item',
        entityId: input.perfumeId,
        metadata: { name: perfume.name },
        createdAt: nowIso()
      });
      return { id: input.perfumeId };
    });
  }


export function updatePerfumeSize(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { sizeId: string; sizeMl: number; barcode: string; price: number; bottleCost?: number; sprayerCost?: number; capCost?: number; boxCost?: number; labelCost?: number; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة أحجام العطور');
    if (!(input.sizeMl > 0)) throw new Error('الحجم يجب أن يكون أكبر من صفر');
    const barcode = (input.barcode ?? '').trim();
    if (!barcode) throw new Error('الباركود مطلوب');
    if (input.price < 0) throw new Error('السعر لا يمكن أن يكون سالبًا');
    if (Number(input.bottleCost ?? 0) < 0) throw new Error('تكلفة الزجاجة لا يمكن أن تكون سالبة');
    if (Number(input.sprayerCost ?? 0) < 0) throw new Error('تكلفة الرشاش لا يمكن أن تكون سالبة');
    if (Number(input.capCost ?? 0) < 0) throw new Error('تكلفة الغطاء لا يمكن أن تكون سالبة');
    if (Number(input.boxCost ?? 0) < 0) throw new Error('تكلفة العلبة الخارجية لا يمكن أن تكون سالبة');
    if (Number(input.labelCost ?? 0) < 0) throw new Error('تكلفة الملصق لا يمكن أن تكون سالبة');
    return withTransaction(() => {
      const row = db.prepare(`
        SELECT ps.id, ps.product_id as productId, ps.perfume_id as perfumeId, pi.name as perfumeName, COALESCE(pb.name, NULL) as brandName
        FROM perfume_sizes ps
        INNER JOIN perfume_items pi ON pi.id = ps.perfume_id
        LEFT JOIN perfume_brands pb ON pb.id = pi.brand_id
        WHERE ps.id = ?
      `).get(input.sizeId) as { id: string; productId: string; perfumeId: string; perfumeName: string; brandName?: string | null } | undefined;
      if (!row) throw new Error('الحجم غير موجود');
      const duplicate = db.prepare(`SELECT id FROM perfume_sizes WHERE barcode = ? AND id <> ?`).get(barcode, input.sizeId) as { id: string } | undefined;
      if (duplicate) throw new Error('الباركود مستخدم بالفعل');
      const barcodeOwner = db.prepare(`SELECT product_id as productId FROM product_barcodes WHERE code = ? AND product_id <> ? LIMIT 1`).get(barcode, row.productId) as { productId: string } | undefined;
      if (barcodeOwner) throw new Error('الباركود مستخدم على منتج آخر');
      const ts = nowIso();
      db.prepare(`UPDATE perfume_sizes SET size_ml = ?, barcode = ?, price = ?, bottle_cost = ?, sprayer_cost = ?, cap_cost = ?, box_cost = ?, label_cost = ?, updated_at = ? WHERE id = ?`).run(input.sizeMl, barcode, input.price, Number(input.bottleCost ?? 0), Number(input.sprayerCost ?? 0), Number(input.capCost ?? 0), Number(input.boxCost ?? 0), Number(input.labelCost ?? 0), ts, input.sizeId);
      db.prepare(`DELETE FROM product_barcodes WHERE product_id = ? AND is_primary = 1`).run(row.productId);
      db.prepare(`INSERT INTO product_barcodes (id, product_id, code, code_type, is_primary) VALUES (?, ?, ?, 'EAN13', 1)`).run(crypto.randomUUID(), row.productId, barcode);
      const productName = `${row.perfumeName} ${Math.round(input.sizeMl)}ml`;
      db.prepare(`UPDATE products SET name = ?, short_name = ?, brand_name = ?, price_retail = ?, price_wholesale = ?, unit_size_value = ?, unit_size_unit = 'ml', updated_at = ? WHERE id = ?`).run(productName, row.perfumeName, row.brandName ?? null, input.price, input.price, Number(input.sizeMl), ts, row.productId);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.size.updated',
        moduleKey: 'Perfumes',
        entityType: 'perfume_size',
        entityId: input.sizeId,
        metadata: {
          sizeMl: input.sizeMl,
          barcode,
          price: input.price,
          bottleCost: Number(input.bottleCost ?? 0),
          sprayerCost: Number(input.sprayerCost ?? 0),
          capCost: Number(input.capCost ?? 0),
          boxCost: Number(input.boxCost ?? 0),
          labelCost: Number(input.labelCost ?? 0)
        },
        createdAt: ts
      });
      return { id: input.sizeId };
    });
  }


export function deletePerfumeSize(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { sizeId: string; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_catalog', 'ليس لديك صلاحية إدارة أحجام العطور');
    return withTransaction(() => {
      const row = db.prepare(`SELECT id, product_id as productId FROM perfume_sizes WHERE id = ?`).get(input.sizeId) as { id: string; productId: string } | undefined;
      if (!row) throw new Error('الحجم غير موجود');
      const sold = db.prepare(`SELECT COUNT(*) as count FROM sale_items WHERE product_id = ?`).get(row.productId) as { count: number };
      if (Number(sold.count) > 0) throw new Error('لا يمكن حذف حجم دخل في مبيعات فعلية');
      const batches = db.prepare(`SELECT COUNT(*) as count FROM perfume_production_batches_v2 WHERE size_id = ?`).get(input.sizeId) as { count: number };
      if (Number(batches.count) > 0) throw new Error('لا يمكن حذف حجم له دفعات إنتاج');
      const stock = db.prepare(`SELECT COALESCE(SUM(qty_on_hand), 0) as qty FROM inventory_balances WHERE product_id = ?`).get(row.productId) as { qty: number };
      if (Number(stock.qty) > 0) throw new Error('لا يمكن حذف حجم ما زال له مخزون');
      db.prepare(`DELETE FROM perfume_sizes WHERE id = ?`).run(input.sizeId);
      db.prepare(`DELETE FROM inventory_balances WHERE product_id = ?`).run(row.productId);
      db.prepare(`DELETE FROM product_barcodes WHERE product_id = ?`).run(row.productId);
      db.prepare(`DELETE FROM products WHERE id = ?`).run(row.productId);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.size.deleted',
        moduleKey: 'Perfumes',
        entityType: 'perfume_size',
        entityId: input.sizeId,
        metadata: { productId: row.productId },
        createdAt: nowIso()
      });
      return { id: input.sizeId };
    });
  }


export function updateRawMaterial(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { materialId: string; name: string; materialType: 'oil' | 'alcohol' | 'fixative' | 'other'; internalCode?: string | null; supplierName?: string | null; originCountry?: string | null; batchNo?: string | null; costPerMl: number; stockMl: number; minStockMl?: number; notes?: string | null; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_raw_materials', 'ليس لديك صلاحية إدارة خامات العطور');
    const name = (input.name ?? '').trim();
    const internalCode = (input.internalCode ?? '').trim() || null;
    if (!name) throw new Error('اسم الخامة مطلوب');
    if (input.costPerMl < 0) throw new Error('تكلفة المللي لا يمكن أن تكون سالبة');
    if (input.stockMl < 0) throw new Error('المخزون لا يمكن أن يكون سالبًا');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id FROM perfume_raw_materials_v2 WHERE id = ?`).get(input.materialId) as { id: string } | undefined;
      if (!existing) throw new Error('الخامة غير موجودة');
      const duplicateByName = db.prepare(`SELECT id FROM perfume_raw_materials_v2 WHERE LOWER(name) = LOWER(?) AND id <> ?`).get(name, input.materialId) as { id: string } | undefined;
      if (duplicateByName) throw new Error('اسم الخامة مستخدم بالفعل');
      if (internalCode) {
        const duplicateByCode = db.prepare(`SELECT id FROM perfume_raw_materials_v2 WHERE internal_code = ? AND id <> ?`).get(internalCode, input.materialId) as { id: string } | undefined;
        if (duplicateByCode) throw new Error('الكود الداخلي مستخدم بالفعل');
      }
      const ts = nowIso();
      db.prepare(`
        UPDATE perfume_raw_materials_v2
        SET name = ?, material_type = ?, internal_code = ?, supplier_name = ?, origin_country = ?, batch_no = ?, cost_per_ml = ?, stock_ml = ?, min_stock_ml = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(name, input.materialType, internalCode, (input.supplierName ?? '').trim() || null, (input.originCountry ?? '').trim() || null, (input.batchNo ?? '').trim() || null, input.costPerMl, input.stockMl, input.minStockMl ?? 0, input.notes ?? null, ts, input.materialId);
      const affectedFormulas = db.prepare(`SELECT DISTINCT formula_id as formulaId FROM perfume_formula_lines_v2 WHERE material_id = ?`).all(input.materialId) as Array<{ formulaId: string }>;
      for (const formula of affectedFormulas) {
        callbacks.recalculateFormulaCost(formula.formulaId);
      }
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.material.updated',
        moduleKey: 'Perfumes',
        entityType: 'perfume_material',
        entityId: input.materialId,
        metadata: { name, internalCode, supplierName: input.supplierName ?? null, originCountry: input.originCountry ?? null, batchNo: input.batchNo ?? null, materialType: input.materialType, costPerMl: input.costPerMl, stockMl: input.stockMl },
        createdAt: ts
      });
      return { id: input.materialId };
    });
  }


export function deleteRawMaterial(deps: CatalogDeps, callbacks: CatalogCallbacks, input: { materialId: string; actorUserId: string }) {
    deps.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_raw_materials', 'ليس لديك صلاحية إدارة خامات العطور');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id, name FROM perfume_raw_materials_v2 WHERE id = ?`).get(input.materialId) as { id: string; name: string } | undefined;
      if (!existing) throw new Error('الخامة غير موجودة');
      const usedInFormula = db.prepare(`SELECT COUNT(*) as count FROM perfume_formula_lines_v2 WHERE material_id = ?`).get(input.materialId) as { count: number };
      const usedInProduction = db.prepare(`SELECT COUNT(*) as count FROM perfume_production_consumptions_v2 WHERE material_id = ?`).get(input.materialId) as { count: number };
      if (Number(usedInFormula.count) > 0 || Number(usedInProduction.count) > 0) {
        throw new Error('لا يمكن حذف خامة مستخدمة في تركيبة أو دفعة إنتاج');
      }
      db.prepare(`DELETE FROM perfume_raw_materials_v2 WHERE id = ?`).run(input.materialId);
      deps.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.material.deleted',
        moduleKey: 'Perfumes',
        entityType: 'perfume_material',
        entityId: input.materialId,
        metadata: { name: existing.name },
        createdAt: nowIso()
      });
      return { id: input.materialId };
    });
  }

