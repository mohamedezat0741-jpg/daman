import type { ReportComparisonMode, ReportFilters } from '../../../shared/types/ipc.js';
import { buildCurrentPeriodLabel, formatQueryDate } from './report-filter.utils.js';

export function buildPreviousPeriodRange(filters: Pick<ReportFilters, 'from' | 'to'>): ReportFilters | null {
  if (!filters.from || !filters.to) return null;
  const fromDate = new Date(filters.from);
  const toDate = new Date(filters.to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return null;
  const lengthDays = Math.floor((toDate.getTime() - fromDate.getTime()) / 86400000) + 1;
  const previousTo = new Date(fromDate);
  previousTo.setDate(previousTo.getDate() - 1);
  const previousFrom = new Date(previousTo);
  previousFrom.setDate(previousFrom.getDate() - (lengthDays - 1));
  return { from: formatQueryDate(previousFrom), to: formatQueryDate(previousTo) };
}

export function resolveComparisonFilters(filters: ReportFilters, compareMode: ReportComparisonMode) {
  if (compareMode !== 'previous_period') return null;
  return buildPreviousPeriodRange(filters);
}

export function buildComparisonLabel(filters: ReportFilters, compareMode: ReportComparisonMode) {
  const previousRange = resolveComparisonFilters(filters, compareMode);
  if (!previousRange) return '';
  return `الفترة المقارنة: ${buildCurrentPeriodLabel(previousRange).replace('الفترة الحالية: ', '')}`;
}
