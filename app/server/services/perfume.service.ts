import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { db, withTransaction } from '../db/database.js';
import { InventoryRepository } from '../repositories/inventory.repository.js';
import { AuditService } from './audit.service.js';
import {
  getSizePackagingCostColumn,
  normalizeLookupText,
  nowIso,
  PACKAGING_COMPONENTS,
  type PackagingComponentType,
  slugifyAscii
} from './perfume.shared.js';
import { PermissionService } from './permission.service.js';
import {
  analyzeRawMaterialsImportFromFiles,
  bulkImportRawMaterials,
  collectImportRowsFromFiles,
  type ExistingRawMaterialMatch
} from './perfume-material-import.service.js';
import {
  createPackagingBatch as createPackagingBatchMutation,
  deletePackagingBatch as deletePackagingBatchMutation,
  updatePackagingBatch as updatePackagingBatchMutation
} from './perfume-packaging.service.js';
import { producePerfumeBatch } from './perfume-production.service.js';
import { reconcilePerfumeProduction } from './perfume-reconciliation.service.js';
import {
  addSupplyDocumentLine as addSupplyDocumentLineMutation,
  createSupplyDocument as createSupplyDocumentMutation,
  deleteSupplyDocumentLine as deleteSupplyDocumentLineMutation,
  postSupplyDocument as postSupplyDocumentMutation
} from './perfume-supply-document.service.js';
import {
  createRecommendation as createRecommendationMutation,
  deleteRecommendation as deleteRecommendationMutation,
  generateAutoRecommendations as generateAutoRecommendationsMutation
} from './perfume-recommendation.service.js';
import {
  createBrand as createBrandMutation,
  createPerfume as createPerfumeMutation,
  createPerfumeSize as createPerfumeSizeMutation,
  createRawMaterial as createRawMaterialMutation,
  deletePerfume as deletePerfumeMutation,
  deletePerfumeSize as deletePerfumeSizeMutation,
  deleteRawMaterial as deleteRawMaterialMutation,
  setPerfumeActive as setPerfumeActiveMutation,
  updateBrand as updateBrandMutation,
  updatePerfume as updatePerfumeMutation,
  updatePerfumeSize as updatePerfumeSizeMutation,
  updateRawMaterial as updateRawMaterialMutation
} from './perfume-catalog.service.js';

export class PerfumeService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly inventoryRepo = new InventoryRepository(),
    private readonly permissionService = new PermissionService()
  ) {}

  private ensurePerfumeCategory() {
    const found = db.prepare(`SELECT id FROM categories WHERE slug = 'perfumes' LIMIT 1`).get() as { id: string } | undefined;
    if (found) return found.id;
    const id = 'cat-perfumes';
    db.prepare(`INSERT OR IGNORE INTO categories (id, parent_id, name, slug, created_at) VALUES (?, NULL, 'عطور', 'perfumes', ?)`)
      .run(id, nowIso());
    return id;
  }

  private recalculateFormulaCost(formulaId: string) {
    const row = db.prepare(`
      SELECT COALESCE(SUM((pfl.percentage / 100.0) * prm.cost_per_ml), 0) as costPerMl
      FROM perfume_formula_lines_v2 pfl
      LEFT JOIN perfume_raw_materials_v2 prm ON prm.id = pfl.material_id
      WHERE pfl.formula_id = ?
    `).get(formulaId) as { costPerMl: number } | undefined;
    const costPerMl = Number(row?.costPerMl ?? 0);
    db.prepare(`UPDATE perfume_formulas_v2 SET cost_per_ml = ?, updated_at = ? WHERE id = ?`).run(costPerMl, nowIso(), formulaId);
    return costPerMl;
  }

  private syncPerfumeLinkedProducts(perfumeId: string, updatedAt = nowIso()) {
    const sizes = db.prepare(`
      SELECT ps.size_ml as sizeMl, ps.product_id as productId, pi.name as perfumeName, COALESCE(pb.name, NULL) as brandName
      FROM perfume_sizes ps
      INNER JOIN perfume_items pi ON pi.id = ps.perfume_id
      LEFT JOIN perfume_brands pb ON pb.id = pi.brand_id
      WHERE ps.perfume_id = ?
    `).all(perfumeId) as Array<{ sizeMl: number; productId: string; perfumeName: string; brandName?: string | null }>;
    for (const size of sizes) {
      const productName = `${size.perfumeName} ${Math.round(Number(size.sizeMl))}ml`;
      db.prepare(`UPDATE products SET name = ?, short_name = ?, brand_name = ?, unit_size_value = ?, unit_size_unit = 'ml', updated_at = ? WHERE id = ?`)
        .run(productName, size.perfumeName, size.brandName ?? null, Number(size.sizeMl), updatedAt, size.productId);
    }
  }

  private ensureUniquePerfumeBrandCode(code?: string | null, excludeId?: string) {
    const normalized = (code ?? '').trim();
    if (!normalized) return null;
    const row = excludeId
      ? db.prepare(`SELECT id FROM perfume_brands WHERE code = ? AND id <> ? LIMIT 1`).get(normalized, excludeId) as { id: string } | undefined
      : db.prepare(`SELECT id FROM perfume_brands WHERE code = ? LIMIT 1`).get(normalized) as { id: string } | undefined;
    if (row) throw new Error('كود البراند مستخدم بالفعل');
    return normalized;
  }

  private ensureUniquePerfumeCode(code?: string | null, excludeId?: string) {
    const normalized = (code ?? '').trim();
    if (!normalized) return null;
    const row = excludeId
      ? db.prepare(`SELECT id FROM perfume_items WHERE code = ? AND id <> ? LIMIT 1`).get(normalized, excludeId) as { id: string } | undefined
      : db.prepare(`SELECT id FROM perfume_items WHERE code = ? LIMIT 1`).get(normalized) as { id: string } | undefined;
    if (row) throw new Error('كود العطر مستخدم بالفعل');
    return normalized;
  }


  private syncDefaultPackagingBatchCost(sizeId: string, componentType: PackagingComponentType) {
    const costColumn = getSizePackagingCostColumn(componentType);
    const activeDefault = db.prepare(`
      SELECT id, unit_cost as unitCost
      FROM perfume_packaging_batches
      WHERE size_id = ? AND component_type = ? AND is_active = 1 AND is_default = 1
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `).get(sizeId, componentType) as { id: string; unitCost: number } | undefined;
    const cost = Number(activeDefault?.unitCost ?? 0);
    db.prepare(`UPDATE perfume_sizes SET ${costColumn} = ?, updated_at = ? WHERE id = ?`).run(cost, nowIso(), sizeId);
    return activeDefault?.id ?? null;
  }

  private getDefaultPackagingBatch(sizeId: string, componentType: PackagingComponentType) {
    return db.prepare(`
      SELECT id, unit_cost as unitCost, remaining_units as remainingUnits, supplier_name as supplierName, batch_no as batchNo
      FROM perfume_packaging_batches
      WHERE size_id = ? AND component_type = ? AND is_active = 1 AND is_default = 1
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `).get(sizeId, componentType) as { id: string; unitCost: number; remainingUnits: number; supplierName?: string | null; batchNo?: string | null } | undefined;
  }

  createBrand(input: { code?: string | null; name: string; originCountry?: string | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    return createBrandMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  updateBrand(input: { brandId?: string; code?: string | null; name: string; originCountry?: string | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    return updateBrandMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  createPerfume(input: { code?: string | null; name: string; brandId?: string | null; category: string; fragranceFamily?: string | null; concentrationType?: string | null; genderTarget?: string | null; launchYear?: number | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    return createPerfumeMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  createPerfumeSize(input: { perfumeId: string; sizeMl: number; barcode: string; price: number; bottleCost?: number; sprayerCost?: number; capCost?: number; boxCost?: number; labelCost?: number; actorUserId: string; warehouseId?: string }) {
    return createPerfumeSizeMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  private resolveExistingRawMaterial(input: { name: string; internalCode?: string | null }): ExistingRawMaterialMatch | null {
    const internalCode = String(input.internalCode ?? '').trim();
    if (internalCode) {
      const byCode = db.prepare(`SELECT id, name, internal_code as internalCode FROM perfume_raw_materials_v2 WHERE internal_code = ? LIMIT 1`).get(internalCode) as { id: string; name: string; internalCode?: string | null } | undefined;
      if (byCode) return { ...byCode, matchMode: 'update_code' as const };
    }
    const target = normalizeLookupText(input.name);
    const rows = db.prepare(`SELECT id, name, internal_code as internalCode FROM perfume_raw_materials_v2`).all() as Array<{ id: string; name: string; internalCode?: string | null }>;
    const found = rows.find((row) => normalizeLookupText(row.name) === target);
    if (found) return { ...found, matchMode: 'update_name' as const };
    return null;
  }

  createRawMaterial(input: {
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
    return createRawMaterialMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  async analyzeRawMaterialsImportFromFiles(filePaths: string[], defaultMaterialType: 'oil' | 'alcohol' | 'fixative' | 'other' = 'oil') {
    return analyzeRawMaterialsImportFromFiles({
      filePaths,
      defaultMaterialType,
      resolveExistingRawMaterial: (payload) => this.resolveExistingRawMaterial(payload)
    });
  }

  async importRawMaterialsFromFiles(filePaths: string[], defaultMaterialType: 'oil' | 'alcohol' | 'fixative' | 'other' | undefined, actorUserId: string) {
    const effectiveMaterialType = defaultMaterialType ?? 'oil';
    const analysis = await this.analyzeRawMaterialsImportFromFiles(filePaths, effectiveMaterialType);
    if (!analysis.totalRows) throw new Error('لم يتم العثور على صفوف صالحة داخل الملفات');
    const parsedRows = await collectImportRowsFromFiles(filePaths, effectiveMaterialType);
    const rows = parsedRows.map((row) => ({
      name: row.name,
      materialType: row.materialType,
      internalCode: row.internalCode,
      supplierName: row.supplierName,
      originCountry: row.originCountry,
      batchNo: row.batchNo,
      costPerMl: row.costPerMl,
      stockMl: row.stockMl,
      minStockMl: row.minStockMl,
      notes: row.notes
    }));
    if (!rows.length) throw new Error('لم يتم العثور على صفوف جاهزة للاستيراد');
    return this.bulkImportRawMaterials({ rows, defaultMaterialType: effectiveMaterialType, actorUserId });
  }

  async exportRawMaterialsTemplate(actorUserId: string) {
    this.permissionService.ensure(actorUserId, 'Perfumes', 'manage_raw_materials', 'ليس لديك صلاحية إدارة خامات العطور');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('raw_materials');
    sheet.columns = [
      { header: 'اسم الخامة', key: 'name', width: 28 },
      { header: 'النوع', key: 'materialType', width: 16 },
      { header: 'الكود الداخلي', key: 'internalCode', width: 18 },
      { header: 'المورد', key: 'supplierName', width: 20 },
      { header: 'بلد المنشأ', key: 'originCountry', width: 18 },
      { header: 'رقم التشغيلة', key: 'batchNo', width: 18 },
      { header: 'تكلفة المللي', key: 'costPerMl', width: 16 },
      { header: 'المخزون', key: 'stockMl', width: 16 },
      { header: 'الحد الأدنى', key: 'minStockMl', width: 16 },
      { header: 'ملاحظات', key: 'notes', width: 28 }
    ];
    sheet.addRow({ name: 'زيت ياسمين', materialType: 'oil', internalCode: 'OIL-JAS-001', supplierName: 'مورّد الزيوت', originCountry: 'الهند', batchNo: 'B-2401', costPerMl: 12, stockMl: 5000, minStockMl: 500, notes: 'دفعة أولى' });
    sheet.addRow({ name: 'كحول نقي', materialType: 'alcohol', internalCode: 'ALC-001', supplierName: 'شركة الكحول', originCountry: 'مصر', batchNo: 'A-100', costPerMl: 1.5, stockMl: 8000, minStockMl: 800, notes: '' });
    sheet.addRow({ name: 'مثبت عطري', materialType: 'fixative', internalCode: 'FIX-010', supplierName: 'شركة المثبت', originCountry: 'فرنسا', batchNo: 'F-778', costPerMl: 2, stockMl: 3000, minStockMl: 300, notes: '' });
    const filePath = path.join(os.tmpdir(), `perfume-raw-materials-template-${Date.now()}.xlsx`);
    await workbook.xlsx.writeFile(filePath);
    this.auditService.record({
      actorUserId,
      actionType: 'perfume.material.template-exported',
      moduleKey: 'Perfumes',
      entityType: 'perfume_material_template',
      entityId: crypto.randomUUID(),
      metadata: { filePath },
      createdAt: nowIso()
    });
    return { title: 'حفظ قالب استيراد الخامات', fileName: 'perfume-raw-materials-template.xlsx', filePath };
  }


  bulkImportRawMaterials(input: {
    rows: Array<{
      name: string;
      materialType?: 'oil' | 'alcohol' | 'fixative' | 'other' | null;
      internalCode?: string | null;
      supplierName?: string | null;
      originCountry?: string | null;
      batchNo?: string | null;
      costPerMl?: number | null;
      stockMl?: number | null;
      minStockMl?: number | null;
      notes?: string | null;
    }>;
    defaultMaterialType?: 'oil' | 'alcohol' | 'fixative' | 'other';
    actorUserId: string;
  }) {
    return bulkImportRawMaterials({
      rows: input.rows,
      defaultMaterialType: input.defaultMaterialType,
      actorUserId: input.actorUserId,
      auditService: this.auditService,
      resolveExistingRawMaterial: (payload) => this.resolveExistingRawMaterial(payload),
      recalculateFormulaCost: (formulaId) => this.recalculateFormulaCost(formulaId)
    });
  }

  saveFormula(input: {
    perfumeId: string;
    lines: Array<{ materialId: string; percentage: number }>;
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Perfumes', 'manage_formula', 'ليس لديك صلاحية إدارة تركيبات العطور');
    if (!input.lines.length) throw new Error('أضف مكونات التركيبة أولًا');
    const total = input.lines.reduce((sum, line) => sum + Number(line.percentage || 0), 0);
    if (Math.abs(total - 100) > 0.001) throw new Error('مجموع النسب يجب أن يساوي 100%');
    return withTransaction(() => {
      const perfume = db.prepare(`SELECT name FROM perfume_items WHERE id = ?`).get(input.perfumeId) as { name: string } | undefined;
      if (!perfume) throw new Error('العطر غير موجود');
      const existing = db.prepare(`SELECT id FROM perfume_formulas_v2 WHERE perfume_id = ?`).get(input.perfumeId) as { id: string } | undefined;
      const formulaId = existing?.id ?? crypto.randomUUID();
      const ts = nowIso();
      if (existing) {
        db.prepare(`UPDATE perfume_formulas_v2 SET updated_at = ? WHERE id = ?`).run(ts, formulaId);
        db.prepare(`DELETE FROM perfume_formula_lines_v2 WHERE formula_id = ?`).run(formulaId);
      } else {
        db.prepare(`INSERT INTO perfume_formulas_v2 (id, perfume_id, cost_per_ml, created_at, updated_at) VALUES (?, ?, 0, ?, ?)`)
          .run(formulaId, input.perfumeId, ts, ts);
      }
      input.lines.forEach((line, index) => {
        if (!(line.percentage > 0)) throw new Error('كل مكوّن يجب أن تكون نسبته أكبر من صفر');
        const material = db.prepare(`SELECT id FROM perfume_raw_materials_v2 WHERE id = ?`).get(line.materialId) as { id: string } | undefined;
        if (!material) throw new Error('أحد المواد الخام غير موجود');
        db.prepare(`
          INSERT INTO perfume_formula_lines_v2 (id, formula_id, material_id, percentage, sort_order)
          VALUES (?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), formulaId, line.materialId, line.percentage, index + 1);
      });
      const costPerMl = this.recalculateFormulaCost(formulaId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'perfume.formula.saved',
        moduleKey: 'Perfumes',
        entityType: 'perfume_formula',
        entityId: formulaId,
        metadata: { perfumeId: input.perfumeId, costPerMl, lineCount: input.lines.length },
        createdAt: ts
      });
      return { formulaId, costPerMl };
    });
  }

  produceBatch(input: {
    perfumeId: string;
    sizeId: string;
    quantityBottles: number;
    lossPercent?: number;
    notes?: string | null;
    userId: string;
    warehouseId?: string;
  }) {
    return producePerfumeBatch(
      {
        auditService: this.auditService,
        inventoryRepo: this.inventoryRepo,
        permissionService: this.permissionService
      },
      input,
      this.getDefaultPackagingBatch.bind(this)
    );
  }

  reconcileProduction(input: {
    batchId: string;
    actualQuantityBottles: number;
    actualLossMl?: number;
    notes?: string | null;
    actorUserId: string;
    warehouseId?: string;
  }) {
    return reconcilePerfumeProduction(
      {
        auditService: this.auditService,
        inventoryRepo: this.inventoryRepo,
        permissionService: this.permissionService
      },
      input
    );
  }


  updatePerfume(input: { perfumeId: string; code?: string | null; name: string; brandId?: string | null; category: string; fragranceFamily?: string | null; concentrationType?: string | null; genderTarget?: string | null; launchYear?: number | null; notes?: string | null; isActive?: boolean; actorUserId: string }) {
    return updatePerfumeMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  setPerfumeActive(input: { perfumeId: string; isActive: boolean; actorUserId: string }) {
    return setPerfumeActiveMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  deletePerfume(input: { perfumeId: string; actorUserId: string }) {
    return deletePerfumeMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  updatePerfumeSize(input: { sizeId: string; sizeMl: number; barcode: string; price: number; bottleCost?: number; sprayerCost?: number; capCost?: number; boxCost?: number; labelCost?: number; actorUserId: string }) {
    return updatePerfumeSizeMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  deletePerfumeSize(input: { sizeId: string; actorUserId: string }) {
    return deletePerfumeSizeMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  updateRawMaterial(input: { materialId: string; name: string; materialType: 'oil' | 'alcohol' | 'fixative' | 'other'; internalCode?: string | null; supplierName?: string | null; originCountry?: string | null; batchNo?: string | null; costPerMl: number; stockMl: number; minStockMl?: number; notes?: string | null; actorUserId: string }) {
    return updateRawMaterialMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  deleteRawMaterial(input: { materialId: string; actorUserId: string }) {
    return deleteRawMaterialMutation({ auditService: this.auditService, permissionService: this.permissionService }, {
      ensurePerfumeCategory: this.ensurePerfumeCategory.bind(this),
      syncPerfumeLinkedProducts: this.syncPerfumeLinkedProducts.bind(this),
      ensureUniquePerfumeBrandCode: this.ensureUniquePerfumeBrandCode.bind(this),
      ensureUniquePerfumeCode: this.ensureUniquePerfumeCode.bind(this),
      recalculateFormulaCost: this.recalculateFormulaCost.bind(this),
      resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this)
    }, input);
  }

  createPackagingBatch(input: { sizeId: string; componentType: PackagingComponentType; supplierName?: string | null; batchNo?: string | null; purchaseDate?: string | null; unitCost: number; purchasedUnits: number; remainingUnits?: number | null; notes?: string | null; isActive?: boolean; isDefault?: boolean; actorUserId: string }) {
    return createPackagingBatchMutation({ auditService: this.auditService, permissionService: this.permissionService }, input, this.syncDefaultPackagingBatchCost.bind(this));
  }

  updatePackagingBatch(input: { batchId: string; sizeId: string; componentType: PackagingComponentType; supplierName?: string | null; batchNo?: string | null; purchaseDate?: string | null; unitCost: number; purchasedUnits: number; remainingUnits: number; notes?: string | null; isActive?: boolean; isDefault?: boolean; actorUserId: string }) {
    return updatePackagingBatchMutation({ auditService: this.auditService, permissionService: this.permissionService }, input, this.syncDefaultPackagingBatchCost.bind(this));
  }

  deletePackagingBatch(input: { batchId: string; actorUserId: string }) {
    return deletePackagingBatchMutation({ auditService: this.auditService, permissionService: this.permissionService }, input, this.syncDefaultPackagingBatchCost.bind(this));
  }


  createSupplyDocument(input: { supplierName?: string | null; purchaseDate?: string | null; notes?: string | null; actorUserId: string }) {
    return createSupplyDocumentMutation({ auditService: this.auditService, permissionService: this.permissionService }, input);
  }

  addSupplyDocumentLine(input: {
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
  }) {
    return addSupplyDocumentLineMutation({ auditService: this.auditService, permissionService: this.permissionService }, input);
  }

  deleteSupplyDocumentLine(input: { lineId: string; actorUserId: string }) {
    return deleteSupplyDocumentLineMutation({ auditService: this.auditService, permissionService: this.permissionService }, input);
  }

  postSupplyDocument(input: { documentId: string; actorUserId: string }) {
    return postSupplyDocumentMutation(
      { auditService: this.auditService, permissionService: this.permissionService },
      input,
      {
        resolveExistingRawMaterial: this.resolveExistingRawMaterial.bind(this),
        syncDefaultPackagingBatchCost: this.syncDefaultPackagingBatchCost.bind(this)
      }
    );
  }


  deleteRecommendation(input: { recommendationId: string; actorUserId: string }) {
    return deleteRecommendationMutation({ auditService: this.auditService, permissionService: this.permissionService }, input);
  }

  generateAutoRecommendations(input: { actorUserId: string; topPerPerfume?: number }) {
    return generateAutoRecommendationsMutation({ auditService: this.auditService, permissionService: this.permissionService }, input);
  }

  createRecommendation(input: { perfumeId: string; recommendedPerfumeId: string; score?: number; reason?: string | null; actorUserId: string }) {
    return createRecommendationMutation({ auditService: this.auditService, permissionService: this.permissionService }, input);
  }
}