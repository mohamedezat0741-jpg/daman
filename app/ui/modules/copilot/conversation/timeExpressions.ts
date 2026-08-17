import { normalizeArabicInput } from '../copilotIntentStub';
import type { CopilotDateRange } from './conversationTypes';

// §19 — deterministic Egyptian/Arabic time resolution. Every supported phrase becomes an EXPLICIT
// [from..to] date range BEFORE any business read. A provider never gets to decide what "الشهر اللي فات"
// means for a financial report.
//
// All arithmetic is pure and calendar-based on a caller-supplied `today` (YYYY-MM-DD) so the resolver is
// fully testable and never reads the clock itself.

const DAY_MS = 86400000;

function toUtc(day: string): number {
  const [y, m, d] = day.split('-').map((p) => Number(p));
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function toDay(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftDays(day: string, delta: number): string {
  return toDay(toUtc(day) + delta * DAY_MS);
}

/** Week starts Saturday (Egyptian retail week). */
function startOfWeek(day: string): string {
  const dow = new Date(toUtc(day)).getUTCDay(); // 0=Sun .. 6=Sat
  const sinceSaturday = (dow + 1) % 7;
  return shiftDays(day, -sinceSaturday);
}

function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

function endOfMonth(day: string): string {
  const [y, m] = day.split('-').map((p) => Number(p));
  return toDay(Date.UTC(y, m, 1) - DAY_MS);
}

function addMonths(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map((p) => Number(p));
  return toDay(Date.UTC(y, m - 1 + delta, d));
}

const range = (key: string, label: string, from: string, to: string): CopilotDateRange => ({ key, label, from, to });

/** Builds a named range by key. Exported so the follow-up/comparison resolvers stay deterministic too. */
export function buildDateRange(key: string, today: string): CopilotDateRange | null {
  switch (key) {
    case 'today':
      return range('today', 'النهارده', today, today);
    case 'yesterday': {
      const d = shiftDays(today, -1);
      return range('yesterday', 'امبارح', d, d);
    }
    case 'day_before_yesterday': {
      const d = shiftDays(today, -2);
      return range('day_before_yesterday', 'أول امبارح', d, d);
    }
    case 'this_week': {
      const from = startOfWeek(today);
      return range('this_week', 'الأسبوع ده', from, today);
    }
    case 'last_week': {
      const thisWeek = startOfWeek(today);
      const from = shiftDays(thisWeek, -7);
      return range('last_week', 'الأسبوع اللي فات', from, shiftDays(thisWeek, -1));
    }
    case 'week_before_last': {
      const thisWeek = startOfWeek(today);
      const from = shiftDays(thisWeek, -14);
      return range('week_before_last', 'الأسبوع اللي قبله', from, shiftDays(thisWeek, -8));
    }
    case 'this_month':
      return range('this_month', 'الشهر ده', startOfMonth(today), today);
    case 'last_month': {
      const prev = addMonths(startOfMonth(today), -1);
      return range('last_month', 'الشهر اللي فات', prev, endOfMonth(prev));
    }
    case 'last_7_days':
      return range('last_7_days', 'آخر 7 أيام', shiftDays(today, -6), today);
    case 'last_30_days':
      return range('last_30_days', 'آخر 30 يوم', shiftDays(today, -29), today);
    default:
      return null;
  }
}

/** Longest-match-first so "الأسبوع اللي قبله" is not swallowed by "الأسبوع". */
const TIME_PATTERNS: Array<{ key: string; phrases: string[] }> = [
  { key: 'day_before_yesterday', phrases: ['أول امبارح', 'اول امبارح', 'أول إمبارح', 'أول أمس', 'اول امس'] },
  { key: 'week_before_last', phrases: ['الأسبوع اللي قبله', 'الاسبوع اللي قبله', 'الأسبوع قبل اللي فات'] },
  { key: 'last_week', phrases: ['الأسبوع اللي فات', 'الاسبوع اللي فات', 'الأسبوع الماضي', 'الاسبوع الماضي'] },
  { key: 'this_week', phrases: ['الأسبوع ده', 'الاسبوع ده', 'هذا الأسبوع', 'الأسبوع الحالي'] },
  { key: 'last_month', phrases: ['الشهر اللي فات', 'الشهر الماضي', 'الشهر السابق'] },
  { key: 'this_month', phrases: ['الشهر ده', 'هذا الشهر', 'الشهر الحالي'] },
  { key: 'last_7_days', phrases: ['آخر 7 أيام', 'اخر 7 ايام', 'آخر سبع أيام', 'اخر سبعه ايام', 'آخر أسبوع'] },
  { key: 'last_30_days', phrases: ['آخر 30 يوم', 'اخر 30 يوم', 'آخر ثلاثين يوم', 'آخر شهر'] },
  { key: 'yesterday', phrases: ['امبارح', 'إمبارح', 'أمس', 'البارحة'] },
  { key: 'today', phrases: ['النهارده', 'النهاردة', 'اليوم', 'انهارده'] },
];

/**
 * Returns the resolved range AND the normalized phrase that produced it. The phrase is what lets the
 * follow-up resolver tell "وأمس؟" (a bare time shift) apart from a full new question that merely mentions
 * a date.
 */
export function matchTimeExpression(text: string, today: string): { range: CopilotDateRange; matched: string } | null {
  const n = normalizeArabicInput(text);
  for (const pattern of TIME_PATTERNS) {
    for (const phrase of pattern.phrases) {
      const normalizedPhrase = normalizeArabicInput(phrase);
      if (normalizedPhrase && n.includes(normalizedPhrase)) {
        const range = buildDateRange(pattern.key, today);
        if (range) return { range, matched: normalizedPhrase };
      }
    }
  }
  return null;
}

/** Returns the resolved range for the first time phrase found in the text, or null when none is present. */
export function resolveTimeExpression(text: string, today: string): CopilotDateRange | null {
  return matchTimeExpression(text, today)?.range ?? null;
}

/** §18 — "الفترة اللي فاتت" / "نفس الفترة" relative to an already-resolved range. */
export function previousComparableRange(current: CopilotDateRange, today: string): CopilotDateRange | null {
  const PREVIOUS_OF: Record<string, string> = {
    today: 'yesterday',
    yesterday: 'day_before_yesterday',
    this_week: 'last_week',
    last_week: 'week_before_last',
    this_month: 'last_month',
  };
  const key = PREVIOUS_OF[current.key];
  if (!key) return null;
  return buildDateRange(key, today);
}

export const COPILOT_SUPPORTED_TIME_KEYS: readonly string[] = [
  'today',
  'yesterday',
  'day_before_yesterday',
  'this_week',
  'last_week',
  'week_before_last',
  'this_month',
  'last_month',
  'last_7_days',
  'last_30_days',
];
