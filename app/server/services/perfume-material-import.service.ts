import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { parseRawMaterialImportFile } from './perfume-import.shared.js';
import { normalizeLookupText, type PreparedPerfumeRawMaterialRow, nowIso } from './perfume.shared.js';

export type RawMaterialType = 'oil' | 'alcohol' | 'fixative' | 'other';

export type ExistingRawMaterialMatch = {
  id: string;
  name: string;
  internalCode?: string | null;
  matchMode: 'update_name' | 'update_code';
};

export type RawMaterialImportPreviewRow = PreparedPerfumeRawMaterialRow & {
  sourceFile: string;
  matchMode: 'create' | 'update_name' | 'update_code';
};

export type RawMaterialBulkInputRow = {
  name: string;
  materialType?: RawMaterialType | null;
  internalCode?: string | null;
  supplierName?: string | null;
  originCountry?: string | null;
  batchNo?: string | null;
  costPerMl?: number | null;
  stockMl?: number | null;
  minStockMl?: number | null;
  notes?: string | null;
};

export function validatePreparedImportRows(rows: RawMaterialImportPreviewRow[]) {
  const invalidRows: string[] = [];
  const duplicateKeys = new Set<string>();
  rows.forEach((row) => {
    if (!Number.isFinite(row.costPerMl) || row.costPerMl < 0) invalidRows.push(`${row.sourceFile} سطر ${row.sourceLine}: تكلفة المللي غير صالحة`);
    if (!Number.isFinite(row.stockMl) || row.stockMl < 0) invalidRows.push(`${row.sourceFile} سطر ${row.sourceLine}: المخزون غير صالح`);
    if (!Number.isFinite(row.minStockMl) || row.minStockMl < 0) invalidRows.push(`${row.sourceFile} سطر ${row.sourceLine}: الحد الأدنى غير صالح`);
    const dedupeKey = row.internalCode ? `code:${normalizeLookupText(row.internalCode)}` : `name:${normalizeLookupText(row.name)}`;
    if (duplicateKeys.has(dedupeKey)) invalidRows.push(`${row.sourceFile} سطر ${row.sourceLine}: الصف مكرر داخل نفس الملف/الدفعة`);
    duplicateKeys.add(dedupeKey);
  });
  return invalidRows;
}

export async function analyzeRawMaterialsImportFromFiles(args: {
  filePaths: string[];
  defaultMaterialType?: RawMaterialType;
  resolveExistingRawMaterial: (input: { name: string; internalCode?: string | null }) => ExistingRawMaterialMatch | null | undefined;
}) {
  const { filePaths, resolveExistingRawMaterial } = args;
  const defaultMaterialType = args.defaultMaterialType ?? 'oil';
  if (!filePaths.length) throw new Error('لا توجد ملفات للاستيراد');
  const preparedRows: RawMaterialImportPreviewRow[] = [];
  const errors: string[] = [];
  for (const filePath of filePaths) {
    const parsed = await parseRawMaterialImportFile(filePath, defaultMaterialType);
    for (const row of parsed.rows) {
      const existing = resolveExistingRawMaterial({ name: row.name, internalCode: row.internalCode });
      preparedRows.push({ ...row, sourceFile: parsed.fileName, matchMode: existing?.matchMode ?? 'create' });
    }
    errors.push(...parsed.errors);
  }
  const previewRows = preparedRows.slice(0, 50).map((row) => ({
    sourceFile: row.sourceFile,
    sourceLine: row.sourceLine,
    name: row.name,
    materialType: row.materialType,
    internalCode: row.internalCode,
    supplierName: row.supplierName,
    originCountry: row.originCountry,
    batchNo: row.batchNo,
    costPerMl: row.costPerMl,
    stockMl: row.stockMl,
    minStockMl: row.minStockMl,
    notes: row.notes,
    matchMode: row.matchMode
  }));
  const invalidRows = validatePreparedImportRows(preparedRows);
  return {
    fileCount: filePaths.length,
    totalRows: preparedRows.length,
    readyRows: Math.max(0, preparedRows.length - invalidRows.length),
    rows: previewRows,
    errors: [...errors, ...invalidRows].slice(0, 50)
  };
}

export async function collectImportRowsFromFiles(filePaths: string[], defaultMaterialType: RawMaterialType) {
  const parsedRows: PreparedPerfumeRawMaterialRow[] = [];
  for (const filePath of filePaths) {
    const parsed = await parseRawMaterialImportFile(filePath, defaultMaterialType);
    for (const row of parsed.rows) parsedRows.push(row);
  }
  return parsedRows;
}

export function bulkImportRawMaterials(args: {
  rows: RawMaterialBulkInputRow[];
  defaultMaterialType?: RawMaterialType;
  actorUserId: string;
  auditService: AuditService;
  resolveExistingRawMaterial: (input: { name: string; internalCode?: string | null }) => ExistingRawMaterialMatch | null | undefined;
  recalculateFormulaCost: (formulaId: string) => number;
}) {
  const rows = Array.isArray(args.rows) ? args.rows : [];
  if (!rows.length) throw new Error('لا توجد صفوف صالحة للاستيراد');
  if (rows.length > 1000) throw new Error('حد الاستيراد الأقصى هو 1000 خامة في الدفعة الواحدة');
  return withTransaction(() => {
    const ts = nowIso();
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];
    const usedKeys = new Set<string>();
    rows.forEach((row, index) => {
      const lineNo = index + 1;
      const name = String(row.name ?? '').trim();
      const internalCode = String(row.internalCode ?? '').trim() || null;
      if (!name) {
        skipped += 1;
        errors.push(`السطر ${lineNo}: اسم الخامة مطلوب`);
        return;
      }
      const dedupeKey = internalCode ? `code:${normalizeLookupText(internalCode)}` : `name:${normalizeLookupText(name)}`;
      if (usedKeys.has(dedupeKey)) {
        skipped += 1;
        errors.push(`السطر ${lineNo}: الخامه مكرره داخل نفس الدفعه (${name})`);
        return;
      }
      usedKeys.add(dedupeKey);
      const materialType = row.materialType ?? args.defaultMaterialType ?? 'oil';
      const supplierName = String(row.supplierName ?? '').trim() || null;
      const originCountry = String(row.originCountry ?? '').trim() || null;
      const batchNo = String(row.batchNo ?? '').trim() || null;
      const costPerMl = Number(row.costPerMl ?? 0);
      const stockMl = Number(row.stockMl ?? 0);
      const minStockMl = Number(row.minStockMl ?? 0);
      const notes = row.notes ?? null;
      if (!Number.isFinite(costPerMl) || costPerMl < 0) {
        skipped += 1;
        errors.push(`السطر ${lineNo}: تكلفة المللي غير صالحة`);
        return;
      }
      if (!Number.isFinite(stockMl) || stockMl < 0) {
        skipped += 1;
        errors.push(`السطر ${lineNo}: المخزون غير صالح`);
        return;
      }
      if (!Number.isFinite(minStockMl) || minStockMl < 0) {
        skipped += 1;
        errors.push(`السطر ${lineNo}: الحد الأدنى غير صالح`);
        return;
      }
      const existing = args.resolveExistingRawMaterial({ name, internalCode });
      if (existing) {
        db.prepare(`
          UPDATE perfume_raw_materials_v2
          SET name = ?, material_type = ?, internal_code = ?, supplier_name = ?, origin_country = ?, batch_no = ?, cost_per_ml = ?, stock_ml = ?, min_stock_ml = ?, notes = ?, updated_at = ?
          WHERE id = ?
        `).run(name, materialType, internalCode, supplierName, originCountry, batchNo, costPerMl, stockMl, minStockMl, notes, ts, existing.id);
        const affectedFormulas = db.prepare(`SELECT DISTINCT formula_id as formulaId FROM perfume_formula_lines_v2 WHERE material_id = ?`).all(existing.id) as Array<{ formulaId: string }>;
        for (const formula of affectedFormulas) args.recalculateFormulaCost(formula.formulaId);
        updated += 1;
        args.auditService.record({
          actorUserId: args.actorUserId,
          actionType: 'perfume.material.bulk_updated',
          moduleKey: 'Perfumes',
          entityType: 'perfume_material',
          entityId: existing.id,
          metadata: { name, internalCode, supplierName, originCountry, batchNo, matchMode: existing.matchMode, materialType, costPerMl, stockMl, minStockMl },
          createdAt: ts
        });
        return;
      }
      const id = crypto.randomUUID();
      db.prepare(`
        INSERT INTO perfume_raw_materials_v2 (id, name, material_type, internal_code, supplier_name, origin_country, batch_no, cost_per_ml, stock_ml, min_stock_ml, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, name, materialType, internalCode, supplierName, originCountry, batchNo, costPerMl, stockMl, minStockMl, notes, ts, ts);
      created += 1;
      args.auditService.record({
        actorUserId: args.actorUserId,
        actionType: 'perfume.material.bulk_created',
        moduleKey: 'Perfumes',
        entityType: 'perfume_material',
        entityId: id,
        metadata: { name, internalCode, supplierName, originCountry, batchNo, materialType, costPerMl, stockMl, minStockMl },
        createdAt: ts
      });
    });
    return { created, updated, skipped, errors };
  });
}
