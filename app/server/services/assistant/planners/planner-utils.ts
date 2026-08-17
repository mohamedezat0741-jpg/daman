import { db } from '../../../db/database.js';

export function tableExists(tableName: string) {
  try {
    const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

export function rows<T extends Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
  try {
    return db.prepare(sql).all(...(params as any[])) as T[];
  } catch {
    return [];
  }
}

export function row<T extends Record<string, unknown>>(sql: string, ...params: unknown[]): T | null {
  try {
    return (db.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
  } catch {
    return null;
  }
}

export function scalar(sql: string, fallback = 0, ...params: unknown[]) {
  try {
    const item = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
    const value = Number(item?.value ?? fallback);
    return Number.isFinite(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function clampConfidence(value: number) {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(0.1, Math.min(0.98, value));
}

export function hasArabicOrEnglish(text: string, needles: string[]) {
  const normalized = String(text || '').toLowerCase();
  return needles.some((needle) => normalized.includes(needle.toLowerCase()));
}

export function safeNumber(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const NO_EXECUTION_SAFETY_NOTES = [
  'هذه خطة تحليلية فقط ولا تنفذ أي إجراء تشغيلي.',
  'أي مسودة ناتجة تحتاج مراجعة وموافقة قبل أي استخدام.',
  'لم يتم إنشاء شراء أو إرسال واتساب أو تعديل مخزون أو تغيير أسعار.'
];
