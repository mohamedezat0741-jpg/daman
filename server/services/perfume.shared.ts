import crypto from 'node:crypto';

export function nowIso() {
  return new Date().toISOString();
}

export function slugifyAscii(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || crypto.randomUUID().slice(0, 8);
}

export function normalizeImportNumber(value: unknown) {
  if (value === null || value === undefined || value === '') return 0;
  const direct = Number(value);
  if (!Number.isNaN(direct)) return direct;
  const cleaned = String(value).replace(/[\s,،]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const parsed = Number(cleaned);
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

export function normalizeImportText(value: unknown) {
  return String(value ?? '').trim();
}

export function normalizeMaterialType(value: unknown, fallback: 'oil' | 'alcohol' | 'fixative' | 'other' = 'oil'): 'oil' | 'alcohol' | 'fixative' | 'other' {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  if (['alcohol', 'كحول'].includes(raw)) return 'alcohol';
  if (['fixative', 'مثبت'].includes(raw)) return 'fixative';
  if (['other', 'أخرى', 'اخرى'].includes(raw)) return 'other';
  return 'oil';
}

export function normalizeLookupText(value: unknown) {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('ar')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

export type PreparedPerfumeRawMaterialRow = {
  name: string;
  materialType: 'oil' | 'alcohol' | 'fixative' | 'other';
  internalCode: string | null;
  supplierName: string | null;
  originCountry: string | null;
  batchNo: string | null;
  costPerMl: number;
  stockMl: number;
  minStockMl: number;
  notes: string | null;
  sourceLine: number;
};

export type PackagingComponentType = 'bottle' | 'sprayer' | 'cap' | 'box' | 'label';
export const PACKAGING_COMPONENTS: PackagingComponentType[] = ['bottle', 'sprayer', 'cap', 'box', 'label'];

export function getSizePackagingCostColumn(componentType: PackagingComponentType) {
  return ({ bottle: 'bottle_cost', sprayer: 'sprayer_cost', cap: 'cap_cost', box: 'box_cost', label: 'label_cost' } as const)[componentType];
}
