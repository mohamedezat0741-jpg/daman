import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import type { CellValue } from 'exceljs';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { getDataDir } from '../db/database.js';

type ImportRow = {
  sourceFile?: string;
  sourceRow?: number;
  sectionName: string;
  sku: string;
  name: string;
  quantity: number;
  description: string | null;
  costPrice: number;
  retailPrice: number;
  unitName: string;
  barcode: string | null;
  productType: string;
};

type ImportIssue = {
  sourceFile: string;
  rowNumber: number;
  reason: string;
  preview: string;
};

type FileSummary = {
  fileName: string;
  sectionName: string;
  rowsDetected: number;
  validRows: number;
  issuesCount: number;
};

type ImportAnalysis = {
  files: FileSummary[];
  rows: ImportRow[];
  issues: ImportIssue[];
  duplicates: {
    sku: Array<{ value: string; count: number }>;
    barcode: Array<{ value: string; count: number }>;
  };
  conflicts: {
    skuWithDifferentBarcode: Array<{ sku: string; incomingBarcode: string | null; existingBarcode: string | null }>;
    barcodeOwnedByAnotherSku: Array<{ barcode: string; incomingSku: string; existingSku: string }>;
  };
  totals: {
    filesCount: number;
    rowsDetected: number;
    validRows: number;
    issuesCount: number;
  };
  readyToImport: boolean;
};

function normalizeText(value: unknown) {
  if (value instanceof Date) return '';
  const text = `${value ?? ''}`.trim();
  return text.length ? text : '';
}

function normalizeNullableText(value: unknown) {
  const text = normalizeText(value);
  return text.length ? text : null;
}

function normalizeNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return 0;
  if (value instanceof Date) return 0;
  const direct = Number(value);
  if (!Number.isNaN(direct)) return direct;
  const cleaned = `${value}`.replace(/[\s,،]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const parsed = Number(cleaned);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeSku(value: unknown, fallbackSeed: string) {
  const raw = normalizeText(value);
  if (!raw) return `AUTO-${fallbackSeed}`;
  return raw.replace(/\s+/g, '-').toUpperCase();
}

function normalizeBarcode(value: unknown) {
  const raw = normalizeText(value);
  if (!raw) return null;
  return raw.replace(/\s+/g, '');
}

function hashText(text: string) {
  return crypto.createHash('md5').update(text).digest('hex').slice(0, 10);
}

function categorySlug(name: string) {
  return `cat-${hashText(name)}`;
}

function getRowValues(row: ExcelJS.Row): CellValue[] {
  const raw = row.values;
  if (!Array.isArray(raw)) return [];
  return raw.slice(1) as CellValue[];
}

function defaultSectionName(fileName: string) {
  const base = path.basename(fileName, path.extname(fileName));
  if (base.includes('عطور')) return 'عطور';
  if (base.includes('جرابات') || base.includes('Cases')) return 'جرابات';
  if (base.includes('شواحن') || base.includes('Chargers')) return 'شواحن';
  if (base.includes('وصلات') || base.includes('Cables')) return 'وصلات';
  return 'مستورد';
}

function mapWorksheetToRows(filePath: string, worksheet: ExcelJS.Worksheet): { rows: ImportRow[]; issues: ImportIssue[]; fileSummary: FileSummary } {
  const fileSection = defaultSectionName(filePath);
  const headerRow = worksheet.getRow(1);
  const headers = getRowValues(headerRow).map((value: CellValue) => normalizeText(value).toLowerCase());

  const rows: ImportRow[] = [];
  const issues: ImportIssue[] = [];
  let rowsDetected = 0;
  for (let rowIndex = 2; rowIndex <= worksheet.rowCount; rowIndex += 1) {
    const row = worksheet.getRow(rowIndex);
    const values = getRowValues(row);
    if (values.every((value: CellValue) => normalizeText(value) === '')) continue;
    rowsDetected += 1;

    const getByHeader = (candidates: string[]) => {
      const headerIndex = headers.findIndex((header: string) => candidates.some((candidate) => header.includes(candidate)));
      return headerIndex >= 0 ? values[headerIndex] : undefined;
    };

    const perfumeMode = headers.some((header: string) => header.includes('اسم الصنف'));
    const name = normalizeText(getByHeader(['product name', 'اسم الصنف', 'name']));
    const productNumber = getByHeader(['product number']);
    const sectionName = normalizeText(getByHeader(['section', 'القسم'])) || fileSection;
    const preview = values.slice(0, 4).map((value) => normalizeText(value)).filter(Boolean).join(' | ');

    if (!name || /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(name)) {
      issues.push({ sourceFile: path.basename(filePath), rowNumber: rowIndex, reason: 'اسم الصنف مفقود أو غير صالح', preview });
      continue;
    }

    const skuSeed = `${hashText(`${filePath}-${rowIndex}-${name}`)}`;
    const sku = normalizeSku(productNumber ?? name, skuSeed);
    const barcode = normalizeBarcode(productNumber);
    const quantity = normalizeNumber(getByHeader(['quantity', 'qty'])) || (perfumeMode ? 1 : 0);
    const costPrice = normalizeNumber(getByHeader(['سعر الجمله', 'سعر الجملة', 'سعر الجرام', 'wholesale', 'cost']));
    const retailPrice = normalizeNumber(getByHeader(['سعر البيع', 'retail', 'sale']));
    const description = normalizeNullableText(getByHeader(['وصف', 'description'])) || (perfumeMode ? 'منتج عطور مستورد' : null);
    const productType = sectionName.includes('عطر') || perfumeMode ? 'perfume' : 'standard';
    const unitName = perfumeMode ? 'جرام' : 'قطعة';

    if (!retailPrice && !costPrice) {
      issues.push({ sourceFile: path.basename(filePath), rowNumber: rowIndex, reason: 'لا يوجد سعر بيع أو تكلفة', preview });
      continue;
    }

    rows.push({
      sectionName,
      sku,
      name,
      quantity,
      description,
      costPrice,
      retailPrice,
      unitName,
      barcode,
      productType,
      sourceFile: path.basename(filePath),
      sourceRow: rowIndex
    });
  }

  return {
    rows,
    issues,
    fileSummary: {
      fileName: path.basename(filePath),
      sectionName: fileSection,
      rowsDetected,
      validRows: rows.length,
      issuesCount: issues.length
    }
  };
}

function buildDuplicates(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, count]) => count > 1)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ar'));
}

// Phase 115I-1: a shared import session links a previewed/approved analysis to its EXACT files so that
// execution runs the same files that were reviewed — never a freshly-picked file. The session lives in
// main/server memory only; filePaths are NEVER exposed to the renderer.
interface ProductImportSessionRecord {
  id: string;
  filePaths: string[];
  analysis: Awaited<ReturnType<InventoryIoService['analyzeProductsImportFromFiles']>>;
  readyToImport: boolean;
  createdAtMs: number;
  expiresAtMs: number;
  consumed: boolean;
}

export class InventoryIoService {
  private static readonly IMPORT_SESSION_TTL_MS = 15 * 60 * 1000;
  private readonly importSessions = new Map<string, ProductImportSessionRecord>();

  constructor(private readonly auditService = new AuditService()) {}

  // Opportunistic cleanup only — no background interval/timer.
  private pruneImportSessions(nowMs: number): void {
    for (const [id, record] of this.importSessions) {
      if (record.consumed || nowMs > record.expiresAtMs) this.importSessions.delete(id);
    }
  }

  // Analyze the picked files, then cache them server-side under a fresh importSessionId. Returns the
  // analysis + the id + expiry — but NOT the file paths.
  async analyzeImportSession(filePaths: string[]) {
    const analysis = await this.analyzeProductsImportFromFiles(filePaths);
    const nowMs = Date.now();
    this.pruneImportSessions(nowMs);
    const importSessionId = crypto.randomUUID();
    const expiresAtMs = nowMs + InventoryIoService.IMPORT_SESSION_TTL_MS;
    this.importSessions.set(importSessionId, {
      id: importSessionId,
      filePaths: filePaths.slice(),
      analysis,
      readyToImport: Boolean(analysis.readyToImport),
      createdAtMs: nowMs,
      expiresAtMs,
      consumed: false,
    });
    return { importSessionId, analysis, expiresAt: new Date(expiresAtMs).toISOString() };
  }

  // Execute the cached files of an existing session — no new picker. Blocks unless the session exists, is
  // not expired, not consumed, was readyToImport, AND a fresh re-analysis of the SAME files is still ready.
  async executeImportSession(importSessionId: string, actorUserId: string): Promise<{ blocked: true; reason: string } | Awaited<ReturnType<InventoryIoService['importProductsFromFiles']>>> {
    const nowMs = Date.now();
    this.pruneImportSessions(nowMs);
    const record = this.importSessions.get(importSessionId);
    if (!record) return { blocked: true, reason: 'session_not_found' };
    if (record.consumed) return { blocked: true, reason: 'session_consumed' };
    if (nowMs > record.expiresAtMs) {
      this.importSessions.delete(importSessionId);
      return { blocked: true, reason: 'session_expired' };
    }
    if (!record.readyToImport) return { blocked: true, reason: 'not_ready_to_import' };
    const recheck = await this.analyzeProductsImportFromFiles(record.filePaths);
    if (!recheck.readyToImport) return { blocked: true, reason: 'recheck_not_ready' };
    const result = await this.importProductsFromFiles(record.filePaths, actorUserId);
    record.consumed = true;
    this.importSessions.delete(importSessionId);
    return result;
  }

  private async analyzeFiles(filePaths: string[]): Promise<ImportAnalysis> {
    if (!filePaths.length) throw new Error('لا توجد ملفات للاستيراد');

    const workbook = new ExcelJS.Workbook();
    const preparedRows: ImportRow[] = [];
    const issues: ImportIssue[] = [];
    const files: FileSummary[] = [];

    for (const filePath of filePaths) {
      await workbook.xlsx.readFile(filePath);
      const sheet = workbook.worksheets[0];
      if (!sheet) continue;
      const result = mapWorksheetToRows(filePath, sheet);
      result.rows.forEach((row) => preparedRows.push(row));
      result.issues.forEach((issue) => issues.push(issue));
      files.push(result.fileSummary);
      workbook.removeWorksheet(sheet.id);
    }

    const duplicateSkus = buildDuplicates(preparedRows.map((row) => row.sku));
    const duplicateBarcodes = buildDuplicates(preparedRows.map((row) => row.barcode ?? ''));

    const skuWithDifferentBarcode: ImportAnalysis['conflicts']['skuWithDifferentBarcode'] = [];
    const barcodeOwnedByAnotherSku: ImportAnalysis['conflicts']['barcodeOwnedByAnotherSku'] = [];

    const existingSkuRows = db.prepare(`
      SELECT p.sku as sku, COALESCE(pb.code, '') as barcode
      FROM products p
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      WHERE p.sku = ?
      LIMIT 1
    `);
    const existingBarcodeRows = db.prepare(`
      SELECT pb.code as barcode, p.sku as sku
      FROM product_barcodes pb
      JOIN products p ON p.id = pb.product_id
      WHERE pb.code = ?
      LIMIT 1
    `);

    for (const row of preparedRows) {
      const existingSku = existingSkuRows.get(row.sku) as { sku: string; barcode: string } | undefined;
      if (existingSku && (existingSku.barcode || null) !== (row.barcode || null)) {
        skuWithDifferentBarcode.push({
          sku: row.sku,
          incomingBarcode: row.barcode,
          existingBarcode: existingSku.barcode || null
        });
      }
      if (row.barcode) {
        const existingBarcode = existingBarcodeRows.get(row.barcode) as { barcode: string; sku: string } | undefined;
        if (existingBarcode && existingBarcode.sku !== row.sku) {
          barcodeOwnedByAnotherSku.push({
            barcode: row.barcode,
            incomingSku: row.sku,
            existingSku: existingBarcode.sku
          });
        }
      }
    }

    return {
      files,
      rows: preparedRows,
      issues,
      duplicates: {
        sku: duplicateSkus,
        barcode: duplicateBarcodes
      },
      conflicts: {
        skuWithDifferentBarcode,
        barcodeOwnedByAnotherSku
      },
      totals: {
        filesCount: files.length,
        rowsDetected: files.reduce((sum, item) => sum + item.rowsDetected, 0),
        validRows: preparedRows.length,
        issuesCount: issues.length
      },
      readyToImport:
        preparedRows.length > 0 &&
        duplicateSkus.length === 0 &&
        duplicateBarcodes.length === 0 &&
        skuWithDifferentBarcode.length === 0 &&
        barcodeOwnedByAnotherSku.length === 0
    };
  }

  async analyzeProductsImportFromFiles(filePaths: string[]) {
    const analysis = await this.analyzeFiles(filePaths);
    return {
      ...analysis,
      rowsPreview: analysis.rows.slice(0, 12).map((item) => ({
        sourceFile: item.sourceFile,
        sourceRow: item.sourceRow,
        sku: item.sku,
        name: item.name,
        quantity: item.quantity,
        retailPrice: item.retailPrice,
        barcode: item.barcode
      })),
      issuesPreview: analysis.issues.slice(0, 30),
      duplicatesPreview: {
        sku: analysis.duplicates.sku.slice(0, 20),
        barcode: analysis.duplicates.barcode.slice(0, 20)
      },
      conflictsPreview: {
        skuWithDifferentBarcode: analysis.conflicts.skuWithDifferentBarcode.slice(0, 20),
        barcodeOwnedByAnotherSku: analysis.conflicts.barcodeOwnedByAnotherSku.slice(0, 20)
      }
    };
  }

  async importProductsFromFiles(filePaths: string[], actorUserId: string) {
    const analysis = await this.analyzeFiles(filePaths);
    const preparedRows = analysis.rows;
    const issues = analysis.issues;

    if (!preparedRows.length) throw new Error('لم يتم العثور على صفوف صالحة للاستيراد');
    if (!analysis.readyToImport) {
      throw new Error('ملفات الاستيراد تحتوي على تعارضات أو تكرارات. نفذ الفحص أولًا ثم أصلح الصفوف الشاذة.');
    }

    return withTransaction(() => {
      const warehouse = db.prepare(`SELECT id FROM warehouses ORDER BY rowid ASC LIMIT 1`).get() as { id: string } | undefined;
      if (!warehouse) throw new Error('لا يوجد مخزن جاهز للاستيراد');
      const warehouseId = warehouse.id;
      const now = new Date().toISOString();
      const summary = {
        files: [...new Set(preparedRows.map((item) => item.sourceFile ?? ''))].filter(Boolean),
        created: 0,
        updated: 0,
        categoriesCreated: 0,
        inventoryAdjusted: 0,
        rows: preparedRows.length,
        skipped: issues.length,
        issuesPreview: issues.slice(0, 20),
        fileBreakdown: analysis.files,
        examples: preparedRows.slice(0, 5).map((item) => ({ sku: item.sku, name: item.name, qty: item.quantity }))
      };

      const categoryCache = new Map<string, string>();
      for (const item of preparedRows) {
        const categoryName = item.sectionName || 'مستورد';
        let categoryId = categoryCache.get(categoryName);
        if (!categoryId) {
          const existingCategory = db.prepare(`SELECT id FROM categories WHERE name = ? LIMIT 1`).get(categoryName) as { id: string } | undefined;
          if (existingCategory) {
            categoryId = existingCategory.id;
          } else {
            categoryId = crypto.randomUUID();
            db.prepare(`
              INSERT INTO categories (id, parent_id, name, slug, created_at)
              VALUES (?, NULL, ?, ?, ?)
            `).run(categoryId, categoryName, categorySlug(categoryName), now);
            summary.categoriesCreated += 1;
          }
          categoryCache.set(categoryName, categoryId);
        }

        const existingProduct = db.prepare(`SELECT id FROM products WHERE sku = ? LIMIT 1`).get(item.sku) as { id: string } | undefined;
        let productId = existingProduct?.id;
        if (!productId) {
          productId = crypto.randomUUID();
          db.prepare(`
            INSERT INTO products (
              id, sku, name, category_id, product_type, unit_name, price_retail, price_wholesale, cost_price, min_stock,
              is_active, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)
          `).run(
            productId,
            item.sku,
            item.name,
            categoryId,
            item.productType,
            item.unitName,
            item.retailPrice,
            item.costPrice,
            item.costPrice,
            item.description,
            now,
            now
          );
          summary.created += 1;
        } else {
          db.prepare(`
            UPDATE products
            SET name = ?, category_id = ?, product_type = ?, unit_name = ?, price_retail = ?, price_wholesale = ?, cost_price = ?, notes = ?, updated_at = ?
            WHERE id = ?
          `).run(
            item.name,
            categoryId,
            item.productType,
            item.unitName,
            item.retailPrice,
            item.costPrice,
            item.costPrice,
            item.description,
            now,
            productId
          );
          summary.updated += 1;
        }

        if (item.barcode) {
          const existingBarcode = db.prepare(`SELECT id FROM product_barcodes WHERE code = ? LIMIT 1`).get(item.barcode) as { id: string } | undefined;
          if (!existingBarcode) {
            db.prepare(`
              INSERT INTO product_barcodes (id, product_id, code, code_type, is_primary)
              VALUES (?, ?, ?, 'CODE128', 1)
            `).run(crypto.randomUUID(), productId, item.barcode);
          }
        }

        const balance = db.prepare(`SELECT id, qty_on_hand as qtyOnHand FROM inventory_balances WHERE warehouse_id = ? AND product_id = ? LIMIT 1`).get(warehouseId, productId) as { id: string; qtyOnHand: number } | undefined;
        const currentQty = balance?.qtyOnHand ?? 0;
        const targetQty = item.quantity;
        const delta = targetQty - currentQty;

        if (!balance) {
          db.prepare(`
            INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
            VALUES (?, ?, ?, ?, 0)
          `).run(crypto.randomUUID(), warehouseId, productId, targetQty);
        } else {
          db.prepare(`UPDATE inventory_balances SET qty_on_hand = ? WHERE id = ?`).run(targetQty, balance.id);
        }

        if (delta !== 0) {
          db.prepare(`
            INSERT INTO inventory_movements (id, warehouse_id, product_id, movement_type, qty_delta, ref_type, ref_id, cost_snapshot, created_at, created_by)
            VALUES (?, ?, ?, 'import_adjustment', ?, 'product_import', ?, ?, ?, ?)
          `).run(crypto.randomUUID(), warehouseId, productId, delta, productId, item.costPrice, now, actorUserId);
          summary.inventoryAdjusted += 1;
        }
      }

      this.auditService.record({
        actorUserId,
        actionType: 'products.imported',
        moduleKey: 'products',
        entityType: 'product_import',
        entityId: crypto.randomUUID(),
        metadata: summary,
        createdAt: now
      });

      return summary;
    });
  }

  async exportInventoryWorkbook(actorUserId: string, targetPath?: string) {
    const rows = db.prepare(`
      SELECT
        p.sku,
        p.name,
        c.name as categoryName,
        p.product_type as productType,
        p.unit_name as unitName,
        COALESCE(pb.code, '') as barcode,
        COALESCE(ib.qty_on_hand, 0) as qtyOnHand,
        p.cost_price as costPrice,
        p.price_retail as retailPrice,
        p.price_wholesale as wholesalePrice,
        COALESCE(p.notes, '') as notes
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN inventory_balances ib ON ib.product_id = p.id
      LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = 1
      ORDER BY c.name ASC, p.name ASC
    `).all() as Array<Record<string, any>>;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'DAMAN pos';
    workbook.created = new Date();
    workbook.modified = new Date();
    workbook.properties.date1904 = false;

    const summary = workbook.addWorksheet('ملخص الجرد', {
      views: [{ rightToLeft: true, showGridLines: false }]
    });
    const detail = workbook.addWorksheet('الجرد التفصيلي', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }]
    });
    const byCategory = workbook.addWorksheet('ملخص الأقسام', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }]
    });

    summary.mergeCells('A1:F1');
    summary.getCell('A1').value = 'تقرير الجرد الاحترافي';
    summary.getCell('A1').font = { bold: true, size: 18, color: { argb: 'FFFFFFFF' } };
    summary.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    summary.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    summary.getRow(1).height = 28;

    const totals = rows.reduce(
      (acc, row) => {
        const qty = Number(row.qtyOnHand || 0);
        const cost = Number(row.costPrice || 0);
        const retail = Number(row.retailPrice || 0);
        acc.qty += qty;
        acc.costValue += qty * cost;
        acc.retailValue += qty * retail;
        return acc;
      },
      { qty: 0, costValue: 0, retailValue: 0 }
    );

    const summaryRows = [
      ['تاريخ التصدير', new Date()],
      ['عدد الأصناف', rows.length],
      ['إجمالي الكمية', totals.qty],
      ['إجمالي تكلفة المخزون', totals.costValue],
      ['إجمالي قيمة البيع', totals.retailValue]
    ];

    summaryRows.forEach((row, index) => {
      const excelRow = summary.getRow(index + 3);
      excelRow.values = row;
      excelRow.getCell(1).font = { bold: true, color: { argb: 'FF475569' } };
      excelRow.getCell(2).font = { bold: true, color: { argb: 'FF0F172A' } };
      excelRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      excelRow.eachCell((cell) => {
        cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
      });
    });
    summary.getColumn(1).width = 24;
    summary.getColumn(2).width = 24;
    summary.getColumn(2).numFmt = '#,##0.00;[Red](#,##0.00);-';
    summary.getCell('B3').numFmt = 'yyyy-mm-dd hh:mm';

    detail.columns = [
      { header: 'SKU', key: 'sku', width: 18 },
      { header: 'الباركود', key: 'barcode', width: 18 },
      { header: 'الاسم', key: 'name', width: 28 },
      { header: 'القسم', key: 'categoryName', width: 18 },
      { header: 'النوع', key: 'productType', width: 14 },
      { header: 'الوحدة', key: 'unitName', width: 12 },
      { header: 'الكمية', key: 'qtyOnHand', width: 12 },
      { header: 'التكلفة', key: 'costPrice', width: 14 },
      { header: 'سعر البيع', key: 'retailPrice', width: 14 },
      { header: 'سعر الجملة', key: 'wholesalePrice', width: 14 },
      { header: 'قيمة المخزون', key: 'inventoryValue', width: 16 },
      { header: 'الوصف', key: 'notes', width: 30 }
    ];

    const titleRow = detail.addRow(['تقرير الجرد التفصيلي']);
    detail.mergeCells(`A1:L1`);
    titleRow.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
    titleRow.alignment = { horizontal: 'center', vertical: 'middle' };
    titleRow.height = 24;
    titleRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };

    const headerRow = detail.getRow(2);
    headerRow.values = detail.columns.map((column) => (typeof column.header === 'string' ? column.header : ''));
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.alignment = { horizontal: 'center', vertical: 'middle' };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    headerRow.height = 22;

    const categoryTotals = new Map<string, { qty: number; costValue: number; retailValue: number }>();
    rows.forEach((row) => {
      const key = row.categoryName || 'غير مصنف';
      const entry = categoryTotals.get(key) || { qty: 0, costValue: 0, retailValue: 0 };
      const qty = Number(row.qtyOnHand || 0);
      const cost = Number(row.costPrice || 0);
      const retail = Number(row.retailPrice || 0);
      entry.qty += qty;
      entry.costValue += qty * cost;
      entry.retailValue += qty * retail;
      categoryTotals.set(key, entry);
    });

    rows.forEach((row) => {
      const qty = Number(row.qtyOnHand || 0);
      const cost = Number(row.costPrice || 0);
      const excelRow = detail.addRow({
        ...row,
        inventoryValue: qty * cost
      });
      excelRow.alignment = { horizontal: 'center', vertical: 'middle' };
      excelRow.getCell('C').alignment = { horizontal: 'right', vertical: 'middle' };
      excelRow.getCell('D').alignment = { horizontal: 'right', vertical: 'middle' };
      excelRow.getCell('L').alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
    });

    ['G', 'H', 'I', 'J', 'K'].forEach((column) => {
      detail.getColumn(column).numFmt = '#,##0.00;[Red](#,##0.00);-';
    });

    detail.eachRow((row, rowNumber) => {
      row.eachCell((cell) => {
        cell.border = {
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } }
        };
        if (rowNumber > 2) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: rowNumber % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' }
          };
        }
      });
    });

    byCategory.columns = [
      { header: 'القسم', key: 'categoryName', width: 24 },
      { header: 'إجمالي الكمية', key: 'qty', width: 16 },
      { header: 'إجمالي التكلفة', key: 'costValue', width: 18 },
      { header: 'إجمالي قيمة البيع', key: 'retailValue', width: 18 }
    ];
    byCategory.mergeCells('A1:D1');
    byCategory.getCell('A1').value = 'ملخص الجرد حسب القسم';
    byCategory.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
    byCategory.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    byCategory.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    byCategory.getRow(2).values = byCategory.columns.map((column) => (typeof column.header === 'string' ? column.header : ''));
    byCategory.getRow(2).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    byCategory.getRow(2).alignment = { horizontal: 'center', vertical: 'middle' };
    byCategory.getRow(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    Array.from(categoryTotals.entries()).sort((a, b) => a[0].localeCompare(b[0], 'ar')).forEach(([categoryName, totals]) => {
      byCategory.addRow({ categoryName, ...totals });
    });
    ['B', 'C', 'D'].forEach((column) => {
      byCategory.getColumn(column).numFmt = '#,##0.00;[Red](#,##0.00);-';
    });
    byCategory.eachRow((row, rowNumber) => {
      row.eachCell((cell) => {
        cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } };
        if (rowNumber > 2) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowNumber % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF' } };
        }
      });
    });

    const exportsDir = path.join(getDataDir(), 'exports');
    fs.mkdirSync(exportsDir, { recursive: true });
    const filePath = targetPath ?? path.join(exportsDir, `inventory-count-${new Date().toISOString().replace(/[:.]/g, '-')}.xlsx`);
    await workbook.xlsx.writeFile(filePath);

    this.auditService.record({
      actorUserId,
      actionType: 'inventory.exported',
      moduleKey: 'products',
      entityType: 'inventory_export',
      entityId: crypto.randomUUID(),
      metadata: { filePath, rows: rows.length },
      createdAt: new Date().toISOString()
    });

    return { filePath, rows: rows.length };
  }
}
