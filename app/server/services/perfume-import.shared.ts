import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  normalizeImportNumber,
  normalizeImportText,
  normalizeLookupText,
  normalizeMaterialType,
  type PreparedPerfumeRawMaterialRow
} from './perfume.shared.js';

export function getImportCell(cells: string[], index: number, aliases: string[], headerMap?: Record<string, number>) {
  if (headerMap) {
    for (const alias of aliases) {
      const mapped = headerMap[normalizeLookupText(alias)];
      if (mapped !== undefined) return cells[mapped] ?? '';
    }
  }
  return cells[index] ?? '';
}

export function prepareRawMaterialImportRow(
  cellsInput: unknown[],
  lineNo: number,
  defaultMaterialType: 'oil' | 'alcohol' | 'fixative' | 'other' = 'oil',
  headerMap?: Record<string, number>
): PreparedPerfumeRawMaterialRow | null {
  const cells = cellsInput.map((cell) => normalizeImportText(cell));
  const name = getImportCell(cells, 0, ['اسم الخامة', 'name', 'material name', 'raw material', 'material'], headerMap);
  if (!name) return null;
  const normalizedName = normalizeLookupText(name);
  if (['اسم الخامه', 'اسم الخامة', 'name', 'material name', 'raw material'].includes(normalizedName)) return null;
  const type = getImportCell(cells, 1, ['النوع', 'type', 'material type'], headerMap);
  const internalCode = getImportCell(cells, 2, ['الكود الداخلي', 'internal code', 'code', 'item code'], headerMap);
  const supplierName = getImportCell(cells, 3, ['المورد', 'supplier', 'supplier name'], headerMap);
  const originCountry = getImportCell(cells, 4, ['بلد المنشأ', 'origin country', 'country'], headerMap);
  const batchNo = getImportCell(cells, 5, ['رقم التشغيلة', 'batch no', 'batch', 'lot'], headerMap);
  const cost = getImportCell(cells, 6, ['تكلفة المللي', 'cost per ml', 'cost', 'unit cost'], headerMap);
  const stock = getImportCell(cells, 7, ['المخزون', 'stock', 'stock ml', 'qty'], headerMap);
  const minStock = getImportCell(cells, 8, ['الحد الأدنى', 'min stock', 'minimum stock', 'reorder level'], headerMap);
  const notes = getImportCell(cells, 9, ['ملاحظات', 'notes', 'note'], headerMap);
  return {
    name,
    materialType: normalizeMaterialType(type, defaultMaterialType),
    internalCode: internalCode || null,
    supplierName: supplierName || null,
    originCountry: originCountry || null,
    batchNo: batchNo || null,
    costPerMl: cost === '' ? 0 : normalizeImportNumber(cost),
    stockMl: stock === '' ? 0 : normalizeImportNumber(stock),
    minStockMl: minStock === '' ? 0 : normalizeImportNumber(minStock),
    notes: notes || null,
    sourceLine: lineNo
  };
}

function buildImportHeaderMap(cellsInput: unknown[]) {
  const cells = cellsInput.map((cell) => normalizeImportText(cell));
  const values = cells.filter(Boolean).map((cell) => normalizeLookupText(cell));
  const hasHeader = values.some((value) => ['اسم الخامه', 'اسم الخامة', 'name', 'material name', 'raw material', 'المورد', 'supplier', 'الكود الداخلي', 'internal code'].includes(value));
  if (!hasHeader) return null;
  const map: Record<string, number> = {};
  cells.forEach((cell, idx) => {
    if (!cell) return;
    map[normalizeLookupText(cell)] = idx;
  });
  return map;
}

function collectPreparedRows(rawRows: unknown[][], sourceLabel: string, defaultMaterialType: 'oil' | 'alcohol' | 'fixative' | 'other') {
  const rows: PreparedPerfumeRawMaterialRow[] = [];
  const errors: string[] = [];
  let headerMap: Record<string, number> | undefined;
  rawRows.forEach((rawCells, index) => {
    const lineNo = index + 1;
    const cells = rawCells.map((cell) => normalizeImportText(cell));
    if (!cells.some(Boolean)) return;
    if (lineNo === 1) {
      const detected = buildImportHeaderMap(rawCells);
      if (detected) {
        headerMap = detected;
        return;
      }
    }
    const prepared = prepareRawMaterialImportRow(rawCells, lineNo, defaultMaterialType, headerMap);
    if (!prepared) return;
    rows.push(prepared);
  });
  if (!rawRows.length) errors.push(`${sourceLabel}: لا يحتوي على أي صفوف قابلة للقراءة`);
  return { rows, errors };
}

export async function parseRawMaterialImportFile(filePath: string, defaultMaterialType: 'oil' | 'alcohol' | 'fixative' | 'other' = 'oil') {
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);

  if (ext === '.csv') {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/).filter((line) => line.trim().length);
    const csvRows = lines.map((line) => line.includes('\t') ? line.split('\t') : line.split(/[;,]/));
    const parsed = collectPreparedRows(csvRows, fileName, defaultMaterialType);
    return { fileName, rows: parsed.rows, errors: parsed.errors };
  }

  if (!['.xlsx', '.xlsm'].includes(ext)) {
    throw new Error('صيغة الملف غير مدعومة. استخدم CSV أو XLSX');
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheets = workbook.worksheets.filter((sheet) => sheet.rowCount > 0);
  if (!sheets.length) throw new Error('ملف الاستيراد لا يحتوي على أوراق عمل');

  const rows: PreparedPerfumeRawMaterialRow[] = [];
  const errors: string[] = [];
  for (const sheet of sheets) {
    const rawRows: unknown[][] = [];
    for (let rowIndex = 1; rowIndex <= sheet.rowCount; rowIndex += 1) {
      const row = sheet.getRow(rowIndex);
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      rawRows.push(values);
    }
    const parsed = collectPreparedRows(rawRows, `${fileName} / ${sheet.name}`, defaultMaterialType);
    rows.push(...parsed.rows);
    errors.push(...parsed.errors);
  }
  return { fileName, rows, errors };
}
