import type { ReportFilters } from '../../../shared/types/ipc.js';

export const REPORT_PRESETS = [
  { key: 'today', label: 'اليوم' },
  { key: 'yesterday', label: 'أمس' },
  { key: 'last7Days', label: 'آخر 7 أيام' },
  { key: 'last30Days', label: 'آخر 30 يومًا' },
  { key: 'thisMonth', label: 'هذا الشهر' },
  { key: 'previousMonth', label: 'الشهر الماضي' },
  { key: 'custom', label: 'مخصص' }
] as const;

export type ReportPresetKey = typeof REPORT_PRESETS[number]['key'];
export type BuiltDateRange = Required<Pick<ReportFilters, 'from' | 'to'>>;

export function formatQueryDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function formatReportDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ar-EG', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

export function buildDateRange(presetKey: Exclude<ReportPresetKey, 'custom'>, now = new Date()): BuiltDateRange {
  const today = formatQueryDate(now);

  if (presetKey === 'today') return { from: today, to: today };
  if (presetKey === 'yesterday') {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const formatted = formatQueryDate(yesterday);
    return { from: formatted, to: formatted };
  }
  if (presetKey === 'last7Days') {
    const from = new Date(now);
    from.setDate(now.getDate() - 6);
    return { from: formatQueryDate(from), to: today };
  }
  if (presetKey === 'last30Days') {
    const from = new Date(now);
    from.setDate(now.getDate() - 29);
    return { from: formatQueryDate(from), to: today };
  }
  if (presetKey === 'thisMonth') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: formatQueryDate(start), to: today };
  }
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: formatQueryDate(start), to: formatQueryDate(end) };
}

export function validateReportDateRange(from?: string, to?: string) {
  if (!from || !to) return { valid: false, error: 'يرجى تحديد تاريخ البداية والنهاية.' };
  const fromDate = new Date(from);
  const toDate = new Date(to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
    return { valid: false, error: 'صيغة التاريخ غير صحيحة.' };
  }
  if (fromDate.getTime() > toDate.getTime()) {
    return { valid: false, error: 'تاريخ البداية يجب أن يسبق تاريخ النهاية.' };
  }
  return { valid: true as const };
}

export function detectReportPreset(filters: Pick<ReportFilters, 'from' | 'to'>): ReportPresetKey {
  const candidates = REPORT_PRESETS.map((preset) => preset.key).filter((key): key is Exclude<ReportPresetKey, 'custom'> => key !== 'custom');
  for (const key of candidates) {
    const range = buildDateRange(key);
    if (range.from === filters.from && range.to === filters.to) return key;
  }
  return 'custom';
}

export function buildCurrentPeriodLabel(filters: Pick<ReportFilters, 'from' | 'to'>) {
  return `الفترة الحالية: من ${formatReportDate(filters.from)} إلى ${formatReportDate(filters.to)}`;
}

export function normalizeReportFilters(filters: ReportFilters, fallbackPreset: Exclude<ReportPresetKey, 'custom'> = 'thisMonth') {
  const fallbackRange = buildDateRange(fallbackPreset);
  const from = String(filters.from ?? '').trim();
  const to = String(filters.to ?? '').trim();
  const branchId = String(filters.branchId ?? '').trim() || undefined;
  const productId = String(filters.productId ?? '').trim() || undefined;
  const validation = validateReportDateRange(from, to);
  const normalized = validation.valid
    ? { from, to, compare: filters.compare, branchId, productId }
    : { from: fallbackRange.from, to: fallbackRange.to, compare: filters.compare, branchId, productId };
  const presetKey = detectReportPreset(normalized);
  return {
    filters: normalized,
    presetKey,
    label: buildCurrentPeriodLabel(normalized),
    validation
  };
}
