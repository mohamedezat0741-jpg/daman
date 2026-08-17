import { db } from '../db/database.js';

export type AttendanceIssueSeverity = 'info' | 'warning' | 'error';

export type AttendanceIssue = {
  severity: AttendanceIssueSeverity;
  code: string;
  message: string;
  shiftId?: string;
  assignmentId?: string;
};

export type AttendanceDebugSession = {
  assignmentId: string;
  shiftId: string;
  cashboxId: string | null;
  shiftStatus: string;
  assignedAt: string | null;
  releasedAt: string | null;
  openedAt: string | null;
  closedAt: string | null;
  effectiveStart: string | null;
  effectiveEnd: string | null;
  clippedStart: string | null;
  clippedEnd: string | null;
  minutes: number;
  hours: number;
  isOpen: boolean;
  ignored: boolean;
  issues: AttendanceIssue[];
  isTestShift: boolean;
  disciplineMode: string | null;
  payrollEligible: boolean;
};

export type AttendanceDayBreakdown = {
  date: string;
  minutes: number;
  hours: number;
  dayCredit: number;
  fullDay: boolean;
};

export type AttendanceSummary = {
  period: { from: string; to: string; fromIso: string; toIso: string };
  shiftCount: number;
  openShiftCount: number;
  testShiftCount: number;
  payrollEligibleShiftCount: number;
  workedDays: number;
  workedDayCredits: number;
  fullWorkedDays: number;
  expectedDays: number;
  absenceDays: number;
  hoursWorked: number;
  expectedHours: number;
  overtimeHours: number;
  missingHours: number;
  payableRegularHours: number;
  dayBreakdown: AttendanceDayBreakdown[];
  sessions: AttendanceDebugSession[];
  issues: AttendanceIssue[];
  debug: {
    formulaVersion: string;
    dayCreditPolicy: string;
    minMinutesForAnyDay: number;
    minDayCreditRatio: number;
    generatedAt: string;
  };
};

const FORMULA_VERSION = 'attendance-engine-v8.4-validation-debug-v1';
const MINUTES_PER_HOUR = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;
const MIN_MINUTES_FOR_ANY_DAY = 15;
const FULL_DAY_RATIO = 0.75;
const MAX_REASONABLE_SHIFT_HOURS = 18;
const DEFAULT_MIN_PAYROLL_SHIFT_MINUTES = 30;

function round(value: unknown, decimals = 2) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return 0;
  const factor = 10 ** decimals;
  return Math.round((amount + Number.EPSILON) * factor) / factor;
}

function toIsoFromMs(value: number) {
  return Number.isFinite(value) ? new Date(value).toISOString() : null;
}

export function parseSqlDateMs(value: unknown) {
  if (!value) return NaN;
  const raw = String(value).trim();
  if (!raw) return NaN;
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const ms = new Date(normalized).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

export function normalizeAttendancePeriod(input: { from?: string; to?: string }) {
  const today = new Date();
  const defaultFrom = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)).toISOString().slice(0, 10);
  let from = String(input.from || defaultFrom).slice(0, 10);
  let to = String(input.to || today.toISOString().slice(0, 10)).slice(0, 10);
  const fromMs = new Date(`${from}T00:00:00.000Z`).getTime();
  const toMs = new Date(`${to}T00:00:00.000Z`).getTime();
  if (Number.isFinite(fromMs) && Number.isFinite(toMs) && fromMs > toMs) {
    const tmp = from;
    from = to;
    to = tmp;
  }
  return { from, to, fromIso: `${from}T00:00:00.000Z`, toIso: `${to}T23:59:59.999Z` };
}

function calendarDaysInclusive(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / DAY_MS) + 1;
}

function dayKeyFromUtcMs(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function pushIssue(target: AttendanceIssue[], issue: AttendanceIssue) {
  target.push(issue);
}

export class AttendanceEngineService {
  getStaffAttendance(input: {
    staffId: string;
    from?: string;
    to?: string;
    workingDaysPerMonth?: number;
    workingHoursPerDay?: number;
    debug?: boolean;
    includeTestShifts?: boolean;
  }): AttendanceSummary {
    const period = normalizeAttendancePeriod(input);
    const fromMs = parseSqlDateMs(period.fromIso);
    const toMs = parseSqlDateMs(period.toIso);
    const nowMs = Date.now();
    const periodEndForOpenSessionsMs = Math.min(toMs, nowMs);
    const workingDaysPerMonth = Math.min(31, Math.max(1, Number(input.workingDaysPerMonth || 26)));
    const workingHoursPerDay = Math.max(1, Number(input.workingHoursPerDay || 8));
    const fullDayMinutes = workingHoursPerDay * MINUTES_PER_HOUR;
    const minFullDayMinutes = Math.max(MIN_MINUTES_FOR_ANY_DAY, fullDayMinutes * FULL_DAY_RATIO);
    const issues: AttendanceIssue[] = [];
    const includeTestShifts = Boolean(input.includeTestShifts);

    const rawRows = db.prepare(`
      SELECT * FROM (
        SELECT ssa.id as assignmentId,
               ssa.shift_id as shiftId,
               ssa.assigned_at as assignedAt,
               ssa.released_at as releasedAt,
               ds.opened_at as openedAt,
               ds.closed_at as closedAt,
               ds.status as shiftStatus,
               ds.cashbox_id as cashboxId,
               COALESCE(ds.is_test_shift, 0) as isTestShift,
               COALESCE(ds.discipline_mode, 'production') as disciplineMode,
               COALESCE(ds.min_payroll_minutes, 30) as minPayrollMinutes
        FROM staff_shift_assignments ssa
        JOIN drawer_sessions ds ON ds.id = ssa.shift_id
        WHERE ssa.staff_id = ?
          AND COALESCE(ssa.released_at, ds.closed_at, datetime('now')) >= ?
          AND COALESCE(ssa.assigned_at, ds.opened_at) <= ?
        UNION ALL
        SELECT att.id as assignmentId,
               att.id as shiftId,
               att.checked_in_at as assignedAt,
               att.checked_out_at as releasedAt,
               att.checked_in_at as openedAt,
               att.checked_out_at as closedAt,
               CASE WHEN att.checked_out_at IS NULL THEN 'open' ELSE 'closed' END as shiftStatus,
               NULL as cashboxId,
               COALESCE(att.is_test_session, 0) as isTestShift,
               CASE WHEN COALESCE(att.is_test_session, 0) = 1 THEN 'test' ELSE 'attendance_only' END as disciplineMode,
               COALESCE(att.min_payroll_minutes, 30) as minPayrollMinutes
        FROM staff_attendance_sessions att
        WHERE att.staff_id = ?
          AND COALESCE(att.checked_out_at, datetime('now')) >= ?
          AND att.checked_in_at <= ?
      )
      ORDER BY COALESCE(assignedAt, openedAt) ASC
    `).all(input.staffId, period.fromIso, period.toIso, input.staffId, period.fromIso, period.toIso) as Array<{
      assignmentId: string;
      shiftId: string;
      assignedAt: string | null;
      releasedAt: string | null;
      openedAt: string | null;
      closedAt: string | null;
      shiftStatus: string;
      cashboxId: string | null;
      isTestShift: number | null;
      disciplineMode: string | null;
      minPayrollMinutes: number | null;
    }>;

    const dayMinutes = new Map<string, number>();
    const sessions: AttendanceDebugSession[] = [];
    let openShiftCount = 0;
    let testShiftCount = 0;
    let payrollEligibleShiftCount = 0;
    const acceptedIntervals: Array<{ startMs: number; endMs: number; shiftId: string; assignmentId: string }> = [];

    for (const row of rawRows) {
      const sessionIssues: AttendanceIssue[] = [];
      const assignedMs = parseSqlDateMs(row.assignedAt);
      const openedMs = parseSqlDateMs(row.openedAt);
      const releasedMs = parseSqlDateMs(row.releasedAt);
      const closedMs = parseSqlDateMs(row.closedAt);
      const isOpen = row.shiftStatus === 'open' || (!row.releasedAt && !row.closedAt);
      const isTestShift = Number(row.isTestShift ?? 0) === 1 || row.disciplineMode === 'test';
      const minPayrollMinutes = Math.max(1, Number(row.minPayrollMinutes ?? DEFAULT_MIN_PAYROLL_SHIFT_MINUTES));
      if (isOpen) openShiftCount += 1;
      if (isTestShift) testShiftCount += 1;

      if (!Number.isFinite(assignedMs) && !Number.isFinite(openedMs)) {
        pushIssue(sessionIssues, { severity: 'error', code: 'missing_start', message: 'الشيفت بدون وقت بداية صالح.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }
      if (row.releasedAt && !Number.isFinite(releasedMs)) {
        pushIssue(sessionIssues, { severity: 'error', code: 'invalid_assignment_release', message: 'وقت فك ربط الموظف بالشيفت غير صالح.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }
      if (row.closedAt && !Number.isFinite(closedMs)) {
        pushIssue(sessionIssues, { severity: 'error', code: 'invalid_shift_close', message: 'وقت إغلاق الشيفت غير صالح.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }

      const effectiveStartMs = Number.isFinite(assignedMs) ? assignedMs : openedMs;
      let effectiveEndMs = Number.isFinite(releasedMs) ? releasedMs : closedMs;
      if (!Number.isFinite(effectiveEndMs) && isOpen) effectiveEndMs = periodEndForOpenSessionsMs;

      if (Number.isFinite(openedMs) && Number.isFinite(assignedMs) && assignedMs < openedMs) {
        pushIssue(sessionIssues, { severity: 'warning', code: 'assigned_before_open', message: 'ربط الموظف قبل فتح الشيفت؛ تم قص الحساب من وقت فتح الشيفت.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }
      if (Number.isFinite(closedMs) && Number.isFinite(releasedMs) && releasedMs > closedMs) {
        pushIssue(sessionIssues, { severity: 'warning', code: 'released_after_close', message: 'فك الربط بعد إغلاق الشيفت؛ تم قص الحساب عند وقت الإغلاق.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }
      if (isOpen) {
        pushIssue(sessionIssues, { severity: 'info', code: 'open_session_counted_until_now', message: 'الشيفت مفتوح ويتم حسابه حتى الآن أو نهاية الفترة.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }

      const boundedStartMs = Math.max(fromMs, Number.isFinite(openedMs) ? openedMs : -Infinity, effectiveStartMs);
      const hardEndMs = Number.isFinite(closedMs) ? Math.min(effectiveEndMs, closedMs) : effectiveEndMs;
      const boundedEndMs = Math.min(toMs, periodEndForOpenSessionsMs, hardEndMs);
      const invalidDuration = !(Number.isFinite(boundedStartMs) && Number.isFinite(boundedEndMs) && boundedEndMs > boundedStartMs);
      let ignored = invalidDuration;
      let payrollEligible = false;

      if (!ignored) {
        const durationMinutes = (boundedEndMs - boundedStartMs) / 60000;
        if (durationMinutes < 1) {
          pushIssue(sessionIssues, { severity: 'warning', code: 'too_short_session', message: 'جلسة أقل من دقيقة تم تجاهلها عمليًا.', shiftId: row.shiftId, assignmentId: row.assignmentId });
        }
        if (isTestShift && !includeTestShifts) {
          ignored = true;
          pushIssue(sessionIssues, { severity: 'info', code: 'test_shift_excluded', message: 'شيفت Test Mode مستبعد من الحضور والمرتبات النهائية.', shiftId: row.shiftId, assignmentId: row.assignmentId });
        } else if (durationMinutes < minPayrollMinutes && !includeTestShifts) {
          ignored = true;
          pushIssue(sessionIssues, { severity: 'warning', code: 'below_payroll_threshold', message: `مدة الشيفت أقل من حد دخول المرتبات (${minPayrollMinutes} دقيقة) وتم استبعاده من الحساب النهائي.`, shiftId: row.shiftId, assignmentId: row.assignmentId });
        } else {
          payrollEligible = true;
          payrollEligibleShiftCount += 1;
        }
        if (durationMinutes > MAX_REASONABLE_SHIFT_HOURS * 60) {
          pushIssue(sessionIssues, { severity: 'warning', code: 'very_long_session', message: `جلسة أطول من ${MAX_REASONABLE_SHIFT_HOURS} ساعة؛ راجع إغلاق الشيفت.`, shiftId: row.shiftId, assignmentId: row.assignmentId });
        }
        if (!ignored) {
          for (const existing of acceptedIntervals) {
            if (boundedStartMs < existing.endMs && boundedEndMs > existing.startMs) {
              pushIssue(sessionIssues, { severity: 'error', code: 'overlapping_staff_sessions', message: 'يوجد تداخل بين شيفتين لنفس الموظف داخل الفترة.', shiftId: row.shiftId, assignmentId: row.assignmentId });
              break;
            }
          }
          acceptedIntervals.push({ startMs: boundedStartMs, endMs: boundedEndMs, shiftId: row.shiftId, assignmentId: row.assignmentId });

        let cursor = Date.UTC(new Date(boundedStartMs).getUTCFullYear(), new Date(boundedStartMs).getUTCMonth(), new Date(boundedStartMs).getUTCDate());
        const last = Date.UTC(new Date(boundedEndMs - 1).getUTCFullYear(), new Date(boundedEndMs - 1).getUTCMonth(), new Date(boundedEndMs - 1).getUTCDate());
        while (cursor <= last) {
          const sliceStart = Math.max(boundedStartMs, cursor);
          const sliceEnd = Math.min(boundedEndMs, cursor + DAY_MS);
          const sliceMinutes = Math.max(0, (sliceEnd - sliceStart) / 60000);
          if (sliceMinutes > 0) {
            const key = dayKeyFromUtcMs(cursor);
            dayMinutes.set(key, (dayMinutes.get(key) || 0) + sliceMinutes);
          }
          cursor += DAY_MS;
          }
        }
      } else {
        pushIssue(sessionIssues, { severity: 'warning', code: 'outside_period_or_invalid_duration', message: 'الجلسة خارج الفترة أو مدتها غير صالحة ولم تدخل في الحساب.', shiftId: row.shiftId, assignmentId: row.assignmentId });
      }

      sessions.push({
        assignmentId: row.assignmentId,
        shiftId: row.shiftId,
        cashboxId: row.cashboxId,
        shiftStatus: row.shiftStatus,
        assignedAt: row.assignedAt,
        releasedAt: row.releasedAt,
        openedAt: row.openedAt,
        closedAt: row.closedAt,
        effectiveStart: toIsoFromMs(effectiveStartMs),
        effectiveEnd: toIsoFromMs(effectiveEndMs),
        clippedStart: ignored ? null : toIsoFromMs(boundedStartMs),
        clippedEnd: ignored ? null : toIsoFromMs(boundedEndMs),
        minutes: ignored ? 0 : round((boundedEndMs - boundedStartMs) / 60000),
        hours: ignored ? 0 : round((boundedEndMs - boundedStartMs) / 36e5),
        isOpen,
        ignored,
        issues: sessionIssues,
        isTestShift,
        disciplineMode: row.disciplineMode,
        payrollEligible
      });
      issues.push(...sessionIssues);
    }

    const dayBreakdown = Array.from(dayMinutes.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, minutes]) => {
        const payableMinutes = minutes < MIN_MINUTES_FOR_ANY_DAY ? 0 : minutes;
        const dayCredit = Math.min(1, payableMinutes / fullDayMinutes);
        return {
          date,
          minutes: round(minutes),
          hours: round(minutes / MINUTES_PER_HOUR),
          dayCredit: round(dayCredit, 3),
          fullDay: payableMinutes >= minFullDayMinutes
        };
      });

    const workedDayCredits = round(dayBreakdown.reduce((sum, day) => sum + day.dayCredit, 0), 3);
    const fullWorkedDays = dayBreakdown.filter((day) => day.fullDay).length;
    const workedDays = round(workedDayCredits, 3);
    const hoursWorked = round(dayBreakdown.reduce((sum, day) => sum + day.hours, 0));
    const periodDays = calendarDaysInclusive(period.from, period.to);
    const expectedDays = Math.min(workingDaysPerMonth, periodDays);
    const expectedHours = round(expectedDays * workingHoursPerDay);
    const absenceDays = round(Math.max(0, expectedDays - workedDayCredits), 3);
    const missingHours = round(Math.max(0, expectedHours - hoursWorked));
    const overtimeHours = round(Math.max(0, hoursWorked - expectedHours));
    const payableRegularHours = round(Math.min(hoursWorked, expectedHours));

    if (rawRows.length === 0) {
      issues.push({ severity: 'info', code: 'no_shift_sessions', message: 'لا توجد شيفتات مسجلة لهذا الموظف داخل الفترة.' });
    }
    if (hoursWorked > 0 && workedDayCredits === 0) {
      issues.push({ severity: 'warning', code: 'hours_without_day_credit', message: 'يوجد ساعات قليلة لا تكفي لاحتساب يوم عمل.' });
    }

    return {
      period,
      shiftCount: rawRows.length,
      openShiftCount,
      testShiftCount,
      payrollEligibleShiftCount,
      workedDays,
      workedDayCredits,
      fullWorkedDays,
      expectedDays,
      absenceDays,
      hoursWorked,
      expectedHours,
      overtimeHours,
      missingHours,
      payableRegularHours,
      dayBreakdown,
      sessions,
      issues,
      debug: {
        formulaVersion: FORMULA_VERSION + (includeTestShifts ? '-preview-includes-test' : '-payroll-excludes-test'),
        dayCreditPolicy: `dayCredit = min(1, workedMinutes / configuredWorkDayMinutes); test shifts and sessions below ${DEFAULT_MIN_PAYROLL_SHIFT_MINUTES} minutes are excluded unless includeTestShifts=true`,
        minMinutesForAnyDay: MIN_MINUTES_FOR_ANY_DAY,
        minDayCreditRatio: FULL_DAY_RATIO,
        generatedAt: new Date().toISOString()
      }
    };
  }
}
