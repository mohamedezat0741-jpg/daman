import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as QRCode from 'qrcode';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { ShiftEngineService } from './shift-engine.service.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { StaffIntelligenceService } from './staff-intelligence.service.js';
import { AttendanceEngineService, type AttendanceSummary } from './attendance-engine.service.js';
import { FraudDetectionService, type FraudSeverity } from './fraud-detection.service.js';
import { WhatsAppService } from './whatsapp.service.js';
import { resolveRuntimeActor, resolveRuntimeActorUserId } from './runtime-actor.service.js';
import { logRuntimeServiceEvent } from './runtime-service-monitor.js';

export type StaffRole = 'sales' | 'cashier' | 'shift_lead' | 'technician' | 'manager' | 'other';
export type StaffStatus = 'active' | 'inactive' | 'suspended';
export type StaffSalaryMode = 'fixed_monthly' | 'days' | 'hours' | 'days_hours';

export type StaffRow = {
  id: string;
  name: string;
  phone: string | null;
  role: StaffRole;
  userId: string | null;
  baseSalary: number;
  salaryMode?: StaffSalaryMode;
  workingDaysPerMonth?: number;
  workingHoursPerDay?: number;
  overtimeMultiplier?: number;
  dailyRate?: number;
  hourlyRate?: number;
  commissionSchemeId: string | null;
  status: StaffStatus;
  createdAt: string;
  updatedAt: string | null;
};

export type StaffPayrollAdjustmentType = 'deduction' | 'fine' | 'bonus' | 'allowance';

export type StaffReportSummary = {
  staff: StaffRow;
  period: { from: string; to: string };
  attendance: { shifts: number; openShifts: number; testShifts: number; payrollEligibleShifts: number; workedDays: number; workedDayCredits: number; fullWorkedDays: number; expectedDays: number; absenceDays: number; hoursWorked: number; expectedHours: number; overtimeHours: number; missingHours: number; payableRegularHours: number; issuesCount: number; criticalIssuesCount: number };
  attendanceDebug: AttendanceSummary;
  sales: { count: number; total: number; averageTicket: number; lastSaleAt: string | null };
  payroll: { baseSalary: number; salaryMode: StaffSalaryMode; workingDaysPerMonth: number; workingHoursPerDay: number; dailyRate: number; hourlyRate: number; earnedByDays: number; earnedByHours: number; overtimeAmount: number; additions: number; deductions: number; attendancePenalty: number; grossAttendanceAmount: number; netEstimated: number };
  adjustments: Array<{ id: string; type: StaffPayrollAdjustmentType; amount: number; reason: string; effectiveDate: string; createdAt: string }>;
};

const STAFF_ROLES = new Set<StaffRole>(['sales', 'cashier', 'shift_lead', 'technician', 'manager', 'other']);
const STAFF_STATUSES = new Set<StaffStatus>(['active', 'inactive', 'suspended']);
const STAFF_SALARY_MODES = new Set<StaffSalaryMode>(['fixed_monthly', 'days', 'hours', 'days_hours']);

function asRole(value: unknown): StaffRole {
  const role = String(value ?? 'sales').trim() as StaffRole;
  if (!STAFF_ROLES.has(role)) throw new Error('دور الموظف غير صالح');
  return role;
}

function asStatus(value: unknown): StaffStatus {
  const status = String(value ?? 'active').trim() as StaffStatus;
  if (!STAFF_STATUSES.has(status)) throw new Error('حالة الموظف غير صالحة');
  return status;
}

function normalizeMoney(value: unknown, fieldName: string) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount < 0) throw new Error(`${fieldName} غير صالح`);
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function normalizePositive(value: unknown, fallback: number, fieldName: string) {
  const amount = Number(value ?? fallback);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`${fieldName} غير صالح`);
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function asSalaryMode(value: unknown): StaffSalaryMode {
  const mode = String(value ?? 'days_hours').trim() as StaffSalaryMode;
  if (!STAFF_SALARY_MODES.has(mode)) throw new Error('طريقة حساب المرتب غير صالحة');
  return mode;
}

function dateKeyFromIso(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

function parseDateMs(value: unknown) {
  if (!value) return NaN;
  const raw = String(value);
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z';
  return new Date(normalized).getTime();
}

function normalizePeriod(fromInput?: string, toInput?: string) {
  const today = new Date();
  const defaultFrom = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  let from = String(fromInput || defaultFrom).slice(0, 10);
  let to = String(toInput || today.toISOString().slice(0, 10)).slice(0, 10);
  if (new Date(`${from}T00:00:00.000Z`).getTime() > new Date(`${to}T00:00:00.000Z`).getTime()) {
    const tmp = from; from = to; to = tmp;
  }
  return { from, to, fromIso: `${from}T00:00:00.000Z`, toIso: `${to}T23:59:59.999Z` };
}

function calendarDaysInclusive(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

function addWorkedDateKeys(keys: Set<string>, startMs: number, endMs: number) {
  const dayMs = 86400000;
  let cursor = Date.UTC(new Date(startMs).getUTCFullYear(), new Date(startMs).getUTCMonth(), new Date(startMs).getUTCDate());
  const last = Date.UTC(new Date(endMs - 1).getUTCFullYear(), new Date(endMs - 1).getUTCMonth(), new Date(endMs - 1).getUTCDate());
  while (cursor <= last) {
    const sliceStart = Math.max(startMs, cursor);
    const sliceEnd = Math.min(endMs, cursor + dayMs);
    if (sliceEnd > sliceStart) keys.add(new Date(cursor).toISOString().slice(0, 10));
    cursor += dayMs;
  }
}

const PAYROLL_FORMULA_VERSION = 'staff-payroll-v8.4-attendance-shift-v1';

function roundMoney(value: unknown) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}


type AttendanceSource = 'manual' | 'qr_pin' | 'biometric';
type AttendanceDirection = 'IN' | 'OUT';
type AttendanceUnifiedAction = 'CHECK_IN' | 'CHECK_OUT' | 'AUTO';
type AttendanceUnifiedStatus = 'ABSENT' | 'ATTENDANCE_OPEN' | 'SHIFT_OPEN' | 'BLOCKED' | 'PENDING_APPROVAL';
type AttendanceEnforcementAction = 'allow' | 'review' | 'approval_required' | 'block';
type AttendanceFraudFlag = { severity: 'info' | 'warning' | 'critical'; code: string; message: string; riskScore: number; enforcementAction: AttendanceEnforcementAction };
type AttendanceEnforcementDecision = { action: AttendanceEnforcementAction; riskScore: number; blocked: boolean; reason: string | null; flags: AttendanceFraudFlag[]; decisionId?: string };
type AttendanceState = {
  staffId: string;
  status: AttendanceUnifiedStatus;
  checkedIn: boolean;
  sessionId: string | null;
  startedAt: string | null;
  mode: string;
};
type AttendanceActionResult = {
  idempotent?: boolean;
  action: 'CHECK_IN' | 'CHECK_OUT';
  before: AttendanceState;
  after: AttendanceState;
  status?: AttendanceUnifiedStatus;
  result?: unknown;
};

function hashPin(pin: string) {
  return crypto.createHash('sha256').update('daman-attendance-pin:' + pin).digest('hex');
}

function randomDigits(length = 4) {
  let out = '';
  while (out.length < length) out += String(Math.floor(Math.random() * 10));
  return out;
}


function makeAttendanceCardToken(input: { cardId: string; staffId: string; version: number; issuedAt: string }) {
  const payload = Buffer.from(JSON.stringify({ type: 'DAMAN_ATT_CARD', ...input }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', 'daman-pos-attendance-card-v1').update(payload).digest('base64url');
  return 'DAMAN-CARD.' + payload + '.' + sig;
}

function parseAttendanceCardToken(token: string): { type: 'DAMAN_ATT_CARD'; cardId: string; staffId: string; version?: number; issuedAt?: string } | null {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'DAMAN-CARD') return null;
  const expected = crypto.createHmac('sha256', 'daman-pos-attendance-card-v1').update(parts[1]).digest('base64url');
  try { if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[2]))) return null; } catch { return null; }
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { type?: string; cardId?: unknown; staffId?: unknown; version?: unknown; issuedAt?: unknown };
  if (payload.type !== 'DAMAN_ATT_CARD' || typeof payload.cardId !== 'string' || typeof payload.staffId !== 'string' || !payload.cardId.trim() || !payload.staffId.trim()) return null;
  return {
    type: 'DAMAN_ATT_CARD',
    cardId: payload.cardId,
    staffId: payload.staffId,
    version: typeof payload.version === 'number' ? payload.version : undefined,
    issuedAt: typeof payload.issuedAt === 'string' ? payload.issuedAt : undefined,
  };
}

function tokenHash(token: string) {
  return crypto.createHash('sha256').update('daman-att-card:' + token).digest('hex');
}

function normalizePhoneForWhatsapp(phone?: string | null) {
  return String(phone || '').replace(/[^0-9+]/g, '').trim();
}

function readAppSettingJson<T extends Record<string, unknown>>(key: string): T | null {
  const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = ? LIMIT 1`).get(key) as { valueJson?: string } | undefined;
  if (!row?.valueJson) return null;
  try { return JSON.parse(row.valueJson) as T; } catch { return null; }
}

function normalizeScannerDeviceKey(value?: string | null) {
  return String(value || '').trim().toLowerCase().slice(0, 120);
}

function normalizeScannerLabel(value?: string | null) {
  return String(value || '').trim().slice(0, 120);
}

function normalizeScannerMetadata(value?: Record<string, unknown> | null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const next: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!key.trim() || raw == null) continue;
    if (typeof raw === 'string') next[key] = raw.slice(0, 500);
    else if (typeof raw === 'number' || typeof raw === 'boolean') next[key] = raw;
  }
  return Object.keys(next).length ? next : null;
}

function normalizeAttendanceDirection(value: unknown): AttendanceDirection {
  const direction = String(value ?? '').trim().toUpperCase();
  if (direction !== 'IN' && direction !== 'OUT') throw new Error('اتجاه الحضور غير صالح');
  return direction as AttendanceDirection;
}

function parseIsoOrNow(value: unknown) {
  if (!value) return new Date().toISOString();
  const ms = parseDateMs(value);
  if (!Number.isFinite(ms)) throw new Error('وقت الحضور غير صالح');
  return new Date(ms).toISOString();
}


function csvEscape(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function ensureGeneratedDir() {
  const dir = path.join(os.tmpdir(), 'daman-pos-generated');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeGeneratedTextFile(input: { title: string; fileName: string; content: string }) {
  const filePath = path.join(ensureGeneratedDir(), `${Date.now()}-${input.fileName}`);
  fs.writeFileSync(filePath, input.content, 'utf8');
  return { title: input.title, fileName: input.fileName, filePath };
}

function safeFilePart(value: unknown) {
  return String(value ?? 'file').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80) || 'file';
}

async function writeAttendanceQrPng(input: { cardId: string; qrToken: string }) {
  const fileName = `attendance-card-${safeFilePart(input.cardId)}.png`;
  const filePath = path.join(ensureGeneratedDir(), `${Date.now()}-${fileName}`);
  await QRCode.toFile(filePath, input.qrToken, { type: 'png', errorCorrectionLevel: 'M', margin: 2, width: 720 });
  return { title: 'كارت حضور الموظف QR', fileName, filePath };
}

async function buildAttendanceQrDataUrl(qrToken: string) {
  return QRCode.toDataURL(qrToken, { errorCorrectionLevel: 'M', margin: 2, width: 320 });
}

export class StaffService {
  private readonly shiftEngineService: ShiftEngineService;
  private readonly cashboxRepo: CashboxRepository;
  private readonly staffIntelligenceService: StaffIntelligenceService;
  private readonly attendanceEngineService: AttendanceEngineService;

  constructor(
    private readonly auditService = new AuditService(),
    private readonly fraudDetectionService = new FraudDetectionService(),
    private readonly whatsAppService: WhatsAppService | null = null
  ) {
    this.shiftEngineService = new ShiftEngineService(this.auditService);
    this.cashboxRepo = new CashboxRepository();
    this.staffIntelligenceService = new StaffIntelligenceService(this.auditService);
    this.attendanceEngineService = new AttendanceEngineService();
  }


  private getLockedPayrollPeriodsForStaff(staffId: string) {
    return db.prepare(`
      SELECT r.id, r.period_start as periodStart, r.period_end as periodEnd, r.status, COALESCE(r.payment_status, 'unpaid') as paymentStatus
      FROM staff_payroll_items i
      JOIN staff_payroll_runs r ON r.id = i.run_id
      WHERE i.staff_id = ?
        AND (r.status IN ('approved', 'paid') OR COALESCE(r.payment_status, 'unpaid') IN ('partial', 'paid'))
      ORDER BY r.period_start DESC
    `).all(staffId) as Array<{ id: string; periodStart: string; periodEnd: string; status: string; paymentStatus: string }>;
  }

  private assertStaffFinancialMutationAllowed(staffId: string, effectiveDate?: string) {
    const lockedPeriods = this.getLockedPayrollPeriodsForStaff(staffId);
    if (!lockedPeriods.length) return;
    if (effectiveDate) {
      const locked = lockedPeriods.find((period) => period.periodStart <= effectiveDate && effectiveDate <= period.periodEnd);
      if (!locked) return;
      throw new Error(`لا يمكن تعديل حركة مالية بتاريخ داخل مسيرة مرتبات مقفلة (${locked.periodStart} - ${locked.periodEnd})`);
    }
    const latest = lockedPeriods[0];
    throw new Error(`لا يمكن تعديل إعدادات مرتب موظف داخل مسيرات مقفلة. آخر قفل: ${latest.periodStart} - ${latest.periodEnd}`);
  }

  private buildPayrollRunSnapshot(runId: string) {
    const run = db.prepare(`
      SELECT id, period_start as periodStart, period_end as periodEnd, status,
             staff_count as staffCount, gross_total as grossTotal, additions_total as additionsTotal,
             deductions_total as deductionsTotal, net_total as netTotal, COALESCE(payment_amount, 0) as paymentAmount,
             COALESCE(payment_status, 'unpaid') as paymentStatus, COALESCE(outstanding_amount, net_total - COALESCE(payment_amount, 0)) as outstandingAmount,
             created_by as createdBy, created_at as createdAt, approved_by as approvedBy, approved_at as approvedAt
      FROM staff_payroll_runs WHERE id = ? LIMIT 1
    `).get(runId) as any;
    const items = db.prepare(`
      SELECT id, staff_id as staffId, staff_name as staffName, salary_mode as salaryMode,
             base_salary as baseSalary, daily_rate as dailyRate, hourly_rate as hourlyRate,
             worked_days as workedDays, expected_days as expectedDays, absence_days as absenceDays,
             hours_worked as hoursWorked, expected_hours as expectedHours, overtime_hours as overtimeHours,
             base_amount as baseAmount, overtime_amount as overtimeAmount, additions, deductions,
             attendance_penalty as attendancePenalty, gross_amount as grossAmount, net_salary as netSalary,
             snapshot_json as sourceSnapshotJson, COALESCE(formula_version, ?) as formulaVersion
      FROM staff_payroll_items WHERE run_id = ? ORDER BY staff_name ASC
    `).all(PAYROLL_FORMULA_VERSION, runId) as any[];
    return { formulaVersion: PAYROLL_FORMULA_VERSION, lockedAt: new Date().toISOString(), run, items };
  }

  private rowToStaff(row: any): StaffRow {
    return {
      id: row.id,
      name: row.name,
      phone: row.phone ?? null,
      role: row.role,
      userId: row.userId ?? null,
      baseSalary: Number(row.baseSalary ?? 0),
      salaryMode: row.salaryMode ?? 'days_hours',
      workingDaysPerMonth: Number(row.workingDaysPerMonth ?? 26),
      workingHoursPerDay: Number(row.workingHoursPerDay ?? 8),
      overtimeMultiplier: Number(row.overtimeMultiplier ?? 1.25),
      dailyRate: Number(row.dailyRate ?? 0),
      hourlyRate: Number(row.hourlyRate ?? 0),
      commissionSchemeId: row.commissionSchemeId ?? null,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt ?? null
    };
  }

  getStaff(staffId: string, options: { requireActive?: boolean } = {}) {
    const row = db.prepare(`
      SELECT s.id, s.name, s.phone, s.role, s.user_id as userId, s.base_salary as baseSalary,
             cfg.salary_mode as salaryMode, cfg.working_days_per_month as workingDaysPerMonth, cfg.working_hours_per_day as workingHoursPerDay, cfg.overtime_multiplier as overtimeMultiplier,
             ROUND(COALESCE(cfg.base_salary, s.base_salary, 0) / COALESCE(NULLIF(cfg.working_days_per_month, 0), 26), 2) as dailyRate,
             ROUND((COALESCE(cfg.base_salary, s.base_salary, 0) / COALESCE(NULLIF(cfg.working_days_per_month, 0), 26)) / COALESCE(NULLIF(cfg.working_hours_per_day, 0), 8), 2) as hourlyRate,
             s.commission_scheme_id as commissionSchemeId, s.status, s.created_at as createdAt, s.updated_at as updatedAt
      FROM staff s
      LEFT JOIN staff_salary_configs cfg ON cfg.staff_id = s.id
      WHERE s.id = ?
      LIMIT 1
    `).get(staffId) as any;
    if (!row) throw new Error('الموظف غير موجود');
    const staff = this.rowToStaff(row);
    if (options.requireActive && staff.status !== 'active') throw new Error('الموظف غير نشط ولا يجوز ربطه بعملية تشغيل');
    return staff;
  }

  listStaff() {
    // V8.7.4: this read model is now the single attendance surface used by Staff Cards,
    // Attendance Desk, QR/PIN, Scanner and Live Control. Do not let the UI infer attendance
    // from flags or last events; only the current open session/shift decides the status.
    return db.prepare(`
      WITH open_attendance AS (
        SELECT * FROM (
          SELECT a.*, ROW_NUMBER() OVER (PARTITION BY a.staff_id ORDER BY a.checked_in_at DESC, a.created_at DESC) as rn
          FROM staff_attendance_sessions a
          WHERE a.checked_out_at IS NULL
        ) WHERE rn = 1
      ),
      open_shift AS (
        SELECT * FROM (
          SELECT ssa.staff_id, ssa.shift_id, ds.opened_at, ds.is_test_shift, ds.discipline_mode,
                 ROW_NUMBER() OVER (PARTITION BY ssa.staff_id ORDER BY ds.opened_at DESC) as rn
          FROM staff_shift_assignments ssa
          JOIN drawer_sessions ds ON ds.id = ssa.shift_id
          WHERE ssa.released_at IS NULL AND ds.status = 'open'
        ) WHERE rn = 1
      ),
      sales_stats AS (
        SELECT staff_id as staffId,
               COUNT(*) as salesCount,
               COALESCE(SUM(total), 0) as salesTotal,
               MAX(created_at) as lastSaleAt
        FROM sales
        WHERE staff_id IS NOT NULL
          AND status = 'posted'
        GROUP BY staff_id
      ),
      today_sales_stats AS (
        SELECT staff_id as staffId,
               COUNT(*) as todaySalesCount,
               COALESCE(SUM(total), 0) as todaySalesTotal
        FROM sales
        WHERE staff_id IS NOT NULL
          AND status = 'posted'
          AND date(created_at) = date('now', 'localtime')
        GROUP BY staff_id
      )
      SELECT s.id, s.name, s.phone, s.role, s.user_id as userId, s.base_salary as baseSalary,
             cfg.salary_mode as salaryMode, cfg.working_days_per_month as workingDaysPerMonth, cfg.working_hours_per_day as workingHoursPerDay, cfg.overtime_multiplier as overtimeMultiplier,
             ROUND(COALESCE(cfg.base_salary, s.base_salary, 0) / COALESCE(NULLIF(cfg.working_days_per_month, 0), 26), 2) as dailyRate,
             ROUND((COALESCE(cfg.base_salary, s.base_salary, 0) / COALESCE(NULLIF(cfg.working_days_per_month, 0), 26)) / COALESCE(NULLIF(cfg.working_hours_per_day, 0), 8), 2) as hourlyRate,
             s.commission_scheme_id as commissionSchemeId, s.status, s.created_at as createdAt, s.updated_at as updatedAt,
             u.username as username,
             cba.cashbox_id as activeCashboxId,
             cb.name as activeCashboxName,
             os.shift_id as activeShiftId,
             att.id as activeAttendanceOnlyId,
             att.checked_in_at as activeAttendanceOnlyStartedAt,
             COALESCE(att.is_test_session, 0) as activeAttendanceOnlyIsTest,
             os.opened_at as activeShiftOpenedAt,
             COALESCE(os.is_test_shift, 0) as activeShiftIsTest,
             COALESCE(os.discipline_mode, 'production') as activeShiftMode,
             CASE WHEN os.shift_id IS NOT NULL THEN CAST((julianday('now') - julianday(os.opened_at)) * 24 * 60 AS INTEGER) ELSE 0 END as activeShiftMinutes,
             CASE WHEN os.shift_id IS NOT NULL THEN 'SHIFT_OPEN' WHEN att.id IS NOT NULL THEN 'ATTENDANCE_OPEN' ELSE 'ABSENT' END as attendanceStatus,
             COALESCE(os.shift_id, att.id) as currentAttendanceSessionId,
             CASE WHEN os.shift_id IS NOT NULL THEN 'cashbox_shift' WHEN att.id IS NOT NULL THEN 'attendance_only' ELSE 'none' END as currentAttendanceMode,
             COALESCE(ss.salesTotal, 0) as salesTotal,
             COALESCE(ss.salesCount, 0) as salesCount,
             ss.lastSaleAt as lastSaleAt,
             COALESCE(tss.todaySalesTotal, 0) as todaySalesTotal,
             COALESCE(tss.todaySalesCount, 0) as todaySalesCount
      FROM staff s
      LEFT JOIN staff_salary_configs cfg ON cfg.staff_id = s.id
      LEFT JOIN users u ON u.id = s.user_id
      LEFT JOIN staff_cashbox_assignments cba ON cba.staff_id = s.id AND cba.released_at IS NULL
      LEFT JOIN cashboxes cb ON cb.id = cba.cashbox_id
      LEFT JOIN open_shift os ON os.staff_id = s.id
      LEFT JOIN open_attendance att ON att.staff_id = s.id
      LEFT JOIN sales_stats ss ON ss.staffId = s.id
      LEFT JOIN today_sales_stats tss ON tss.staffId = s.id
      ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'suspended' THEN 1 ELSE 2 END, s.name ASC
    `).all();
  }

  createStaff(input: {
    name?: string;
    fullName?: string;
    phone?: string | null;
    role?: StaffRole;
    userId?: string | null;
    baseSalary?: number;
    commissionSchemeId?: string | null;
    salaryMode?: StaffSalaryMode;
    workingDaysPerMonth?: number;
    workingHoursPerDay?: number;
    status?: StaffStatus;
    actorUserId: string;
  }) {
    const name = String(input.name ?? input.fullName ?? '').trim();
    if (!name) throw new Error('اسم الموظف مطلوب');
    const role = asRole(input.role ?? 'sales');
    const status = asStatus(input.status ?? 'active');
    const baseSalary = normalizeMoney(input.baseSalary ?? 0, 'الراتب الأساسي');
    const now = new Date().toISOString();
    return withTransaction(() => {
      const staffId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO staff (id, name, phone, role, user_id, base_salary, commission_scheme_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        staffId,
        name,
        input.phone?.trim() || null,
        role,
        input.userId || null,
        baseSalary,
        input.commissionSchemeId || null,
        status,
        now
      );
      const salaryMode = asSalaryMode(input.salaryMode ?? 'days_hours');
      const workingDaysPerMonth = Math.min(31, Math.max(1, Math.round(normalizePositive(input.workingDaysPerMonth ?? 26, 26, 'أيام العمل الشهرية'))));
      const workingHoursPerDay = normalizePositive(input.workingHoursPerDay ?? 8, 8, 'ساعات العمل اليومية');
      db.prepare(`
        INSERT OR REPLACE INTO staff_salary_configs (staff_id, salary_mode, base_salary, working_days_per_month, working_hours_per_day, overtime_multiplier, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, 1.25, ?, ?)
      `).run(staffId, salaryMode, baseSalary, workingDaysPerMonth, workingHoursPerDay, input.actorUserId, now);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'staff.created',
        moduleKey: 'sales_staff',
        entityType: 'staff',
        entityId: staffId,
        metadata: { name, role, userId: input.userId ?? null, baseSalary, commissionSchemeId: input.commissionSchemeId ?? null, status },
        createdAt: now
      });
      return { staffId, createdAt: now };
    });
  }

  updateStaff(input: {
    staffId: string;
    name?: string;
    phone?: string | null;
    role?: StaffRole;
    userId?: string | null;
    baseSalary?: number;
    commissionSchemeId?: string | null;
    salaryMode?: StaffSalaryMode;
    workingDaysPerMonth?: number;
    workingHoursPerDay?: number;
    status?: StaffStatus;
    actorUserId: string;
  }) {
    const before = this.getStaff(input.staffId);
    const next = {
      name: input.name === undefined ? before.name : String(input.name).trim(),
      phone: input.phone === undefined ? before.phone : input.phone?.trim() || null,
      role: input.role === undefined ? before.role : asRole(input.role),
      userId: input.userId === undefined ? before.userId : input.userId || null,
      baseSalary: input.baseSalary === undefined ? before.baseSalary : normalizeMoney(input.baseSalary, 'الراتب الأساسي'),
      commissionSchemeId: input.commissionSchemeId === undefined ? before.commissionSchemeId : input.commissionSchemeId || null,
      salaryMode: input.salaryMode === undefined ? (before.salaryMode ?? 'days_hours') : asSalaryMode(input.salaryMode),
      workingDaysPerMonth: input.workingDaysPerMonth === undefined ? (before.workingDaysPerMonth ?? 26) : Math.min(31, Math.max(1, Math.round(normalizePositive(input.workingDaysPerMonth, 26, 'أيام العمل الشهرية')))),
      workingHoursPerDay: input.workingHoursPerDay === undefined ? (before.workingHoursPerDay ?? 8) : normalizePositive(input.workingHoursPerDay, 8, 'ساعات العمل اليومية'),
      status: input.status === undefined ? before.status : asStatus(input.status)
    };
    if (!next.name) throw new Error('اسم الموظف مطلوب');
    const financialChanged = next.baseSalary !== before.baseSalary
      || next.salaryMode !== (before.salaryMode ?? 'days_hours')
      || next.workingDaysPerMonth !== (before.workingDaysPerMonth ?? 26)
      || next.workingHoursPerDay !== (before.workingHoursPerDay ?? 8);
    if (financialChanged) this.assertStaffFinancialMutationAllowed(input.staffId);
    const now = new Date().toISOString();
    return withTransaction(() => {
      db.prepare(`
        UPDATE staff
        SET name = ?, phone = ?, role = ?, user_id = ?, base_salary = ?, commission_scheme_id = ?, status = ?, updated_at = ?
        WHERE id = ?
      `).run(next.name, next.phone, next.role, next.userId, next.baseSalary, next.commissionSchemeId, next.status, now, input.staffId);
      db.prepare(`
        INSERT INTO staff_salary_configs (staff_id, salary_mode, base_salary, working_days_per_month, working_hours_per_day, overtime_multiplier, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, 1.25, ?, ?)
        ON CONFLICT(staff_id) DO UPDATE SET
          salary_mode = excluded.salary_mode,
          base_salary = excluded.base_salary,
          working_days_per_month = excluded.working_days_per_month,
          working_hours_per_day = excluded.working_hours_per_day,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `).run(input.staffId, next.salaryMode, next.baseSalary, next.workingDaysPerMonth, next.workingHoursPerDay, input.actorUserId, now);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'staff.updated',
        moduleKey: 'sales_staff',
        entityType: 'staff',
        entityId: input.staffId,
        before,
        after: next,
        metadata: { changed: true },
        createdAt: now
      });
      return { staffId: input.staffId, updatedAt: now };
    });
  }

  getStaffIntelligence(input: { staffId: string; from?: string; to?: string }) {
    const latest = this.staffIntelligenceService.latestSnapshotForStaff(input.staffId);
    if (latest && (!input.from || latest.periodStart === input.from) && (!input.to || latest.periodEnd === input.to)) return latest;
    return this.staffIntelligenceService.calculateStaff(input);
  }

  generateStaffIntelligenceActions(input: { from?: string; to?: string; actorUserId?: string }) {
    return this.staffIntelligenceService.generateActions(input);
  }

  listStaffIntelligenceActions(input: { staffId?: string; status?: 'active' | 'approved' | 'rejected' | 'resolved' | 'auto_resolved' | 'all'; severity?: 'info' | 'low' | 'medium' | 'high' | 'critical' | 'all' } = {}) {
    return this.staffIntelligenceService.listActions(input);
  }

  resolveStaffIntelligenceAction(input: { actionId: string; status?: 'approved' | 'rejected' | 'resolved'; note?: string | null; actorUserId: string }) {
    return this.staffIntelligenceService.resolveAction(input);
  }

  linkToUser(input: { staffId: string; userId: string | null; actorUserId: string }) {
    return this.updateStaff({ staffId: input.staffId, userId: input.userId, actorUserId: input.actorUserId });
  }


  getStaffReport(input: { staffId: string; from?: string; to?: string; includeTestShifts?: boolean }): StaffReportSummary {
    const staff = this.getStaff(input.staffId);
    const { from, to, fromIso, toIso } = normalizePeriod(input.from, input.to);

    const workingDaysPerMonth = Math.min(31, Math.max(1, Number(staff.workingDaysPerMonth || 26)));
    const workingHoursPerDay = Math.max(1, Number(staff.workingHoursPerDay || 8));
    const salaryMode = (staff.salaryMode || 'days_hours') as StaffSalaryMode;
    const dailyRate = Math.round((staff.baseSalary / workingDaysPerMonth) * 100) / 100;
    const hourlyRate = Math.round((dailyRate / workingHoursPerDay) * 100) / 100;

    const attendanceSummary = this.attendanceEngineService.getStaffAttendance({
      staffId: staff.id,
      from,
      to,
      workingDaysPerMonth,
      workingHoursPerDay,
      includeTestShifts: input.includeTestShifts ?? true,
      debug: true
    });

    const sales = db.prepare(`
      SELECT COUNT(*) as count,
             COALESCE(SUM(total), 0) as total,
             MAX(created_at) as lastSaleAt
      FROM sales
      WHERE staff_id = ?
        AND status = 'posted'
        AND created_at >= ?
        AND created_at <= ?
    `).get(staff.id, fromIso, toIso) as any;

    const adjustments = db.prepare(`
      SELECT id, adjustment_type as type, amount, reason, effective_date as effectiveDate, created_at as createdAt
      FROM staff_payroll_adjustments
      WHERE staff_id = ?
        AND voided_at IS NULL
        AND effective_date >= ?
        AND effective_date <= ?
      ORDER BY effective_date DESC, created_at DESC
    `).all(staff.id, from, to) as any[];

    const additions = adjustments.filter((item) => item.type === 'bonus' || item.type === 'allowance').reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const manualDeductions = adjustments.filter((item) => item.type === 'deduction' || item.type === 'fine').reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const hoursWorked = attendanceSummary.hoursWorked;
    const workedDayCredits = attendanceSummary.workedDayCredits;
    const expectedDays = attendanceSummary.expectedDays;
    const expectedHours = attendanceSummary.expectedHours;
    const absenceDays = attendanceSummary.absenceDays;
    const overtimeHours = attendanceSummary.overtimeHours;

    const earnedByDays = Math.round((workedDayCredits * dailyRate) * 100) / 100;
    const earnedByHours = Math.round((attendanceSummary.payableRegularHours * hourlyRate) * 100) / 100;
    const overtimeAmount = Math.round((overtimeHours * hourlyRate * Number(staff.overtimeMultiplier || 1.25)) * 100) / 100;
    const attendancePenalty = Math.round((absenceDays * dailyRate) * 100) / 100;
    const grossAttendanceAmount = salaryMode === 'fixed_monthly'
      ? staff.baseSalary
      : salaryMode === 'days'
        ? earnedByDays
        : salaryMode === 'hours'
          ? earnedByHours
          : Math.max(earnedByDays, earnedByHours);
    const totalSales = Number(sales?.total || 0);
    const salesCount = Number(sales?.count || 0);
    const deductions = Math.round((manualDeductions + (salaryMode === 'fixed_monthly' ? attendancePenalty : 0)) * 100) / 100;
    const criticalIssuesCount = attendanceSummary.issues.filter((issue) => issue.severity === 'error').length;

    return {
      staff,
      period: { from, to },
      attendance: {
        shifts: attendanceSummary.shiftCount,
        openShifts: attendanceSummary.openShiftCount,
        testShifts: attendanceSummary.testShiftCount,
        payrollEligibleShifts: attendanceSummary.payrollEligibleShiftCount,
        workedDays: attendanceSummary.workedDays,
        workedDayCredits,
        fullWorkedDays: attendanceSummary.fullWorkedDays,
        expectedDays,
        absenceDays,
        hoursWorked,
        expectedHours,
        overtimeHours,
        missingHours: attendanceSummary.missingHours,
        payableRegularHours: attendanceSummary.payableRegularHours,
        issuesCount: attendanceSummary.issues.length,
        criticalIssuesCount
      },
      attendanceDebug: attendanceSummary,
      sales: { count: salesCount, total: Math.round(totalSales * 100) / 100, averageTicket: salesCount ? Math.round((totalSales / salesCount) * 100) / 100 : 0, lastSaleAt: sales?.lastSaleAt ?? null },
      payroll: { baseSalary: staff.baseSalary, salaryMode, workingDaysPerMonth, workingHoursPerDay, dailyRate, hourlyRate, earnedByDays, earnedByHours, overtimeAmount, additions: Math.round(additions * 100) / 100, deductions, attendancePenalty, grossAttendanceAmount: Math.round(grossAttendanceAmount * 100) / 100, netEstimated: Math.round((grossAttendanceAmount + overtimeAmount + additions - deductions) * 100) / 100 },
      adjustments: adjustments.map((item) => ({ id: item.id, type: item.type, amount: Number(item.amount || 0), reason: item.reason, effectiveDate: item.effectiveDate, createdAt: item.createdAt }))
    };
  }


  addPayrollAdjustment(input: { staffId: string; type?: StaffPayrollAdjustmentType; amount?: number; reason?: string; effectiveDate?: string; actorUserId: string }) {
    const staff = this.getStaff(input.staffId);
    const type = String(input.type || 'deduction') as StaffPayrollAdjustmentType;
    if (!['deduction', 'fine', 'bonus', 'allowance'].includes(type)) throw new Error('نوع الخصم أو الإضافة غير صالح');
    const amount = normalizeMoney(input.amount ?? 0, 'قيمة الحركة');
    if (amount <= 0) throw new Error('قيمة الحركة لازم تكون أكبر من صفر');
    const reason = String(input.reason || '').trim();
    if (reason.length < 3) throw new Error('سبب الخصم أو الغرامة مطلوب وواضح');
    const effectiveDate = String(input.effectiveDate || new Date().toISOString().slice(0, 10));
    this.assertStaffFinancialMutationAllowed(staff.id, effectiveDate);
    const now = new Date().toISOString();
    return withTransaction(() => {
      const adjustmentId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO staff_payroll_adjustments (id, staff_id, adjustment_type, amount, reason, effective_date, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(adjustmentId, staff.id, type, amount, reason, effectiveDate, input.actorUserId, now);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'staff.payroll_adjustment.created',
        moduleKey: 'sales_staff',
        entityType: 'staff_payroll_adjustment',
        entityId: adjustmentId,
        metadata: { staffId: staff.id, staffName: staff.name, type, amount, reason, effectiveDate },
        createdAt: now
      });
      return { adjustmentId, createdAt: now };
    });
  }


  listPayrollRuns() {
    const runs = db.prepare(`
      SELECT id, period_start as periodStart, period_end as periodEnd, status,
             staff_count as staffCount, gross_total as grossTotal, additions_total as additionsTotal,
             deductions_total as deductionsTotal, net_total as netTotal, notes,
             created_by as createdBy, created_at as createdAt, approved_by as approvedBy,
             approved_at as approvedAt, paid_by as paidBy, paid_at as paidAt, payment_ref as paymentRef, payment_cashbox_id as paymentCashboxId, payment_amount as paymentAmount, paid_transaction_id as paidTransactionId, COALESCE(payment_status, 'unpaid') as paymentStatus, COALESCE(outstanding_amount, net_total - COALESCE(payment_amount, 0)) as outstandingAmount, locked_at as lockedAt, formula_version as formulaVersion, COALESCE(run_type, 'regular') as runType, correction_of_run_id as correctionOfRunId, correction_reason as correctionReason
      FROM staff_payroll_runs
      ORDER BY created_at DESC
      LIMIT 50
    `).all() as any[];
    return { runs };
  }

  getPayrollRun(input: { runId: string }) {
    const run = db.prepare(`
      SELECT id, period_start as periodStart, period_end as periodEnd, status,
             staff_count as staffCount, gross_total as grossTotal, additions_total as additionsTotal,
             deductions_total as deductionsTotal, net_total as netTotal, notes,
             created_by as createdBy, created_at as createdAt, approved_by as approvedBy,
             approved_at as approvedAt, paid_by as paidBy, paid_at as paidAt, payment_ref as paymentRef, payment_cashbox_id as paymentCashboxId, payment_amount as paymentAmount, paid_transaction_id as paidTransactionId, COALESCE(payment_status, 'unpaid') as paymentStatus, COALESCE(outstanding_amount, net_total - COALESCE(payment_amount, 0)) as outstandingAmount, locked_at as lockedAt, formula_version as formulaVersion, COALESCE(run_type, 'regular') as runType, correction_of_run_id as correctionOfRunId, correction_reason as correctionReason
      FROM staff_payroll_runs WHERE id = ? LIMIT 1
    `).get(input.runId) as any;
    if (!run) throw new Error('مسيرة المرتبات غير موجودة');
    const items = db.prepare(`
      SELECT id, run_id as runId, staff_id as staffId, staff_name as staffName, salary_mode as salaryMode,
             base_salary as baseSalary, daily_rate as dailyRate, hourly_rate as hourlyRate,
             worked_days as workedDays, expected_days as expectedDays, absence_days as absenceDays,
             hours_worked as hoursWorked, expected_hours as expectedHours, overtime_hours as overtimeHours,
             base_amount as baseAmount, overtime_amount as overtimeAmount, additions, deductions,
             attendance_penalty as attendancePenalty, gross_amount as grossAmount, net_salary as netSalary,
             snapshot_json as snapshotJson, created_at as createdAt
      FROM staff_payroll_items WHERE run_id = ? ORDER BY staff_name ASC
    `).all(input.runId) as any[];
    const payments = db.prepare(`
      SELECT id, run_id as runId, cashbox_id as cashboxId, transaction_id as transactionId,
             amount, payment_ref as paymentRef, paid_by as paidBy, paid_at as paidAt, actor_staff_id as actorStaffId,
             snapshot_json as snapshotJson
      FROM staff_payroll_payment_events
      WHERE run_id = ?
      ORDER BY paid_at DESC
    `).all(input.runId) as any[];
    return { run, items, payments };
  }

  createPayrollRun(input: { from?: string; to?: string; staffIds?: string[]; notes?: string | null; actorUserId: string }) {
    const { from, to } = normalizePeriod(input.from, input.to);
    const staffIds = Array.isArray(input.staffIds) && input.staffIds.length ? input.staffIds.map(String).filter(Boolean) : (db.prepare(`SELECT id FROM staff WHERE status = 'active' ORDER BY name ASC`).all() as Array<{ id: string }>).map((row) => row.id);
    if (!staffIds.length) throw new Error('لا يوجد موظفين نشطين لإنشاء مسيرة المرتبات');
    const now = new Date().toISOString();
    const runId = crypto.randomUUID();
    return withTransaction(() => {
      db.prepare(`INSERT INTO staff_payroll_runs (id, period_start, period_end, status, notes, created_by, created_at) VALUES (?, ?, ?, 'draft', ?, ?, ?)`).run(runId, from, to, input.notes || null, input.actorUserId, now);
      let grossTotal = 0, additionsTotal = 0, deductionsTotal = 0, netTotal = 0, staffCount = 0;
      for (const staffId of staffIds) {
        const report = this.getStaffReport({ staffId, from, to, includeTestShifts: false });
        const baseAmount = Math.round(Number(report.payroll.grossAttendanceAmount || 0) * 100) / 100;
        const overtimeAmount = Math.round(Number(report.payroll.overtimeAmount || 0) * 100) / 100;
        const additions = Math.round(Number(report.payroll.additions || 0) * 100) / 100;
        const deductions = Math.round(Number(report.payroll.deductions || 0) * 100) / 100;
        const attendancePenalty = Math.round(Number(report.payroll.attendancePenalty || 0) * 100) / 100;
        const grossAmount = Math.round((baseAmount + overtimeAmount + additions) * 100) / 100;
        const netSalary = Math.round(Number(report.payroll.netEstimated || 0) * 100) / 100;
        db.prepare(`INSERT INTO staff_payroll_items (id, run_id, staff_id, staff_name, salary_mode, base_salary, daily_rate, hourly_rate, worked_days, expected_days, absence_days, hours_worked, expected_hours, overtime_hours, base_amount, overtime_amount, additions, deductions, attendance_penalty, gross_amount, net_salary, snapshot_json, formula_version, locked_snapshot_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(crypto.randomUUID(), runId, report.staff.id, report.staff.name, report.payroll.salaryMode, report.payroll.baseSalary, report.payroll.dailyRate, report.payroll.hourlyRate, report.attendance.workedDays, report.attendance.expectedDays, report.attendance.absenceDays, report.attendance.hoursWorked, report.attendance.expectedHours, report.attendance.overtimeHours, baseAmount, overtimeAmount, additions, deductions, attendancePenalty, grossAmount, netSalary, JSON.stringify({ ...report, formulaVersion: PAYROLL_FORMULA_VERSION }), PAYROLL_FORMULA_VERSION, null, now);
        grossTotal += grossAmount; additionsTotal += additions; deductionsTotal += deductions; netTotal += netSalary; staffCount += 1;
      }
      db.prepare(`UPDATE staff_payroll_runs SET staff_count = ?, gross_total = ?, additions_total = ?, deductions_total = ?, net_total = ?, outstanding_amount = ?, payment_status = 'unpaid', formula_version = ? WHERE id = ?`).run(staffCount, Math.round(grossTotal * 100) / 100, Math.round(additionsTotal * 100) / 100, Math.round(deductionsTotal * 100) / 100, Math.round(netTotal * 100) / 100, Math.round(netTotal * 100) / 100, PAYROLL_FORMULA_VERSION, runId);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.payroll_run.created', moduleKey: 'sales_staff', entityType: 'staff_payroll_run', entityId: runId, metadata: { from, to, staffCount, grossTotal, additionsTotal, deductionsTotal, netTotal }, createdAt: now });
      return this.getPayrollRun({ runId });
    });
  }

  approvePayrollRun(input: { runId: string; actorUserId: string }) {
    const now = new Date().toISOString();
    return withTransaction(() => {
      const run = db.prepare(`SELECT id, status FROM staff_payroll_runs WHERE id = ?`).get(input.runId) as any;
      if (!run) throw new Error('مسيرة المرتبات غير موجودة');
      if (run.status !== 'draft') throw new Error('لا يمكن اعتماد مسيرة ليست draft');
      const riskyStaff = db.prepare(`
        SELECT DISTINCT s.name as staffName, a.title
        FROM staff_payroll_items i
        JOIN staff_intelligence_actions a ON a.staff_id = i.staff_id AND a.status = 'active'
        JOIN staff s ON s.id = i.staff_id
        WHERE i.run_id = ?
          AND a.enforcement_level IN ('block', 'approval_required')
          AND a.severity IN ('critical', 'high')
        ORDER BY s.name ASC
        LIMIT 5
      `).all(input.runId) as Array<{ staffName: string; title: string }>;
      if (riskyStaff.length) {
        throw new Error(`لا يمكن اعتماد المرتبات قبل حل قرارات الذكاء الحرجة: ${riskyStaff.map((item) => `${item.staffName}: ${item.title}`).join(' | ')}`);
      }
      const snapshot = this.buildPayrollRunSnapshot(input.runId);
      const snapshotJson = JSON.stringify(snapshot);
      db.prepare(`UPDATE staff_payroll_items SET locked_snapshot_json = COALESCE(locked_snapshot_json, snapshot_json), formula_version = COALESCE(formula_version, ?) WHERE run_id = ?`).run(PAYROLL_FORMULA_VERSION, input.runId);
      db.prepare(`UPDATE staff_payroll_runs SET status = 'approved', approved_by = ?, approved_at = ?, locked_at = ?, locked_snapshot_json = ?, outstanding_amount = net_total, payment_status = 'unpaid', formula_version = ? WHERE id = ?`).run(input.actorUserId, now, now, snapshotJson, PAYROLL_FORMULA_VERSION, input.runId);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.payroll_run.approved', moduleKey: 'sales_staff', entityType: 'staff_payroll_run', entityId: input.runId, metadata: { locked: true }, createdAt: now });
      return this.getPayrollRun({ runId: input.runId });
    });
  }

  private resolvePayrollPaymentStaff(cashboxId: string) {
    const row = db.prepare(`
      SELECT sca.staff_id as staffId
      FROM staff_cashbox_assignments sca
      JOIN staff s ON s.id = sca.staff_id
      WHERE sca.cashbox_id = ?
        AND sca.released_at IS NULL
        AND s.status = 'active'
      ORDER BY sca.assigned_at DESC
      LIMIT 1
    `).get(cashboxId) as { staffId: string } | undefined;
    if (!row?.staffId) throw new Error('لا يمكن دفع المرتبات من خزنة غير مسؤولة لموظف شيفت نشط');
    return row.staffId;
  }

  markPayrollRunPaid(input: { runId: string; paymentRef?: string | null; cashboxId?: string | null; amount?: number | null; actorUserId: string }) {
    const now = new Date().toISOString();
    return withTransaction(() => {
      const run = db.prepare(`
        SELECT id, status, net_total as netTotal, COALESCE(payment_amount, 0) as paymentAmount,
               COALESCE(outstanding_amount, net_total - COALESCE(payment_amount, 0)) as outstandingAmount,
               COALESCE(payment_status, 'unpaid') as paymentStatus
        FROM staff_payroll_runs WHERE id = ?
      `).get(input.runId) as any;
      if (!run) throw new Error('مسيرة المرتبات غير موجودة');
      if (run.status !== 'approved') throw new Error('لا يمكن دفع مسيرة قبل الاعتماد أو بعد إغلاقها كمدفوعة بالكامل');

      const netTotal = roundMoney(run.netTotal);
      const alreadyPaid = roundMoney(run.paymentAmount);
      const currentOutstanding = Math.max(0, roundMoney(run.outstandingAmount || (netTotal - alreadyPaid)));
      if (currentOutstanding <= 0) throw new Error('مسيرة المرتبات مدفوعة بالكامل بالفعل');

      const requestedAmount = input.amount === undefined || input.amount === null || input.amount === 0 ? currentOutstanding : roundMoney(input.amount);
      if (requestedAmount <= 0) throw new Error('قيمة الدفع لازم تكون أكبر من صفر');
      if (requestedAmount > currentOutstanding) throw new Error('قيمة الدفع أكبر من المتبقي في مسيرة المرتبات');

      const paymentCashboxId = String(input.cashboxId ?? '').trim();
      if (!paymentCashboxId) throw new Error('اختيار خزنة الدفع مطلوب قبل تسجيل دفع المرتبات');
      const actorStaffId = this.resolvePayrollPaymentStaff(paymentCashboxId);
      const transactionId = crypto.randomUUID();
      const paymentRef = input.paymentRef?.trim() || null;

      this.cashboxRepo.addTransaction({
        transactionId,
        cashboxId: paymentCashboxId,
        direction: 'out',
        amount: requestedAmount,
        refType: 'staff_payroll_run',
        refId: input.runId,
        note: paymentRef || (requestedAmount === currentOutstanding ? 'صرف مسيرة مرتبات' : 'صرف جزئي لمسيرة مرتبات'),
        createdAt: now,
        createdBy: input.actorUserId,
        actorStaffId,
        ledgerEntityType: 'staff_payroll_run',
        ledgerEntityId: input.runId,
        ledgerMetadata: { payrollRunId: input.runId, paymentRef, paymentCashboxId, actorStaffId, paymentAmount: requestedAmount, previousPaid: alreadyPaid, previousOutstanding: currentOutstanding }
      });

      const newPaidAmount = roundMoney(alreadyPaid + requestedAmount);
      const newOutstanding = Math.max(0, roundMoney(netTotal - newPaidAmount));
      const fullyPaid = newOutstanding <= 0.009;
      const paymentStatus = fullyPaid ? 'paid' : 'partial';
      const runStatus = fullyPaid ? 'paid' : 'approved';
      const paymentEventId = crypto.randomUUID();
      const paymentSnapshot = { formulaVersion: PAYROLL_FORMULA_VERSION, runId: input.runId, paidAmount: requestedAmount, totalPaidAfter: newPaidAmount, outstandingAfter: newOutstanding, cashboxId: paymentCashboxId, transactionId, actorStaffId, paymentRef, paidAt: now };

      db.prepare(`
        INSERT INTO staff_payroll_payment_events (id, run_id, cashbox_id, transaction_id, amount, payment_ref, paid_by, paid_at, actor_staff_id, snapshot_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(paymentEventId, input.runId, paymentCashboxId, transactionId, requestedAmount, paymentRef, input.actorUserId, now, actorStaffId, JSON.stringify(paymentSnapshot));

      db.prepare(`
        UPDATE staff_payroll_runs
        SET status = ?, paid_by = CASE WHEN ? = 'paid' THEN ? ELSE paid_by END,
            paid_at = CASE WHEN ? = 'paid' THEN ? ELSE paid_at END,
            payment_ref = COALESCE(?, payment_ref), payment_cashbox_id = ?, payment_method = 'cash',
            payment_amount = ?, outstanding_amount = ?, payment_status = ?,
            paid_transaction_id = CASE WHEN ? = 'paid' THEN ? ELSE paid_transaction_id END
        WHERE id = ?
      `).run(runStatus, paymentStatus, input.actorUserId, paymentStatus, now, paymentRef, paymentCashboxId, newPaidAmount, newOutstanding, paymentStatus, paymentStatus, transactionId, input.runId);

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: fullyPaid ? 'staff.payroll_run.paid' : 'staff.payroll_run.partial_paid',
        moduleKey: 'sales_staff',
        entityType: 'staff_payroll_run',
        entityId: input.runId,
        metadata: { paymentEventId, paymentRef, paymentCashboxId, requestedAmount, newPaidAmount, newOutstanding, transactionId, actorStaffId, paymentStatus },
        createdAt: now
      });
      return this.getPayrollRun({ runId: input.runId });
    });
  }
  exportPayrollRunCsv(input: { runId: string; actorUserId: string }) {
    const details = this.getPayrollRun({ runId: String(input.runId || '') });
    const run = details.run;
    const header = ['run_id','period_start','period_end','status','payment_status','staff_name','salary_mode','base_salary','worked_days','expected_days','absence_days','hours_worked','expected_hours','overtime_hours','gross_amount','additions','deductions','attendance_penalty','net_salary'];
    const rows = details.items.map((item: any) => [run.id, run.periodStart, run.periodEnd, run.status, run.paymentStatus, item.staffName, item.salaryMode, item.baseSalary, item.workedDays, item.expectedDays, item.absenceDays, item.hoursWorked, item.expectedHours, item.overtimeHours, item.grossAmount, item.additions, item.deductions, item.attendancePenalty, item.netSalary]);
    const summary = [[], ['summary','staff_count',run.staffCount,'gross_total',run.grossTotal,'additions_total',run.additionsTotal,'deductions_total',run.deductionsTotal,'net_total',run.netTotal,'paid',run.paymentAmount,'outstanding',run.outstandingAmount], ['payments'], ['paid_at','amount','cashbox_id','transaction_id','payment_ref'], ...details.payments.map((payment: any) => [payment.paidAt, payment.amount, payment.cashboxId, payment.transactionId, payment.paymentRef])];
    const csv = [header, ...rows, ...summary].map((row) => row.map(csvEscape).join(',')).join('\n');
    const file = writeGeneratedTextFile({ title: 'تصدير مسيرة المرتبات CSV', fileName: `payroll-run-${run.id}.csv`, content: '\ufeff' + csv });
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.payroll_run.export_csv', moduleKey: 'sales_staff', entityType: 'staff_payroll_run', entityId: run.id, metadata: { fileName: file.fileName }, createdAt: new Date().toISOString() });
    return file;
  }

  exportPayrollRunHtml(input: { runId: string; actorUserId: string }) {
    const details = this.getPayrollRun({ runId: String(input.runId || '') });
    const run = details.run;
    const esc = (value: unknown) => String(value ?? '').replace(/[&<>\"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' }[ch] || ch));
    const rows = details.items.map((item: any) => `<tr><td>${esc(item.staffName)}</td><td>${esc(item.salaryMode)}</td><td>${esc(item.workedDays)}</td><td>${esc(item.hoursWorked)}</td><td>${esc(item.grossAmount)}</td><td>${esc(item.additions)}</td><td>${esc(item.deductions)}</td><td>${esc(item.attendancePenalty)}</td><td>${esc(item.netSalary)}</td></tr>`).join('');
    const paymentRows = details.payments.map((payment: any) => `<tr><td>${esc(payment.paidAt)}</td><td>${esc(payment.amount)}</td><td>${esc(payment.cashboxId)}</td><td>${esc(payment.transactionId)}</td><td>${esc(payment.paymentRef)}</td></tr>`).join('') || '<tr><td colspan="5">لا توجد دفعات</td></tr>';
    const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>Payroll ${esc(run.id)}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border:1px solid #ddd;padding:8px;text-align:right}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.box{border:1px solid #ddd;border-radius:12px;padding:12px}.muted{color:#666}</style></head><body><h1>مسيرة المرتبات</h1><p class="muted">${esc(run.periodStart)} → ${esc(run.periodEnd)} | ${esc(run.status)} | ${esc(run.paymentStatus)}</p><div class="summary"><div class="box">الموظفون<br><strong>${esc(run.staffCount)}</strong></div><div class="box">الإجمالي<br><strong>${esc(run.grossTotal)}</strong></div><div class="box">الصافي<br><strong>${esc(run.netTotal)}</strong></div><div class="box">المتبقي<br><strong>${esc(run.outstandingAmount)}</strong></div></div><h2>البنود</h2><table><thead><tr><th>الموظف</th><th>النظام</th><th>الأيام</th><th>الساعات</th><th>الإجمالي</th><th>إضافات</th><th>خصومات</th><th>جزاء حضور</th><th>الصافي</th></tr></thead><tbody>${rows}</tbody></table><h2>الدفعات</h2><table><thead><tr><th>التاريخ</th><th>المبلغ</th><th>الخزنة</th><th>الحركة</th><th>المرجع</th></tr></thead><tbody>${paymentRows}</tbody></table></body></html>`;
    const file = writeGeneratedTextFile({ title: 'تصدير مسيرة المرتبات HTML', fileName: `payroll-run-${run.id}.html`, content: html });
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.payroll_run.export_html', moduleKey: 'sales_staff', entityType: 'staff_payroll_run', entityId: run.id, metadata: { fileName: file.fileName }, createdAt: new Date().toISOString() });
    return file;
  }

  createPayrollCorrectionRun(input: { sourceRunId: string; reason?: string | null; actorUserId: string }) {
    const reason = String(input.reason || '').trim();
    if (reason.length < 5) throw new Error('سبب التصحيح مطلوب وواضح');
    const source = this.getPayrollRun({ runId: String(input.sourceRunId || '') });
    if (!['approved', 'paid'].includes(String(source.run.status))) throw new Error('لا يمكن إنشاء تصحيح إلا لمسيرة معتمدة أو مدفوعة');
    const now = new Date().toISOString();
    const runId = crypto.randomUUID();
    return withTransaction(() => {
      db.prepare(`INSERT INTO staff_payroll_runs (id, period_start, period_end, status, notes, created_by, created_at, run_type, correction_of_run_id, correction_reason) VALUES (?, ?, ?, 'draft', ?, ?, ?, 'correction', ?, ?)`).run(runId, source.run.periodStart, source.run.periodEnd, `تصحيح لمسيرة ${source.run.id}: ${reason}`, input.actorUserId, now, source.run.id, reason);
      let grossTotal = 0, additionsTotal = 0, deductionsTotal = 0, netTotal = 0, staffCount = 0;
      for (const oldItem of source.items as any[]) {
        const report = this.getStaffReport({ staffId: oldItem.staffId, from: source.run.periodStart, to: source.run.periodEnd, includeTestShifts: false });
        const newNet = roundMoney(report.payroll.netEstimated);
        const oldNet = roundMoney(oldItem.netSalary);
        const delta = roundMoney(newNet - oldNet);
        if (Math.abs(delta) < 0.01) continue;
        const additions = delta > 0 ? delta : 0;
        const deductions = delta < 0 ? Math.abs(delta) : 0;
        db.prepare(`INSERT INTO staff_payroll_items (id, run_id, staff_id, staff_name, salary_mode, base_salary, daily_rate, hourly_rate, worked_days, expected_days, absence_days, hours_worked, expected_hours, overtime_hours, base_amount, overtime_amount, additions, deductions, attendance_penalty, gross_amount, net_salary, snapshot_json, formula_version, locked_snapshot_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), runId, report.staff.id, `${report.staff.name} - تصحيح`, report.payroll.salaryMode, report.payroll.baseSalary, report.payroll.dailyRate, report.payroll.hourlyRate, report.attendance.workedDays, report.attendance.expectedDays, report.attendance.absenceDays, report.attendance.hoursWorked, report.attendance.expectedHours, report.attendance.overtimeHours, delta, 0, additions, deductions, 0, delta, delta, JSON.stringify({ correctionOfRunId: source.run.id, oldNetSalary: oldNet, newNetSalary: newNet, delta, reason, report, formulaVersion: PAYROLL_FORMULA_VERSION }), PAYROLL_FORMULA_VERSION, null, now);
        grossTotal += delta; additionsTotal += additions; deductionsTotal += deductions; netTotal += delta; staffCount += 1;
      }
      db.prepare(`UPDATE staff_payroll_runs SET staff_count = ?, gross_total = ?, additions_total = ?, deductions_total = ?, net_total = ?, outstanding_amount = ?, payment_status = 'unpaid', formula_version = ? WHERE id = ?`).run(staffCount, roundMoney(grossTotal), roundMoney(additionsTotal), roundMoney(deductionsTotal), roundMoney(netTotal), Math.max(0, roundMoney(netTotal)), PAYROLL_FORMULA_VERSION, runId);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.payroll_run.correction_created', moduleKey: 'sales_staff', entityType: 'staff_payroll_run', entityId: runId, metadata: { sourceRunId: source.run.id, reason, staffCount, netTotal }, createdAt: now });
      return this.getPayrollRun({ runId });
    });
  }

  getOperationalContexts() {
    return this.shiftEngineService.listContexts();
  }

  getOperationalContext(staffId: string) {
    return this.shiftEngineService.getActiveContext(staffId);
  }

  listOpenShifts() {
    return this.shiftEngineService.listOpenShifts();
  }

  openShift(input: { staffId: string; cashboxId: string; openingAmount?: number; actorUserId: string; reason?: string | null; testMode?: boolean; minCloseMinutes?: number }) {
    return this.shiftEngineService.openShift(input);
  }

  checkIn(input: { staffId: string; cashboxId: string; openingAmount?: number; actorUserId: string; reason?: string | null; testMode?: boolean }) {
    return this.shiftEngineService.openShift({ ...input, reason: input.reason ?? 'تسجيل حضور وتشغيل' });
  }

  checkOut(input: { staffId: string; closingAmount?: number; actorUserId: string; reason?: string | null; shiftId?: string | null; cashboxId?: string | null }) {
    return this.shiftEngineService.closeShift({ staffId: input.staffId, shiftId: input.shiftId ?? null, cashboxId: input.cashboxId ?? null, closingAmount: Number(input.closingAmount ?? 0), actorUserId: input.actorUserId, reason: input.reason ?? 'تسجيل انصراف' });
  }

  getCurrentAttendanceState(staffId: string): AttendanceState {
    const id = String(staffId || '').trim();
    if (!id) throw new Error('staffId مطلوب');
    const shift = db.prepare(`
      SELECT ssa.shift_id as sessionId, ds.opened_at as startedAt, 'cashbox_shift' as mode
      FROM staff_shift_assignments ssa
      JOIN drawer_sessions ds ON ds.id = ssa.shift_id
      WHERE ssa.staff_id = ? AND ssa.released_at IS NULL AND ds.status = 'open'
      ORDER BY ds.opened_at DESC
      LIMIT 1
    `).get(id) as { sessionId: string; startedAt: string; mode: string } | undefined;
    if (shift) return { staffId: id, status: 'SHIFT_OPEN' as AttendanceUnifiedStatus, checkedIn: true, sessionId: shift.sessionId, startedAt: shift.startedAt, mode: shift.mode };
    const attendance = db.prepare(`
      SELECT id as sessionId, checked_in_at as startedAt, 'attendance_only' as mode
      FROM staff_attendance_sessions
      WHERE staff_id = ? AND checked_out_at IS NULL
      ORDER BY checked_in_at DESC, created_at DESC
      LIMIT 1
    `).get(id) as { sessionId: string; startedAt: string; mode: string } | undefined;
    if (attendance) return { staffId: id, status: 'ATTENDANCE_OPEN' as AttendanceUnifiedStatus, checkedIn: true, sessionId: attendance.sessionId, startedAt: attendance.startedAt, mode: attendance.mode };
    return { staffId: id, status: 'ABSENT' as AttendanceUnifiedStatus, checkedIn: false, sessionId: null as string | null, startedAt: null as string | null, mode: 'none' };
  }

  executeAttendanceAction(input: { staffId: string; action: AttendanceUnifiedAction; actorUserId: string; reason?: string | null; testMode?: boolean; source?: AttendanceSource; sourceConfidence?: number; deviceId?: string | null; credentialId?: string | null; biometricLogId?: string | null; occurredAt?: string | null; methodNote?: string | null }): AttendanceActionResult {
    const action = String(input.action || 'AUTO').toUpperCase() as AttendanceUnifiedAction;
    const before = this.getCurrentAttendanceState(input.staffId);
    if (action === 'CHECK_IN') {
      if (before.checkedIn) {
        this.recordAttendanceEvent({ staffId: input.staffId, attendanceSessionId: before.sessionId, source: input.source ?? 'manual', direction: 'IN', action: 'idempotent_check_in', actorUserId: input.actorUserId, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, message: 'تم تجاهل تسجيل حضور مكرر لأن الموظف حاضر بالفعل.', occurredAt: input.occurredAt ?? null });
        return { idempotent: true, action: 'CHECK_IN', before, after: before, status: before.status };
      }
      const result = this.checkInAttendanceOnly({ ...input, source: input.source ?? 'manual' });
      return { action: 'CHECK_IN', before, after: this.getCurrentAttendanceState(input.staffId), result };
    }
    if (action === 'CHECK_OUT') {
      if (!before.checkedIn) {
        this.recordAttendanceEvent({ staffId: input.staffId, attendanceSessionId: null, source: input.source ?? 'manual', direction: 'OUT', action: 'idempotent_check_out', actorUserId: input.actorUserId, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, message: 'تم تجاهل تسجيل انصراف لأن الموظف غير حاضر بالفعل.', occurredAt: input.occurredAt ?? null });
        return { idempotent: true, action: 'CHECK_OUT', before, after: before, status: before.status };
      }
      if (before.status === 'SHIFT_OPEN') {
        throw new Error('الموظف داخل شيفت خزنة مفتوح. الانصراف من QR/Attendance Desk ممنوع؛ اقفل الشيفت من شاشة التشغيل حتى لا تتكسر الخزنة.');
      }
      const result = this.checkOutAttendanceOnly({ ...input, source: input.source ?? 'manual' });
      return { action: 'CHECK_OUT', before, after: this.getCurrentAttendanceState(input.staffId), result };
    }
    return before.checkedIn
      ? this.executeAttendanceAction({ ...input, action: 'CHECK_OUT' })
      : this.executeAttendanceAction({ ...input, action: 'CHECK_IN' });
  }

  checkInAttendanceOnly(input: { staffId: string; actorUserId: string; reason?: string | null; testMode?: boolean; source?: AttendanceSource; sourceConfidence?: number; deviceId?: string | null; credentialId?: string | null; biometricLogId?: string | null; occurredAt?: string | null; methodNote?: string | null }) {
    const staff = this.getStaff(input.staffId, { requireActive: true });
    const now = parseIsoOrNow(input.occurredAt);
    const source: AttendanceSource = input.source ?? 'manual';
    const sourceConfidence = Math.max(0, Math.min(100, Number(input.sourceConfidence ?? (source === 'biometric' ? 95 : source === 'qr_pin' ? 70 : 40))));
    return withTransaction(() => {
      const activeShift = db.prepare(`
        SELECT ssa.shift_id as shiftId
        FROM staff_shift_assignments ssa
        JOIN drawer_sessions ds ON ds.id = ssa.shift_id
        WHERE ssa.staff_id = ? AND ssa.released_at IS NULL AND ds.status = 'open'
        LIMIT 1
      `).get(input.staffId) as { shiftId: string } | undefined;
      if (activeShift) throw new Error('الموظف لديه شيفت خزنة نشط بالفعل. لا تخلط حضور عادي مع تشغيل خزنة.');
      const openAttendance = db.prepare(`
        SELECT id FROM staff_attendance_sessions
        WHERE staff_id = ? AND checked_out_at IS NULL
        LIMIT 1
      `).get(input.staffId) as { id: string } | undefined;
      if (openAttendance) throw new Error('الموظف مسجل حضور بالفعل ولم يسجل انصراف.');
      const id = crypto.randomUUID();
      const isTest = Boolean(input.testMode);
      const fraudFlags = this.evaluateAttendanceAntiFraud({ staffId: input.staffId, source, occurredAt: now, direction: 'IN', deviceId: input.deviceId ?? null });
      const decision = this.decideAttendanceEnforcement(fraudFlags);
      this.recordAttendanceEnforcementDecision({ staffId: input.staffId, attendanceSessionId: null, source, direction: 'IN', actorUserId: input.actorUserId, decision, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, occurredAt: now });
      if (decision.blocked) {
        for (const flag of fraudFlags) this.createAttendanceFraudFlag({ ...flag, staffId: input.staffId, attendanceSessionId: null, biometricLogId: input.biometricLogId ?? null });
        this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.check_in.blocked', moduleKey: 'StaffAttendance', entityType: 'staff', entityId: input.staffId, metadata: { staffId: input.staffId, staffName: staff.name, source, sourceConfidence, deviceId: input.deviceId ?? null, fraudFlags, enforcement: decision }, createdAt: now });
        return { blocked: true, staffId: input.staffId, checkedInAt: null, source, sourceConfidence, fraudFlags, enforcement: decision } as any;
      }
      db.prepare(`
        INSERT INTO staff_attendance_sessions (id, staff_id, checked_in_at, checked_in_by, mode, note, is_test_session, min_payroll_minutes, created_at, attendance_source, source_confidence, device_id, credential_id, biometric_log_id, fraud_flags_json, method_note)
        VALUES (?, ?, ?, ?, 'attendance_only', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, input.staffId, now, input.actorUserId, input.reason?.trim() || 'تسجيل حضور بدون خزنة', isTest ? 1 : 0, isTest ? 0 : 30, now, source, sourceConfidence, input.deviceId ?? null, input.credentialId ?? null, input.biometricLogId ?? null, fraudFlags.length ? JSON.stringify(fraudFlags) : null, input.methodNote?.trim() || null);
      for (const flag of fraudFlags) this.createAttendanceFraudFlag({ ...flag, staffId: input.staffId, attendanceSessionId: id, biometricLogId: input.biometricLogId ?? null });
      db.prepare(`UPDATE attendance_enforcement_decisions SET attendance_session_id = ? WHERE id = ?`).run(id, decision.decisionId ?? '');
      this.recordAttendanceEvent({ staffId: input.staffId, attendanceSessionId: id, source, direction: 'IN', action: 'check_in_success', decision, actorUserId: input.actorUserId, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, rawPayload: { sourceConfidence, isTest }, message: 'تم تسجيل حضور موحد.', occurredAt: now });
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.check_in', moduleKey: 'StaffAttendance', entityType: 'staff_attendance_session', entityId: id, metadata: { staffId: input.staffId, staffName: staff.name, mode: 'attendance_only', isTest, source, sourceConfidence, deviceId: input.deviceId ?? null, fraudFlags, enforcement: decision }, createdAt: now });
      return { id, staffId: input.staffId, checkedInAt: now, mode: 'attendance_only', isTestSession: isTest, source, sourceConfidence, fraudFlags, enforcement: decision };
    });
  }

  checkOutAttendanceOnly(input: { staffId: string; actorUserId: string; reason?: string | null; source?: AttendanceSource; sourceConfidence?: number; deviceId?: string | null; credentialId?: string | null; biometricLogId?: string | null; occurredAt?: string | null; methodNote?: string | null }) {
    const staff = this.getStaff(input.staffId, { requireActive: true });
    const now = parseIsoOrNow(input.occurredAt);
    const source: AttendanceSource = input.source ?? 'manual';
    const sourceConfidence = Math.max(0, Math.min(100, Number(input.sourceConfidence ?? (source === 'biometric' ? 95 : source === 'qr_pin' ? 70 : 40))));
    return withTransaction(() => {
      const openAttendance = db.prepare(`
        SELECT id, checked_in_at as checkedInAt, is_test_session as isTestSession
        FROM staff_attendance_sessions
        WHERE staff_id = ? AND checked_out_at IS NULL
        ORDER BY checked_in_at DESC
        LIMIT 1
      `).get(input.staffId) as { id: string; checkedInAt: string; isTestSession: number } | undefined;
      if (!openAttendance) throw new Error('لا يوجد حضور مفتوح لهذا الموظف.');
      const fraudFlags = this.evaluateAttendanceAntiFraud({ staffId: input.staffId, source, occurredAt: now, direction: 'OUT', deviceId: input.deviceId ?? null, checkedInAt: openAttendance.checkedInAt });
      const decision = this.decideAttendanceEnforcement(fraudFlags);
      this.recordAttendanceEnforcementDecision({ staffId: input.staffId, attendanceSessionId: openAttendance.id, source, direction: 'OUT', actorUserId: input.actorUserId, decision, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, occurredAt: now });
      if (decision.blocked) {
        for (const flag of fraudFlags) this.createAttendanceFraudFlag({ ...flag, staffId: input.staffId, attendanceSessionId: openAttendance.id, biometricLogId: input.biometricLogId ?? null });
        this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.check_out.blocked', moduleKey: 'StaffAttendance', entityType: 'staff_attendance_session', entityId: openAttendance.id, metadata: { staffId: input.staffId, staffName: staff.name, source, sourceConfidence, deviceId: input.deviceId ?? null, fraudFlags, enforcement: decision }, createdAt: now });
        return { blocked: true, id: openAttendance.id, staffId: input.staffId, checkedInAt: openAttendance.checkedInAt, checkedOutAt: null, source, sourceConfidence, fraudFlags, enforcement: decision } as any;
      }
      db.prepare(`
        UPDATE staff_attendance_sessions
        SET checked_out_at = ?, checked_out_by = ?, note = COALESCE(note, ?), attendance_source = CASE WHEN attendance_source = 'manual' THEN ? ELSE attendance_source END, source_confidence = MAX(COALESCE(source_confidence, 0), ?), device_id = COALESCE(device_id, ?), credential_id = COALESCE(credential_id, ?), biometric_log_id = COALESCE(biometric_log_id, ?), fraud_flags_json = ?, method_note = COALESCE(method_note, ?)
        WHERE id = ?
      `).run(now, input.actorUserId, input.reason?.trim() || 'تسجيل انصراف بدون خزنة', source, sourceConfidence, input.deviceId ?? null, input.credentialId ?? null, input.biometricLogId ?? null, fraudFlags.length ? JSON.stringify(fraudFlags) : null, input.methodNote?.trim() || null, openAttendance.id);
      for (const flag of fraudFlags) this.createAttendanceFraudFlag({ ...flag, staffId: input.staffId, attendanceSessionId: openAttendance.id, biometricLogId: input.biometricLogId ?? null });
      this.recordAttendanceEvent({ staffId: input.staffId, attendanceSessionId: openAttendance.id, source, direction: 'OUT', action: 'check_out_success', decision, actorUserId: input.actorUserId, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, rawPayload: { sourceConfidence }, message: 'تم تسجيل انصراف موحد.', occurredAt: now });
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.check_out', moduleKey: 'StaffAttendance', entityType: 'staff_attendance_session', entityId: openAttendance.id, metadata: { staffId: input.staffId, staffName: staff.name, mode: 'attendance_only', source, sourceConfidence, deviceId: input.deviceId ?? null, fraudFlags, enforcement: decision }, createdAt: now });
      return { id: openAttendance.id, staffId: input.staffId, checkedInAt: openAttendance.checkedInAt, checkedOutAt: now, mode: 'attendance_only', isTestSession: Number(openAttendance.isTestSession || 0) === 1, source, sourceConfidence, fraudFlags, enforcement: decision };
    });
  }


  private attendanceFraudRisk(input: { severity: 'info' | 'warning' | 'critical'; code: string }) {
    const severityScore = input.severity === 'critical' ? 90 : input.severity === 'warning' ? 45 : 10;
    const codeBoost: Record<string, number> = {
      rapid_repeated_attendance: 20,
      too_short_session: 15,
      weak_identity_source: 0,
      scanner_device_missing: 30,
      scanner_device_untrusted: 45,
      qr_card_staff_mismatch: 90,
      qr_card_rapid_reuse: 100,
      qr_card_used_after_rotation: 90,
      biometric_device_mismatch: 70
    };
    const riskScore = Math.min(100, severityScore + Number(codeBoost[input.code] ?? 0));
    const enforcementAction: AttendanceEnforcementAction = riskScore >= 90 ? 'block' : riskScore >= 60 ? 'approval_required' : riskScore >= 30 ? 'review' : 'allow';
    return { riskScore, enforcementAction };
  }

  private attendanceSeverityToFraudSeverity(severity: 'info' | 'warning' | 'critical', riskScore: number): FraudSeverity {
    if (severity === 'critical' || riskScore >= 90) return 'critical';
    if (riskScore >= 60) return 'high';
    if (severity === 'warning' || riskScore >= 30) return 'medium';
    return 'low';
  }

  private evaluateAttendanceAntiFraud(input: { staffId: string; source: AttendanceSource; occurredAt: string; direction: AttendanceDirection; deviceId?: string | null; checkedInAt?: string | null }) {
    const flags: AttendanceFraudFlag[] = [];
    const pushFlag = (flag: { severity: 'info' | 'warning' | 'critical'; code: string; message: string }) => {
      const risk = this.attendanceFraudRisk(flag);
      flags.push({ ...flag, ...risk });
    };
    const occurredMs = parseDateMs(input.occurredAt);
    if (!Number.isFinite(occurredMs)) return flags;
    const tenMinutesAgo = new Date(occurredMs - 10 * 60000).toISOString();
    const recent = db.prepare(`
      SELECT COUNT(*) as count
      FROM staff_attendance_sessions
      WHERE staff_id = ?
        AND checked_in_at >= ?
        AND checked_in_at <= ?
    `).get(input.staffId, tenMinutesAgo, input.occurredAt) as { count: number } | undefined;
    if (Number(recent?.count ?? 0) >= 2) pushFlag({ severity: 'warning', code: 'rapid_repeated_attendance', message: 'تكرار تسجيل الحضور خلال فترة قصيرة.' });
    if (input.direction === 'OUT' && input.checkedInAt) {
      const startMs = parseDateMs(input.checkedInAt);
      const minutes = Number.isFinite(startMs) ? Math.round((occurredMs - startMs) / 60000) : 0;
      if (minutes > 0 && minutes < 15) pushFlag({ severity: 'warning', code: 'too_short_session', message: 'جلسة حضور قصيرة جدًا وتحتاج مراجعة.' });
    }
    if (input.source === 'manual') pushFlag({ severity: 'warning', code: 'weak_identity_source', message: 'تم تسجيل الحضور يدويًا؛ مصدر الهوية ضعيف ويحتاج مراجعة.' });
    if (input.source === 'qr_pin') pushFlag({ severity: 'info', code: 'fallback_identity_method', message: 'تم استخدام QR/PIN أو QR Card كبديل للبصمة.' });
    if (input.source === 'biometric' && input.deviceId) {
      const device = db.prepare(`SELECT id, status FROM attendance_devices WHERE id = ? LIMIT 1`).get(input.deviceId) as { id: string; status: string } | undefined;
      if (!device || device.status !== 'active') pushFlag({ severity: 'critical', code: 'biometric_device_mismatch', message: 'تم تمرير جهاز بصمة غير نشط أو غير معروف.' });
    }
    return flags;
  }

  private decideAttendanceEnforcement(flags: AttendanceFraudFlag[]): AttendanceEnforcementDecision {
    const ordered: AttendanceEnforcementAction[] = ['allow', 'review', 'approval_required', 'block'];
    const riskScore = flags.reduce((max, flag) => Math.max(max, Number(flag.riskScore || 0)), 0);
    const action = flags.reduce<AttendanceEnforcementAction>((current, flag) => ordered.indexOf(flag.enforcementAction) > ordered.indexOf(current) ? flag.enforcementAction : current, 'allow');
    const blockingFlag = flags.find((flag) => flag.enforcementAction === 'block') ?? null;
    const approvalFlag = flags.find((flag) => flag.enforcementAction === 'approval_required') ?? null;
    return { action, riskScore, blocked: action === 'block', reason: blockingFlag?.message ?? approvalFlag?.message ?? flags[0]?.message ?? null, flags };
  }

  private recordAttendanceEvent(input: { staffId?: string | null; attendanceSessionId?: string | null; source: string; direction?: AttendanceDirection | null; action: string; decision?: AttendanceEnforcementDecision | null; deviceId?: string | null; credentialId?: string | null; qrCardId?: string | null; actorUserId: string; rawPayload?: unknown; message?: string | null; occurredAt?: string | null }) {
    const id = crypto.randomUUID();
    const occurredAt = input.occurredAt ?? new Date().toISOString();
    db.prepare(`
      INSERT INTO attendance_events_log (id, staff_id, attendance_session_id, source, direction, event_action, risk_score, enforcement_action, blocked, decision_reason, device_id, credential_id, qr_card_id, actor_user_id, raw_payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.staffId ?? null, input.attendanceSessionId ?? null, input.source, input.direction ?? null, input.action, input.decision?.riskScore ?? 0, input.decision?.action ?? 'allow', input.decision?.blocked ? 1 : 0, input.message ?? input.decision?.reason ?? null, input.deviceId ?? null, input.credentialId ?? null, input.qrCardId ?? null, input.actorUserId, input.rawPayload == null ? null : JSON.stringify(input.rawPayload), occurredAt);
    return id;
  }

  private recordAttendanceEnforcementDecision(input: { staffId: string; attendanceSessionId?: string | null; source: AttendanceSource | 'qr_card_scanner'; direction: AttendanceDirection; actorUserId: string; decision: AttendanceEnforcementDecision; deviceId?: string | null; credentialId?: string | null; qrCardId?: string | null; occurredAt?: string | null }) {
    const id = crypto.randomUUID();
    const createdAt = input.occurredAt ?? new Date().toISOString();
    db.prepare(`
      INSERT INTO attendance_enforcement_decisions (id, staff_id, attendance_session_id, source, direction, risk_score, enforcement_action, blocked, reason, device_id, credential_id, qr_card_id, actor_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.staffId, input.attendanceSessionId ?? null, input.source, input.direction, input.decision.riskScore, input.decision.action, input.decision.blocked ? 1 : 0, input.decision.reason ?? null, input.deviceId ?? null, input.credentialId ?? null, input.qrCardId ?? null, input.actorUserId, createdAt);
    input.decision.decisionId = id;
    this.recordAttendanceEvent({ staffId: input.staffId, attendanceSessionId: input.attendanceSessionId ?? null, source: input.source, direction: input.direction, action: input.decision.blocked ? 'blocked' : 'allowed', decision: input.decision, deviceId: input.deviceId ?? null, credentialId: input.credentialId ?? null, qrCardId: input.qrCardId ?? null, actorUserId: input.actorUserId, rawPayload: { flags: input.decision.flags }, occurredAt: createdAt });
    return id;
  }

  private enforceAttendanceDecision(decision: AttendanceEnforcementDecision) {
    if (!decision.blocked) return;
    throw new Error(decision.reason || 'تم رفض حركة الحضور بسبب قواعد مكافحة التلاعب.');
  }

  private createAttendanceFraudFlag(input: { staffId: string; attendanceSessionId?: string | null; biometricLogId?: string | null; severity: 'info' | 'warning' | 'critical'; code: string; message: string; riskScore?: number; enforcementAction?: AttendanceEnforcementAction }) {
    const risk = input.riskScore == null ? this.attendanceFraudRisk(input) : { riskScore: input.riskScore, enforcementAction: input.enforcementAction ?? (input.riskScore >= 90 ? 'block' : input.riskScore >= 60 ? 'approval_required' : input.riskScore >= 30 ? 'review' : 'allow') as AttendanceEnforcementAction };
    const createdAt = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO attendance_fraud_flags (id, staff_id, attendance_session_id, biometric_log_id, severity, code, message, status, created_at, risk_score, enforcement_action)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)
    `).run(id, input.staffId, input.attendanceSessionId ?? null, input.biometricLogId ?? null, input.severity, input.code, input.message, createdAt, risk.riskScore, risk.enforcementAction);
    this.fraudDetectionService.flag({
      entityType: 'staff_attendance_session',
      entityId: input.attendanceSessionId ?? id,
      ruleKey: `attendance_${input.code}`,
      severity: this.attendanceSeverityToFraudSeverity(input.severity, risk.riskScore),
      title: 'مؤشر احتيال في الحضور',
      details: input.message,
      metadata: { staffId: input.staffId, attendanceSessionId: input.attendanceSessionId ?? null, biometricLogId: input.biometricLogId ?? null, attendanceFlagId: id, riskScore: risk.riskScore, enforcementAction: risk.enforcementAction },
      createdBy: null,
      createdAt
    });
  }

  private queueStaffAttendanceWhatsApp(input: { staffId: string; messageType: string; message: string; actorUserId: string; entityId?: string | null }) {
    const staff = db.prepare(`SELECT id, name, phone FROM staff WHERE id = ? LIMIT 1`).get(input.staffId) as { id: string; name: string; phone: string | null } | undefined;
    const phone = normalizePhoneForWhatsapp(staff?.phone);
    if (!staff || !phone) return null;
    const now = new Date().toISOString();
    const queueId = crypto.randomUUID();
    db.prepare(`INSERT INTO whatsapp_queue (id, recipient_phone, recipient_name, entity_type, entity_id, message_type, message_body, actor_user_id, status, attempts_count, last_error, queued_at, processed_at) VALUES (?, ?, ?, 'staff_attendance', ?, ?, ?, ?, 'pending', 0, NULL, ?, NULL)`).run(queueId, phone, staff.name, input.entityId ?? input.staffId, input.messageType, input.message, input.actorUserId, now);
    return { queueId, phone, queuedAt: now };
  }

  private queueManagerAttendanceAlert(input: { staffId: string; staffName: string; title: string; message: string; actorUserId: string; entityId?: string | null; needsApproval?: boolean }) {
    const cfg = readAppSettingJson<{ testPhone?: unknown; managerAlertPhone?: unknown }>('whatsapp.config');
    const phone = normalizePhoneForWhatsapp(String(cfg?.managerAlertPhone ?? cfg?.testPhone ?? ''));
    if (!phone) return null;
    const now = new Date().toISOString();
    const queueId = crypto.randomUUID();
    const body = `تنبيه DAMAN Attendance\n${input.title}\nالموظف: ${input.staffName}\n${input.message}${input.needsApproval ? '\nالحالة: يحتاج اعتماد مدير.' : ''}`;
    db.prepare(`INSERT INTO whatsapp_queue (id, recipient_phone, recipient_name, entity_type, entity_id, message_type, message_body, actor_user_id, status, attempts_count, last_error, queued_at, processed_at) VALUES (?, ?, 'Manager', 'staff_attendance_alert', ?, 'manager_alert', ?, ?, 'pending', 0, NULL, ?, NULL)`).run(queueId, phone, input.entityId ?? input.staffId, body, input.actorUserId, now);
    return { queueId, phone, queuedAt: now };
  }

  private evaluateScannerDeviceTrust(input: { deviceKey?: string | null; scannerLabel?: string | null; metadata?: Record<string, unknown> | null; staffId: string; actorUserId: string }) {
    const deviceKey = normalizeScannerDeviceKey(input.deviceKey);
    const scannerLabel = normalizeScannerLabel(input.scannerLabel) || 'Attendance Scanner';
    const metadata = normalizeScannerMetadata(input.metadata);
    if (!deviceKey) {
      this.createAttendanceFraudFlag({ staffId: input.staffId, severity: 'warning', code: 'scanner_device_missing', message: 'تم منع scan بدون Device ID موثوق.' });
      return { trusted: false, deviceKey: null as string | null, scannerLabel, reason: 'missing_device_id' };
    }
    const row = db.prepare(`SELECT id, device_key as deviceKey, label, status, trusted_at as trustedAt FROM attendance_scanner_devices WHERE lower(trim(device_key)) = ? LIMIT 1`).get(deviceKey) as { id: string; deviceKey: string; label: string | null; status: string; trustedAt: string | null } | undefined;
    if (!row || row.status !== 'trusted') {
      const now = new Date().toISOString();
      if (!row) {
        db.prepare(`INSERT INTO attendance_scanner_devices (id, device_key, label, status, first_seen_at, last_seen_at, last_ip, app_instance_id, created_by) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?)`).run(
          crypto.randomUUID(),
          deviceKey,
          scannerLabel || `Scanner ${deviceKey.slice(-8)}`,
          now,
          now,
          typeof metadata?.userAgent === 'string' ? metadata.userAgent.slice(0, 250) : null,
          typeof metadata?.appContext === 'string' ? metadata.appContext.slice(0, 120) : null,
          input.actorUserId
        );
      } else {
        db.prepare(`UPDATE attendance_scanner_devices SET label = COALESCE(NULLIF(?, ''), label), last_seen_at = ?, last_ip = ?, app_instance_id = ? WHERE id = ?`).run(
          scannerLabel || null,
          now,
          typeof metadata?.userAgent === 'string' ? metadata.userAgent.slice(0, 250) : null,
          typeof metadata?.appContext === 'string' ? metadata.appContext.slice(0, 120) : null,
          row.id
        );
      }
      this.createAttendanceFraudFlag({ staffId: input.staffId, severity: 'warning', code: 'scanner_device_untrusted', message: 'محاولة استخدام QR من جهاز غير موثوق.' });
      return { trusted: false, deviceKey, scannerLabel, reason: 'untrusted_device' };
    }
    db.prepare(`UPDATE attendance_scanner_devices SET label = COALESCE(NULLIF(?, ''), label), last_seen_at = ?, last_ip = ?, app_instance_id = ? WHERE id = ?`).run(
      scannerLabel || null,
      new Date().toISOString(),
      typeof metadata?.userAgent === 'string' ? metadata.userAgent.slice(0, 250) : null,
      typeof metadata?.appContext === 'string' ? metadata.appContext.slice(0, 120) : null,
      row.id
    );
    return { trusted: true, deviceKey, scannerLabel: row.label || scannerLabel, reason: 'trusted' };
  }

  trustAttendanceScannerDevice(input: { deviceKey: string; label?: string | null; actorUserId: string }) {
    const deviceKey = normalizeScannerDeviceKey(input.deviceKey);
    if (!deviceKey) throw new Error('Device ID مطلوب لاعتماد جهاز Scanner');
    const now = new Date().toISOString();
    const existing = db.prepare(`SELECT id FROM attendance_scanner_devices WHERE lower(trim(device_key)) = ? LIMIT 1`).get(deviceKey) as { id: string } | undefined;
    if (existing) {
      db.prepare(`UPDATE attendance_scanner_devices SET label = COALESCE(?, label), status = 'trusted', trusted_by = ?, trusted_at = ?, last_seen_at = ? WHERE id = ?`).run(input.label?.trim() || null, input.actorUserId, now, now, existing.id);
      return { deviceKey, status: 'trusted', trustedAt: now };
    }
    db.prepare(`INSERT INTO attendance_scanner_devices (id, device_key, label, status, first_seen_at, last_seen_at, trusted_by, trusted_at, created_by) VALUES (?, ?, ?, 'trusted', ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), deviceKey, input.label?.trim() || 'Trusted Scanner', now, now, input.actorUserId, now, input.actorUserId);
    return { deviceKey, status: 'trusted', trustedAt: now };
  }

  generateAttendanceQrPin(input: { staffId: string; actorUserId: string }) {
    const staff = this.getStaff(input.staffId, { requireActive: true });
    return withTransaction(() => {
      db.prepare(`UPDATE staff_attendance_credentials SET status = 'rotated', rotated_at = ? WHERE staff_id = ? AND method = 'qr_pin' AND status = 'active'`).run(new Date().toISOString(), input.staffId);
      const pin = randomDigits(4);
      const qrCode = 'DAMAN-ATT-' + crypto.randomUUID();
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO staff_attendance_credentials (id, staff_id, method, qr_code, pin_hash, status, created_by, created_at) VALUES (?, ?, 'qr_pin', ?, ?, 'active', ?, ?)`).run(id, input.staffId, qrCode, hashPin(pin), input.actorUserId, now);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.credential.generated', moduleKey: 'StaffAttendance', entityType: 'staff_attendance_credential', entityId: id, metadata: { staffId: input.staffId, staffName: staff.name, method: 'qr_pin' }, createdAt: now });
      return { credentialId: id, staffId: input.staffId, staffCode: staff.id, staffName: staff.name, qrCode, pin, method: 'qr_pin', createdAt: now };
    });
  }

  verifyQrPinAttendance(input: { qrCode?: string; pin?: string; direction?: string; actorUserId: string; testMode?: boolean }) {
    const qrCode = String(input.qrCode ?? '').trim();
    const pin = String(input.pin ?? '').trim();
    if (!qrCode || !pin) throw new Error('QR و PIN مطلوبان');
    const direction = normalizeAttendanceDirection(input.direction);
    const credential = db.prepare(`SELECT c.id, c.staff_id as staffId, c.pin_hash as pinHash, s.name as staffName FROM staff_attendance_credentials c JOIN staff s ON s.id = c.staff_id WHERE c.qr_code = ? AND c.method = 'qr_pin' AND c.status = 'active' LIMIT 1`).get(qrCode) as { id: string; staffId: string; pinHash: string; staffName: string } | undefined;
    if (!credential || credential.pinHash !== hashPin(pin)) throw new Error('بيانات QR/PIN غير صحيحة');
    const result = this.executeAttendanceAction({
      staffId: credential.staffId,
      action: direction === 'IN' ? 'CHECK_IN' : 'CHECK_OUT',
      actorUserId: input.actorUserId,
      source: 'qr_pin',
      sourceConfidence: 70,
      credentialId: credential.id,
      reason: direction === 'IN' ? 'حضور QR+PIN' : 'انصراف QR+PIN',
      testMode: input.testMode,
      methodNote: 'unified qr+pin attendance action'
    });
    this.queueStaffAttendanceWhatsApp({ staffId: credential.staffId, actorUserId: input.actorUserId, entityId: (result as any).id ?? credential.id, messageType: direction === 'IN' ? 'attendance_check_in_confirmation' : 'attendance_check_out_confirmation', message: `تأكيد ${direction === 'IN' ? 'حضور' : 'انصراف'} DAMAN POS\nالموظف: ${credential.staffName}\nالوقت: ${new Date().toLocaleString('ar-EG')}` });
    return result;
  }

  createAttendanceDevice(input: { name?: string; deviceType?: string; location?: string | null; actorUserId: string }) {
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('اسم جهاز الحضور مطلوب');
    const deviceType = String(input.deviceType ?? 'fingerprint').trim();
    if (!['fingerprint','face','card','hybrid'].includes(deviceType)) throw new Error('نوع جهاز الحضور غير صالح');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO attendance_devices (id, name, device_type, location, status, created_by, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?)`).run(id, name, deviceType, input.location?.trim() || null, input.actorUserId, now);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.device.created', moduleKey: 'StaffAttendance', entityType: 'attendance_device', entityId: id, metadata: { name, deviceType, location: input.location ?? null }, createdAt: now });
    return { id, name, deviceType, location: input.location ?? null, status: 'active', createdAt: now };
  }

  listAttendanceDevices() { return db.prepare(`SELECT id, name, device_type as deviceType, location, status, last_sync_at as lastSyncAt, created_at as createdAt FROM attendance_devices ORDER BY created_at DESC`).all(); }

  mapBiometricStaff(input: { staffId: string; deviceId: string; externalStaffId: string; actorUserId: string }) {
    const staff = this.getStaff(input.staffId, { requireActive: true });
    const device = db.prepare(`SELECT id, name FROM attendance_devices WHERE id = ? AND status = 'active' LIMIT 1`).get(input.deviceId) as { id: string; name: string } | undefined;
    if (!device) throw new Error('جهاز الحضور غير موجود أو غير نشط');
    const externalStaffId = String(input.externalStaffId ?? '').trim();
    if (!externalStaffId) throw new Error('كود الموظف على جهاز البصمة مطلوب');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(`INSERT OR REPLACE INTO staff_biometric_device_mappings (id, staff_id, device_id, external_staff_id, status, created_by, created_at) VALUES (?, ?, ?, ?, 'active', ?, ?)`).run(id, input.staffId, input.deviceId, externalStaffId, input.actorUserId, now);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.biometric.mapped', moduleKey: 'StaffAttendance', entityType: 'staff_biometric_device_mapping', entityId: id, metadata: { staffId: input.staffId, staffName: staff.name, deviceId: input.deviceId, deviceName: device.name, externalStaffId }, createdAt: now });
    return { id, staffId: input.staffId, staffName: staff.name, deviceId: input.deviceId, deviceName: device.name, externalStaffId, status: 'active' };
  }

  ingestBiometricAttendanceLog(input: { deviceId: string; externalStaffId: string; direction: string; occurredAt?: string; rawPayload?: unknown; actorUserId: string }) {
    const direction = normalizeAttendanceDirection(input.direction);
    const occurredAt = parseIsoOrNow(input.occurredAt);
    const device = db.prepare(`SELECT id, name FROM attendance_devices WHERE id = ? AND status = 'active' LIMIT 1`).get(input.deviceId) as { id: string; name: string } | undefined;
    if (!device) throw new Error('جهاز الحضور غير موجود أو غير نشط');
    const externalStaffId = String(input.externalStaffId ?? '').trim();
    if (!externalStaffId) throw new Error('كود الموظف على الجهاز مطلوب');
    return withTransaction(() => {
      const id = crypto.randomUUID();
      try { db.prepare(`INSERT INTO biometric_attendance_logs (id, device_id, external_staff_id, direction, occurred_at, raw_payload_json, processed, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`).run(id, input.deviceId, externalStaffId, direction, occurredAt, input.rawPayload ? JSON.stringify(input.rawPayload) : null, new Date().toISOString()); }
      catch { const existing = db.prepare(`SELECT id, processed, attendance_session_id as attendanceSessionId FROM biometric_attendance_logs WHERE device_id = ? AND external_staff_id = ? AND direction = ? AND occurred_at = ? LIMIT 1`).get(input.deviceId, externalStaffId, direction, occurredAt) as any; if (existing) return { duplicate: true, logId: existing.id, processed: Boolean(existing.processed), attendanceSessionId: existing.attendanceSessionId ?? null }; throw new Error('فشل تسجيل log البصمة'); }
      const result = this.processBiometricLog({ logId: id, actorUserId: input.actorUserId });
      db.prepare(`UPDATE attendance_devices SET last_sync_at = ? WHERE id = ?`).run(new Date().toISOString(), input.deviceId);
      return result;
    });
  }

  processBiometricLog(input: { logId: string; actorUserId: string }) {
    const log = db.prepare(`SELECT id, device_id as deviceId, external_staff_id as externalStaffId, direction, occurred_at as occurredAt FROM biometric_attendance_logs WHERE id = ? LIMIT 1`).get(input.logId) as any;
    if (!log) throw new Error('سجل البصمة غير موجود');
    const mapping = db.prepare(`SELECT m.staff_id as staffId, s.name as staffName FROM staff_biometric_device_mappings m JOIN staff s ON s.id = m.staff_id WHERE m.device_id = ? AND m.external_staff_id = ? AND m.status = 'active' LIMIT 1`).get(log.deviceId, log.externalStaffId) as { staffId: string; staffName: string } | undefined;
    if (!mapping) { db.prepare(`UPDATE biometric_attendance_logs SET processed = 1, processed_at = ?, processing_error = ? WHERE id = ?`).run(new Date().toISOString(), 'لا يوجد ربط بين كود البصمة وموظف داخل النظام', input.logId); throw new Error('لا يوجد ربط بين كود البصمة وموظف داخل النظام'); }
    try {
      const requestedAction = String(log.direction).toUpperCase() === 'IN' ? 'CHECK_IN' : 'CHECK_OUT';
      const result = this.executeAttendanceAction({ staffId: mapping.staffId, action: requestedAction as AttendanceUnifiedAction, actorUserId: input.actorUserId, source: 'biometric', sourceConfidence: 95, deviceId: log.deviceId, biometricLogId: log.id, occurredAt: log.occurredAt, reason: requestedAction === 'CHECK_IN' ? 'حضور بالبصمة' : 'انصراف بالبصمة', methodNote: 'biometric unified attendance action' });
      const sessionId = (result as any).after?.sessionId ?? (result as any).result?.id ?? (result as any).before?.sessionId ?? null;
      db.prepare(`UPDATE biometric_attendance_logs SET processed = 1, processed_at = ?, attendance_session_id = ?, processing_error = NULL WHERE id = ?`).run(new Date().toISOString(), sessionId, input.logId);
      return { logId: input.logId, staffId: mapping.staffId, staffName: mapping.staffName, attendanceSessionId: sessionId, direction: log.direction, processed: true, result };
    } catch (error) { db.prepare(`UPDATE biometric_attendance_logs SET processed = 1, processed_at = ?, processing_error = ? WHERE id = ?`).run(new Date().toISOString(), error instanceof Error ? error.message : String(error), input.logId); throw error; }
  }



  issueAttendanceQrCard(input: { staffId: string; actorUserId: string }) {
    const staff = this.getStaff(input.staffId, { requireActive: true });
    return withTransaction(() => {
      const now = new Date().toISOString();
      db.prepare(`UPDATE staff_identity_cards SET status = 'rotated', revoked_by = ?, revoked_at = ? WHERE staff_id = ? AND status = 'active'`).run(input.actorUserId, now, input.staffId);
      const cardId = crypto.randomUUID();
      const qrToken = makeAttendanceCardToken({ cardId, staffId: input.staffId, version: 1, issuedAt: now });
      db.prepare(`INSERT INTO staff_identity_cards (id, staff_id, card_token, token_hash, token_version, status, issued_by, issued_at) VALUES (?, ?, ?, ?, 1, 'active', ?, ?)`).run(cardId, input.staffId, qrToken, tokenHash(qrToken), input.actorUserId, now);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.card.issued', moduleKey: 'StaffAttendance', entityType: 'staff_identity_card', entityId: cardId, metadata: { staffId: input.staffId, staffName: staff.name }, createdAt: now });
      return { cardId, staffId: input.staffId, staffCode: staff.id, staffName: staff.name, phone: staff.phone, qrToken, issuedAt: now, status: 'active' };
    });
  }

  revokeAttendanceQrCard(input: { cardId: string; actorUserId: string; reason?: string | null }) {
    const card = db.prepare(`SELECT id, staff_id as staffId FROM staff_identity_cards WHERE id = ? LIMIT 1`).get(String(input.cardId || '')) as { id: string; staffId: string } | undefined;
    if (!card) throw new Error('كارت الحضور غير موجود');
    const now = new Date().toISOString();
    db.prepare(`UPDATE staff_identity_cards SET status = 'revoked', revoked_by = ?, revoked_at = ? WHERE id = ?`).run(input.actorUserId, now, card.id);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.card.revoked', moduleKey: 'StaffAttendance', entityType: 'staff_identity_card', entityId: card.id, metadata: { staffId: card.staffId, reason: input.reason ?? null }, createdAt: now });
    return { cardId: card.id, revokedAt: now };
  }

  renewAttendanceQrCard(input: { cardId: string; actorUserId: string; reason?: string | null }) {
    const card = db.prepare(`SELECT id, staff_id as staffId FROM staff_identity_cards WHERE id = ? LIMIT 1`).get(String(input.cardId || '')) as { id: string; staffId: string } | undefined;
    if (!card) throw new Error('كارت الحضور غير موجود');
    this.revokeAttendanceQrCard({ cardId: card.id, actorUserId: input.actorUserId, reason: input.reason ?? 'تجديد QR' });
    return this.issueAttendanceQrCard({ staffId: card.staffId, actorUserId: input.actorUserId });
  }

  listAttendanceQrCards() {
    return db.prepare(`SELECT c.id as cardId, c.staff_id as staffId, s.name as staffName, s.phone, c.status, c.issued_at as issuedAt, c.revoked_at as revokedAt, c.last_used_at as lastUsedAt, c.last_action as lastAction FROM staff_identity_cards c JOIN staff s ON s.id = c.staff_id ORDER BY c.issued_at DESC LIMIT 100`).all();
  }

  scanAttendanceQrCard(input: { qrToken: string; actorUserId: string; testMode?: boolean; deviceKey?: string | null; scannerLabel?: string | null; metadata?: Record<string, unknown> | null }) {
    const qrToken = String(input.qrToken || '').trim();
    const deviceKey = normalizeScannerDeviceKey(input.deviceKey);
    const scannerLabel = normalizeScannerLabel(input.scannerLabel) || 'Attendance Scanner';
    const metadata = normalizeScannerMetadata(input.metadata);
    const parsed = parseAttendanceCardToken(qrToken);
    if (!parsed) {
      this.recordAttendanceEvent({ source: 'qr_card_scanner', action: 'invalid_token', actorUserId: input.actorUserId, deviceId: deviceKey || null, rawPayload: { tokenHash: qrToken ? tokenHash(qrToken) : null, scannerLabel, metadata }, message: 'QR الموظف غير صالح أو تم العبث به' });
      throw new Error('QR الموظف غير صالح أو تم العبث به');
    }
    const parsedCardId = parsed.cardId.trim();
    const parsedStaffId = parsed.staffId.trim();
    const qrTokenHash = tokenHash(qrToken);
    const card = db.prepare(`SELECT c.id, c.staff_id as staffId, c.status, c.last_used_at as lastUsedAt, s.name as staffName FROM staff_identity_cards c JOIN staff s ON s.id = c.staff_id WHERE c.id = ? AND c.token_hash = ? LIMIT 1`).get(parsedCardId, qrTokenHash) as { id: string; staffId: string; status: string; lastUsedAt: string | null; staffName: string } | undefined;
    if (!card || card.status !== 'active') {
      this.recordAttendanceEvent({ staffId: parsedStaffId || null, source: 'qr_card_scanner', action: 'inactive_or_unknown_card', actorUserId: input.actorUserId, deviceId: deviceKey || null, qrCardId: parsedCardId || null, rawPayload: { parsedStaffId, scannerLabel, metadata }, message: 'QR الموظف غير نشط. أعد إصدار الكارت.' });
      throw new Error('QR الموظف غير نشط. أعد إصدار الكارت.');
    }
    if (parsedStaffId !== card.staffId) {
      const flag = { severity: 'critical' as const, code: 'qr_card_staff_mismatch', message: 'بيانات كارت QR لا تطابق الموظف المسجل على الكارت.', ...this.attendanceFraudRisk({ severity: 'critical', code: 'qr_card_staff_mismatch' }) };
      const decision = this.decideAttendanceEnforcement([flag]);
      this.recordAttendanceEnforcementDecision({ staffId: card.staffId, source: 'qr_card_scanner', direction: 'IN', actorUserId: input.actorUserId, decision, deviceId: deviceKey || null, qrCardId: card.id });
      this.createAttendanceFraudFlag({ ...flag, staffId: card.staffId });
      throw new Error('QR الموظف مرفوض: بيانات الكارت غير متطابقة.');
    }
    if (card.lastUsedAt) {
      const lastUsedMs = parseDateMs(card.lastUsedAt);
      if (Number.isFinite(lastUsedMs) && Date.now() - lastUsedMs < 60_000) {
        const flag = { severity: 'critical' as const, code: 'qr_card_rapid_reuse', message: 'تم منع إعادة استخدام كارت QR خلال أقل من دقيقة.', ...this.attendanceFraudRisk({ severity: 'critical', code: 'qr_card_rapid_reuse' }) };
        const decision = this.decideAttendanceEnforcement([flag]);
        this.recordAttendanceEnforcementDecision({ staffId: card.staffId, source: 'qr_card_scanner', direction: 'IN', actorUserId: input.actorUserId, decision, deviceId: deviceKey || null, qrCardId: card.id });
        this.createAttendanceFraudFlag({ ...flag, staffId: card.staffId });
        this.queueManagerAttendanceAlert({ staffId: card.staffId, staffName: card.staffName, actorUserId: input.actorUserId, entityId: card.id, title: 'منع QR متكرر بسرعة', message: 'تم رفض scan مكرر لنفس كارت الحضور خلال أقل من دقيقة.' });
        this.enforceAttendanceDecision(decision);
      }
    }
    const trust = this.evaluateScannerDeviceTrust({ staffId: card.staffId, actorUserId: input.actorUserId, deviceKey, scannerLabel, metadata });
    console.log({ deviceKey, trusted: trust.trusted });
    if (!trust.trusted) {
      const flag = { severity: 'critical' as const, code: trust.reason === 'missing_device_id' ? 'scanner_device_missing' : 'scanner_device_untrusted', message: trust.reason === 'missing_device_id' ? 'تم منع scan بدون Device ID موثوق.' : 'تم منع scan من جهاز غير معتمد.', ...this.attendanceFraudRisk({ severity: 'critical', code: trust.reason === 'missing_device_id' ? 'scanner_device_missing' : 'scanner_device_untrusted' }) };
      const decision = this.decideAttendanceEnforcement([flag]);
      this.recordAttendanceEnforcementDecision({ staffId: card.staffId, source: 'qr_card_scanner', direction: 'IN', actorUserId: input.actorUserId, decision, deviceId: deviceKey || null, qrCardId: card.id });
      this.createAttendanceFraudFlag({ ...flag, staffId: card.staffId });
      this.queueManagerAttendanceAlert({ staffId: card.staffId, staffName: card.staffName, actorUserId: input.actorUserId, entityId: card.id, title: 'Scanner غير موثوق - تم المنع', message: `تم رفض scan من جهاز غير معتمد: ${trust.deviceKey ?? 'بدون Device ID'}` });
      const error = new Error(
        trust.reason === 'missing_device_id'
          ? 'تعذر تحديد هوية الجهاز. أعد تشغيل النظام أو تواصل مع المدير.'
          : 'هذا الجهاز غير معتمد. اطلب من المدير اعتماد الجهاز من إدارة الموظفين.'
      ) as Error & { code?: string; deviceKey?: string | null; scannerLabel?: string | null; staffId?: string };
      error.code = trust.reason === 'missing_device_id' ? 'DEVICE_ID_MISSING' : 'DEVICE_UNTRUSTED';
      error.deviceKey = trust.deviceKey;
      error.scannerLabel = trust.scannerLabel;
      error.staffId = card.staffId;
      throw error;
    }
    const beforeState = this.getCurrentAttendanceState(card.staffId);
    const result = this.executeAttendanceAction({
      staffId: card.staffId,
      action: 'AUTO',
      actorUserId: input.actorUserId,
      source: 'qr_pin',
      sourceConfidence: 82,
      reason: beforeState.checkedIn ? 'انصراف بكارت QR الموظف' : 'حضور بكارت QR الموظف',
      testMode: input.testMode,
      methodNote: 'employee qr card scanner / unified auto action',
      deviceId: deviceKey || null
    });
    const action = beforeState.checkedIn ? 'OUT' : 'IN';
    const now = new Date().toISOString();
    db.prepare(`UPDATE staff_identity_cards SET last_used_at = ?, last_action = ? WHERE id = ?`).run(now, action, card.id);
    this.recordAttendanceEvent({ staffId: card.staffId, attendanceSessionId: (result as any).after?.sessionId ?? (result as any).result?.id ?? null, source: 'qr_card_scanner', direction: action, action: 'scan_success', actorUserId: input.actorUserId, deviceId: deviceKey || null, qrCardId: card.id, rawPayload: { trustedDevice: trust.trusted, scannerLabel, metadata }, occurredAt: now });
    this.queueStaffAttendanceWhatsApp({ staffId: card.staffId, actorUserId: input.actorUserId, entityId: (result as any).after?.sessionId ?? (result as any).result?.id ?? card.id, messageType: action === 'IN' ? 'attendance_check_in_confirmation' : 'attendance_check_out_confirmation', message: `تأكيد ${action === 'IN' ? 'حضور' : 'انصراف'} DAMAN POS
الموظف: ${card.staffName}
الوقت: ${new Date(now).toLocaleString('ar-EG')}
الطريقة: QR Card Scanner` });
    return { action, staffId: card.staffId, staffName: card.staffName, trustedDevice: trust.trusted, deviceKey: trust.deviceKey, scannerLabel: trust.scannerLabel, result };
  }

  async printAttendanceQrCard(input: { cardId: string; actorUserId: string }) {
    const card = db.prepare(`SELECT c.id as cardId, c.card_token as qrToken, c.issued_at as issuedAt, s.id as staffId, s.name as staffName, s.phone, s.role FROM staff_identity_cards c JOIN staff s ON s.id = c.staff_id WHERE c.id = ? LIMIT 1`).get(String(input.cardId || '')) as any;
    if (!card) throw new Error('كارت QR غير موجود');
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] || ch));
    const qrDataUrl = await buildAttendanceQrDataUrl(String(card.qrToken || ''));
    const html = '<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>كارت حضور الموظف</title><style>body{font-family:Arial;padding:24px;background:#f8fafc}.card{width:420px;border:2px solid #111;border-radius:24px;padding:22px;text-align:center;background:white}.qr{display:block;width:260px;height:260px;margin:16px auto;border:1px solid #ddd;border-radius:16px}.hint{font-size:13px;color:#444;line-height:1.8}.meta{font-size:13px;color:#555;line-height:1.8}</style></head><body><div class="card"><h2>DAMAN POS</h2><h3>كارت حضور الموظف</h3><h4>' + esc(card.staffName) + '</h4><p class="meta">الكود: ' + esc(card.staffId) + '<br/>تاريخ الإصدار: ' + esc(new Date(card.issuedAt).toLocaleString('ar-EG')) + '</p><img class="qr" src="' + qrDataUrl + '" alt="Attendance QR"/><p class="hint">استخدم هذا الكارت لتسجيل الحضور والانصراف من محطة الحضور المعتمدة.</p></div></body></html>';
    const file = writeGeneratedTextFile({ title: 'كارت حضور الموظف QR', fileName: 'attendance-card-' + card.cardId + '.html', content: html });
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.card.printed', moduleKey: 'StaffAttendance', entityType: 'staff_identity_card', entityId: card.cardId, metadata: { staffName: card.staffName, qrRenderedAsImage: true }, createdAt: new Date().toISOString() });
    return file;
  }

  async queueAttendanceQrCardWhatsApp(input: { cardId: string; actorUserId: string; pin?: string | null; employeeCode?: string | null }) {
    const card = db.prepare(`SELECT c.id as cardId, c.card_token as qrToken, s.id as staffId, s.name as staffName, s.phone FROM staff_identity_cards c JOIN staff s ON s.id = c.staff_id WHERE c.id = ? AND c.status = 'active' LIMIT 1`).get(String(input.cardId || '')) as any;
    if (!card) throw new Error('كارت الحضور غير موجود أو غير نشط');
    const phone = normalizePhoneForWhatsapp(card.phone);
    if (!phone) throw new Error('الموظف ليس لديه رقم واتساب/هاتف صالح');
    const now = new Date().toISOString();
    const queueId = crypto.randomUUID();
    const attachment = await writeAttendanceQrPng({ cardId: card.cardId, qrToken: String(card.qrToken || '') });
    const message = [
      'DAMAN POS',
      'كارت حضور الموظف',
      '',
      `الموظف: ${card.staffName}`,
      `الكود: ${String(input.employeeCode || card.staffId || '').trim() || card.cardId}`,
      input.pin ? `PIN: ${input.pin}` : null,
      `تاريخ الإصدار: ${new Date(now).toLocaleString('ar-EG')}`,
      '',
      'استخدم QR المرفق أو الكود أعلاه لتسجيل الحضور والانصراف من محطة الحضور المعتمدة.'
    ].filter(Boolean).join('\n');
    const dedupeKey = 'staff_attendance_qr_card:' + card.cardId;
    const existing = db.prepare(`SELECT id, status FROM whatsapp_queue WHERE dedupe_key = ? AND status IN ('pending','processing','retrying') LIMIT 1`).get(dedupeKey) as { id: string; status: string } | undefined;
    if (existing) return { queueId: existing.id, queuedAt: now, phone, deduped: true };
    db.prepare(`INSERT INTO whatsapp_queue (id, recipient_phone, recipient_name, entity_type, entity_id, message_type, message_body, actor_user_id, status, attempts_count, last_error, queued_at, processed_at, next_attempt_at, max_attempts, dedupe_key, attachment_path, attachment_caption) VALUES (?, ?, ?, 'system', ?, 'free_text', ?, ?, 'pending', 0, NULL, ?, NULL, ?, 5, ?, ?, ?)`).run(queueId, phone, card.staffName, card.cardId, message, input.actorUserId, now, now, dedupeKey, attachment.filePath, message);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.card.whatsapp_queued', moduleKey: 'StaffAttendance', entityType: 'staff_identity_card', entityId: card.cardId, metadata: { queueId, phone, attachmentPath: attachment.filePath, qrSentAsImage: true }, createdAt: now });
    return { queueId, queuedAt: now, phone, attachmentPath: attachment.filePath, deduped: false };
  }

  sendAttendanceQrCardWhatsApp(input: { cardId: string; actorUserId: string; pin?: string | null; employeeCode?: string | null }) {
    return this.queueAttendanceQrCardWhatsApp(input);
  }

  async queueScheduledAttendanceQrWhatsApp(input: {
    cardId: string;
    actorUserId: string;
    pin?: string | null;
    employeeCode?: string | null;
    phoneOverride?: string | null;
    shiftStart?: string | null;
    shiftEnd?: string | null;
    workDate?: string | null;
    deliveryKey?: string | null;
    scheduledAt?: string | null;
    appContext?: string | null;
  }) {
    const actorResolution = resolveRuntimeActor(input.actorUserId, { allowSystemFallback: true });
    if (!actorResolution.ok) {
      logRuntimeServiceEvent({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        recoverable: true,
        retryStrategy: 'fix runtime actor and retry next cycle',
        message: 'Scheduled attendance QR job skipped because runtime actor is invalid.',
        context: {
          operation: 'queueScheduledAttendanceQrWhatsApp',
          actorUserId: input.actorUserId,
          reason: actorResolution.reason,
          cardId: input.cardId,
          workDate: input.workDate ?? null,
          shiftStart: input.shiftStart ?? null
        }
      });
      return { queueId: null, queuedAt: new Date().toISOString(), phone: null, deduped: false, skipped: true, skipReason: 'invalid_actor' };
    }
    const card = db.prepare(`SELECT c.id as cardId, c.card_token as qrToken, s.id as staffId, s.name as staffName, s.phone FROM staff_identity_cards c JOIN staff s ON s.id = c.staff_id WHERE c.id = ? AND c.status = 'active' LIMIT 1`).get(String(input.cardId || '')) as any;
    if (!card) throw new Error('كارت الحضور غير موجود أو غير نشط');
    const phone = normalizePhoneForWhatsapp(input.phoneOverride ?? card.phone);
    if (!phone) {
      logRuntimeServiceEvent({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        recoverable: true,
        retryStrategy: 'skip this job until phone is completed',
        message: 'Scheduled attendance QR job skipped because the staff WhatsApp phone is missing.',
        context: {
          operation: 'queueScheduledAttendanceQrWhatsApp',
          cardId: card.cardId,
          staffId: card.staffId,
          workDate: input.workDate ?? null
        }
      });
      return { queueId: null, queuedAt: new Date().toISOString(), phone: null, deduped: false, skipped: true, skipReason: 'missing_phone' };
    }
    if (!phone) throw new Error('الموظف ليس لديه رقم واتساب/هاتف صالح');
    const staffExists = db.prepare(`SELECT id, status FROM staff WHERE id = ? LIMIT 1`).get(card.staffId) as { id: string; status: string } | undefined;
    if (!staffExists?.id) {
      logRuntimeServiceEvent({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        recoverable: true,
        retryStrategy: 'skip this job and review staff linkage',
        message: 'Scheduled attendance QR job skipped because the target staff record is missing.',
        context: {
          operation: 'queueScheduledAttendanceQrWhatsApp',
          cardId: card.cardId,
          staffId: card.staffId,
          workDate: input.workDate ?? null
        }
      });
      return { queueId: null, queuedAt: new Date().toISOString(), phone: null, deduped: false, skipped: true, skipReason: 'missing_staff' };
    }
    if (!phone) {
      logRuntimeServiceEvent({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        recoverable: true,
        retryStrategy: 'skip this job until phone is completed',
        message: 'Scheduled attendance QR job skipped because the staff WhatsApp phone is missing.',
        context: {
          operation: 'queueScheduledAttendanceQrWhatsApp',
          cardId: card.cardId,
          staffId: card.staffId,
          workDate: input.workDate ?? null
        }
      });
      return { queueId: null, queuedAt: new Date().toISOString(), phone: null, deduped: false, skipped: true, skipReason: 'missing_phone' };
    }
    const now = new Date().toISOString();
    const queueId = crypto.randomUUID();
    const attachment = await writeAttendanceQrPng({ cardId: card.cardId, qrToken: String(card.qrToken || '') });
    const message = [
      'DAMAN POS',
      'كارت حضور الموظف',
      '',
      `الموظف: ${card.staffName}`,
      `الكود: ${String(input.employeeCode || card.staffId || '').trim() || card.cardId}`,
      input.shiftStart && input.shiftEnd ? `الشيفت: ${input.shiftStart} - ${input.shiftEnd}` : null,
      input.workDate ? `تاريخ العمل: ${input.workDate}` : null,
      input.pin ? `PIN: ${input.pin}` : null,
      `تاريخ الإصدار: ${new Date(now).toLocaleString('ar-EG')}`,
      '',
      'استخدم QR المرفق أو الكود أعلاه لتسجيل الحضور والانصراف من محطة الحضور المعتمدة.'
    ].filter(Boolean).join('\n');
    if (!message.trim()) {
      logRuntimeServiceEvent({
        service: 'WhatsApp Scheduler',
        criticality: 'background',
        severity: 'warning',
        recoverable: true,
        retryStrategy: 'skip this job and review message builder',
        message: 'Scheduled attendance QR job skipped because the generated message is empty.',
        context: {
          operation: 'queueScheduledAttendanceQrWhatsApp',
          cardId: card.cardId,
          staffId: card.staffId,
          workDate: input.workDate ?? null
        }
      });
      return { queueId: null, queuedAt: now, phone, deduped: false, skipped: true, skipReason: 'empty_message' };
    }
    const dedupeKey = String(input.deliveryKey || `employee_schedule_qr:${card.staffId}:${input.workDate || now.slice(0, 10)}:${input.shiftStart || '09:00'}:${input.shiftEnd || '17:00'}`).trim().toLowerCase();
    const scheduledAt = String(input.scheduledAt || now).trim() || now;
    const initialStatus = Date.parse(scheduledAt) > Date.parse(now) ? 'scheduled' : 'pending';
    const actorUserId = actorResolution.userId;
    const existing = db.prepare(`SELECT id, status FROM whatsapp_queue WHERE dedupe_key = ? AND status IN ('pending','scheduled','sending','retrying') LIMIT 1`).get(dedupeKey) as { id: string; status: string } | undefined;
    if (existing) return { queueId: existing.id, queuedAt: now, phone, deduped: true };
    const sql = `INSERT INTO whatsapp_queue (id, recipient_phone, recipient_name, entity_type, entity_id, message_type, message_body, actor_user_id, status, attempts_count, last_error, queued_at, processed_at, next_attempt_at, max_attempts, dedupe_key, attachment_path, attachment_caption, scheduled_at, locked_at, sent_at, failed_reason, source_module, employee_id, shift_date, shift_start_time) VALUES (?, ?, ?, 'staff_attendance', ?, 'employee_attendance_qr', ?, ?, ?, 0, NULL, ?, NULL, ?, 5, ?, ?, ?, ?, NULL, NULL, NULL, 'employee_schedule', ?, ?, ?)`;
    const params = [queueId, phone, card.staffName, card.staffId, message, actorUserId, initialStatus, now, scheduledAt, dedupeKey, attachment.filePath, message, scheduledAt, card.staffId, input.workDate ?? null, input.shiftStart ?? null];
    try {
      db.prepare(sql).run(...params);
    } catch (error) {
      console.error({
        operation: 'queueScheduledAttendanceQrWhatsApp',
        employeeId: card.staffId,
        scheduleId: dedupeKey,
        queuePayload: {
          queueId,
          recipientPhone: phone,
          recipientName: card.staffName,
          entityType: 'staff_attendance',
          entityId: card.staffId,
          messageType: 'employee_attendance_qr',
          actorUserId,
          status: initialStatus,
          sourceModule: 'employee_schedule',
          shiftDate: input.workDate ?? null,
          shiftStartTime: input.shiftStart ?? null
        },
        sql,
        params
      });
      throw error;
    }
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.card.whatsapp_scheduled', moduleKey: 'StaffAttendance', entityType: 'staff_identity_card', entityId: card.cardId, metadata: { queueId, phone, attachmentPath: attachment.filePath, workDate: input.workDate ?? null, shiftStart: input.shiftStart ?? null, shiftEnd: input.shiftEnd ?? null, appContext: input.appContext ?? null }, createdAt: now });
    return { queueId, queuedAt: now, phone, attachmentPath: attachment.filePath, deduped: false };
  }

  getAttendanceStatsToday() {
    const today = new Date().toISOString().slice(0, 10);
    return {
      scans: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_events_log WHERE source = 'qr_card_scanner' AND substr(created_at,1,10) = ?").get(today) as any)?.c ?? 0),
      blocked: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_events_log WHERE source = 'qr_card_scanner' AND enforcement_action = 'block' AND substr(created_at,1,10) = ?").get(today) as any)?.c ?? 0),
      fraud: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_fraud_flags WHERE status = 'open'").get() as any)?.c ?? 0),
      overrides: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_manager_overrides WHERE status = 'pending'").get() as any)?.c ?? 0),
      openSessions: Number((db.prepare("SELECT COUNT(*) as c FROM staff_attendance_sessions WHERE checked_out_at IS NULL").get() as any)?.c ?? 0)
    };
  }

  requestAttendanceDeviceTrust(input: { deviceKey: string; scannerLabel?: string | null; staffId?: string | null; actorUserId: string; reason?: string | null }) {
    const deviceKey = normalizeScannerDeviceKey(input.deviceKey);
    if (!deviceKey) throw new Error('تعذر تحديد هوية الجهاز. أعد تشغيل النظام أو تواصل مع المدير.');
    const label = normalizeScannerLabel(input.scannerLabel) || `Scanner ${deviceKey.slice(-8)}`;
    const now = new Date().toISOString();
    const existing = db.prepare(`SELECT id FROM attendance_scanner_devices WHERE lower(trim(device_key)) = ? LIMIT 1`).get(deviceKey) as { id: string } | undefined;
    if (existing) {
      db.prepare(`UPDATE attendance_scanner_devices SET label = COALESCE(NULLIF(?, ''), label), status = 'pending', trusted_at = NULL, trusted_by = NULL, last_seen_at = ?, updated_by = ? WHERE id = ?`).run(label, now, input.actorUserId, existing.id);
      return { deviceKey, status: 'pending', updatedAt: now };
    }
    db.prepare(`INSERT INTO attendance_scanner_devices (id, device_key, label, status, first_seen_at, last_seen_at, created_by) VALUES (?, ?, ?, 'pending', ?, ?, ?)`).run(crypto.randomUUID(), deviceKey, label, now, now, input.actorUserId);
    return { deviceKey, status: 'pending', createdAt: now };
  }

  approveAttendanceScannerDevice(input: { id: string; actorUserId: string }) {
    const row = db.prepare(`SELECT id, device_key as deviceKey FROM attendance_scanner_devices WHERE id = ? LIMIT 1`).get(String(input.id || '')) as { id: string; deviceKey: string } | undefined;
    if (!row) throw new Error('طلب اعتماد الجهاز غير موجود.');
    const now = new Date().toISOString();
    db.prepare(`UPDATE attendance_scanner_devices SET status = 'trusted', trusted_at = ?, trusted_by = ?, last_seen_at = ? WHERE id = ?`).run(now, input.actorUserId, now, row.id);
    return { id: row.id, deviceKey: row.deviceKey, status: 'trusted', trustedAt: now };
  }

  rejectAttendanceScannerDevice(input: { id: string; actorUserId: string }) {
    const row = db.prepare(`SELECT id, device_key as deviceKey FROM attendance_scanner_devices WHERE id = ? LIMIT 1`).get(String(input.id || '')) as { id: string; deviceKey: string } | undefined;
    if (!row) throw new Error('طلب اعتماد الجهاز غير موجود.');
    const now = new Date().toISOString();
    db.prepare(`UPDATE attendance_scanner_devices SET status = 'blocked', trusted_at = NULL, trusted_by = NULL, last_seen_at = ? WHERE id = ?`).run(now, row.id);
    return { id: row.id, deviceKey: row.deviceKey, status: 'blocked', rejectedAt: now };
  }

  getAttendanceIdentityOverview() {
    const devices = this.listAttendanceDevices();
    const credentials = db.prepare(`SELECT c.id, c.staff_id as staffId, s.name as staffName, c.method, c.qr_code as qrCode, c.status, c.created_at as createdAt FROM staff_attendance_credentials c JOIN staff s ON s.id = c.staff_id WHERE c.status = 'active' ORDER BY s.name ASC`).all();
    const mappings = db.prepare(`SELECT m.id, m.staff_id as staffId, s.name as staffName, m.device_id as deviceId, d.name as deviceName, m.external_staff_id as externalStaffId, m.status, m.created_at as createdAt FROM staff_biometric_device_mappings m JOIN staff s ON s.id = m.staff_id JOIN attendance_devices d ON d.id = m.device_id WHERE m.status = 'active' ORDER BY d.name ASC, s.name ASC`).all();
    const recentLogs = db.prepare(`SELECT l.id, l.device_id as deviceId, d.name as deviceName, l.external_staff_id as externalStaffId, l.direction, l.occurred_at as occurredAt, l.processed, l.processing_error as processingError, l.attendance_session_id as attendanceSessionId FROM biometric_attendance_logs l LEFT JOIN attendance_devices d ON d.id = l.device_id ORDER BY l.occurred_at DESC LIMIT 30`).all();
    const flags = db.prepare(`SELECT f.id, f.staff_id as staffId, s.name as staffName, f.severity, f.code, f.message, f.status, COALESCE(f.risk_score, CASE f.severity WHEN 'critical' THEN 90 WHEN 'warning' THEN 45 ELSE 10 END) as riskScore, COALESCE(f.enforcement_action, 'review') as enforcementAction, f.created_at as createdAt FROM attendance_fraud_flags f JOIN staff s ON s.id = f.staff_id WHERE f.status = 'open' ORDER BY COALESCE(f.risk_score, CASE f.severity WHEN 'critical' THEN 90 WHEN 'warning' THEN 45 ELSE 10 END) DESC, f.created_at DESC LIMIT 30`).all();
    const cards = this.listAttendanceQrCards();
    const scannerDevices = db.prepare(`SELECT id, device_key as deviceKey, label, status, first_seen_at as firstSeenAt, last_seen_at as lastSeenAt, trusted_at as trustedAt FROM attendance_scanner_devices ORDER BY last_seen_at DESC LIMIT 50`).all();
    return { devices, credentials, cards, scannerDevices, mappings, recentLogs, flags };
  }

  listAttendanceDesk() {
    return this.listStaff().map((row: any) => ({
      ...row,
      attendanceStatus: row.attendanceStatus ?? (row.activeShiftId ? 'SHIFT_OPEN' : row.activeAttendanceOnlyId ? 'ATTENDANCE_OPEN' : 'ABSENT'),
      currentAttendanceSessionId: row.currentAttendanceSessionId ?? row.activeShiftId ?? row.activeAttendanceOnlyId ?? null,
      currentAttendanceMode: row.currentAttendanceMode ?? (row.activeShiftId ? 'cashbox_shift' : row.activeAttendanceOnlyId ? 'attendance_only' : 'none')
    }));
  }

  listActiveStaffSessions() {
    const shifts = this.shiftEngineService.listActiveStaffSessions();
    const attendanceOnly = db.prepare(`
      SELECT a.id as id, a.staff_id as staffId, s.name as staffName, s.role,
             NULL as cashboxId, NULL as cashboxName,
             a.checked_in_at as openedAt,
             'attendance_only' as mode,
             CAST((julianday('now') - julianday(a.checked_in_at)) * 24 * 60 AS INTEGER) as minutesOpen
      FROM staff_attendance_sessions a
      JOIN staff s ON s.id = a.staff_id
      WHERE a.checked_out_at IS NULL
      ORDER BY a.checked_in_at DESC
    `).all();
    return [...(Array.isArray(shifts) ? shifts : []), ...attendanceOnly];
  }

  closeShift(input: { staffId: string; closingAmount: number; actorUserId: string; reason?: string | null; shiftId?: string | null; cashboxId?: string | null }) {
    return this.shiftEngineService.closeShift(input);
  }

  attachOpenShift(input: { staffId: string; shiftId: string; actorUserId: string; reason?: string | null }) {
    return this.shiftEngineService.attachOpenShift(input);
  }

  assignToCashbox(input: { staffId: string; cashboxId: string; actorUserId: string; note?: string | null; reason?: string | null }) {
    return this.shiftEngineService.assignCashbox({ ...input, reason: input.reason ?? input.note ?? null });
  }

  assignToShift(input: { staffId: string; shiftId: string; actorUserId: string; note?: string | null; reason?: string | null }) {
    return this.shiftEngineService.attachOpenShift({ ...input, reason: input.reason ?? input.note ?? null });
  }

  getAttendanceOperationsLiveControl(input: { limit?: number } = {}) {
    const limit = Math.max(20, Math.min(200, Number(input.limit ?? 80)));
    // V8.7.6: Live Control must count the same unified attendance surface as the UI.
    // Cashbox shifts and attendance-only sessions are both valid open attendance sessions.
    const activeSessions = this.listActiveStaffSessions().slice(0, limit);
    const recentEvents = db.prepare(
      "SELECT e.id, e.staff_id as staffId, s.name as staffName, e.event_type as eventType, e.source, e.direction, e.risk_score as riskScore, e.enforcement_action as enforcementAction, e.device_id as deviceId, e.message, e.created_at as createdAt FROM attendance_events_log e LEFT JOIN staff s ON s.id = e.staff_id ORDER BY e.created_at DESC LIMIT ?"
    ).all(limit);
    const pendingOverrides = db.prepare(
      "SELECT o.id, o.decision_id as decisionId, o.staff_id as staffId, s.name as staffName, o.attendance_session_id as attendanceSessionId, o.request_reason as requestReason, o.status, o.risk_score as riskScore, o.requested_action as requestedAction, o.created_at as createdAt FROM attendance_manager_overrides o JOIN staff s ON s.id = o.staff_id WHERE o.status = 'pending' ORDER BY o.created_at ASC LIMIT ?"
    ).all(limit);
    const fraudAlerts = db.prepare(
      "SELECT f.id, f.staff_id as staffId, s.name as staffName, f.severity, f.code, f.message, COALESCE(f.risk_score, 0) as riskScore, COALESCE(f.enforcement_action, 'review') as enforcementAction, f.status, f.created_at as createdAt FROM attendance_fraud_flags f JOIN staff s ON s.id = f.staff_id WHERE f.status = 'open' ORDER BY COALESCE(f.risk_score, 0) DESC, f.created_at DESC LIMIT ?"
    ).all(limit);
    const devices = db.prepare(
      "SELECT id, device_key as deviceKey, label, status, first_seen_at as firstSeenAt, last_seen_at as lastSeenAt, trusted_at as trustedAt, last_ip as lastIp, app_instance_id as appInstanceId FROM attendance_scanner_devices ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'trusted' THEN 1 ELSE 2 END, last_seen_at DESC LIMIT ?"
    ).all(limit);
    const today = new Date().toISOString().slice(0,10);
    const summary = {
      activeCount: activeSessions.length,
      pendingOverrides: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_manager_overrides WHERE status = 'pending'").get() as any)?.c ?? 0),
      openFraudFlags: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_fraud_flags WHERE status = 'open'").get() as any)?.c ?? 0),
      todayBlocked: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_events_log WHERE enforcement_action = 'block' AND substr(created_at,1,10) = ?").get(today) as any)?.c ?? 0),
      todayScans: Number((db.prepare("SELECT COUNT(*) as c FROM attendance_events_log WHERE substr(created_at,1,10) = ?").get(today) as any)?.c ?? 0)
    };
    return { summary, activeSessions, recentEvents, pendingOverrides, fraudAlerts, devices, generatedAt: new Date().toISOString() };
  }

  requestAttendanceManagerOverride(input: { decisionId?: string | null; staffId: string; attendanceSessionId?: string | null; reason: string; requestedAction?: string | null; actorUserId: string }) {
    const staff = this.getStaff(String(input.staffId || ''), { requireActive: false });
    const reason = String(input.reason || '').trim();
    if (reason.length < 5) throw new Error('سبب طلب override مطلوب وواضح');
    const decision = input.decisionId ? db.prepare("SELECT id, risk_score as riskScore, action, reason FROM attendance_enforcement_decisions WHERE id = ? LIMIT 1").get(String(input.decisionId)) as any : null;
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO attendance_manager_overrides (id, decision_id, staff_id, attendance_session_id, request_reason, requested_action, risk_score, status, requested_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)").run(id, input.decisionId ?? null, staff.id, input.attendanceSessionId ?? null, reason, String(input.requestedAction || 'allow_once'), Number(decision?.riskScore ?? 0), input.actorUserId, now);
    db.prepare("INSERT INTO attendance_events_log (id, staff_id, attendance_session_id, event_type, source, direction, risk_score, enforcement_action, device_id, credential_id, message, metadata_json, created_by, created_at) VALUES (?, ?, ?, 'override_requested', 'manual', NULL, ?, 'approval_required', NULL, NULL, ?, ?, ?, ?)").run(crypto.randomUUID(), staff.id, input.attendanceSessionId ?? null, Number(decision?.riskScore ?? 0), reason, JSON.stringify({ overrideId: id, decisionId: input.decisionId ?? null, requestedAction: input.requestedAction ?? 'allow_once' }), input.actorUserId, now);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.attendance.override.requested', moduleKey: 'StaffAttendance', entityType: 'attendance_manager_override', entityId: id, metadata: { staffId: staff.id, staffName: staff.name, reason, decisionId: input.decisionId ?? null }, createdAt: now });
    return { id, status: 'pending', createdAt: now };
  }

  resolveAttendanceManagerOverride(input: { overrideId: string; decision: 'approved' | 'rejected'; resolutionNote?: string | null; actorUserId: string }) {
    const override = db.prepare("SELECT id, staff_id as staffId, attendance_session_id as attendanceSessionId, status, request_reason as requestReason, requested_action as requestedAction, risk_score as riskScore FROM attendance_manager_overrides WHERE id = ? LIMIT 1").get(String(input.overrideId || '')) as any;
    if (!override) throw new Error('طلب override غير موجود');
    if (override.status !== 'pending') throw new Error('طلب override تم حسمه بالفعل');
    const decision = input.decision === 'approved' ? 'approved' : 'rejected';
    const now = new Date().toISOString();
    db.prepare("UPDATE attendance_manager_overrides SET status = ?, resolved_by = ?, resolved_at = ?, resolution_note = ? WHERE id = ?").run(decision, input.actorUserId, now, input.resolutionNote?.trim() || null, override.id);
    db.prepare("INSERT INTO attendance_events_log (id, staff_id, attendance_session_id, event_type, source, direction, risk_score, enforcement_action, device_id, credential_id, message, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, 'manual', NULL, ?, ?, NULL, NULL, ?, ?, ?, ?)").run(crypto.randomUUID(), override.staffId, override.attendanceSessionId ?? null, decision === 'approved' ? 'override_approved' : 'override_rejected', Number(override.riskScore ?? 0), decision === 'approved' ? 'allow' : 'block', input.resolutionNote?.trim() || override.requestReason, JSON.stringify({ overrideId: override.id, requestedAction: override.requestedAction }), input.actorUserId, now);
    this.auditService.record({ actorUserId: input.actorUserId, actionType: decision === 'approved' ? 'staff.attendance.override.approved' : 'staff.attendance.override.rejected', moduleKey: 'StaffAttendance', entityType: 'attendance_manager_override', entityId: override.id, metadata: { staffId: override.staffId, requestedAction: override.requestedAction }, createdAt: now });
    return { id: override.id, status: decision, resolvedAt: now };
  }

  listAttendancePayrollRisks(input: { from?: string; to?: string } = {}) {
    const period = normalizePeriod(input.from, input.to);
    const rows = db.prepare("SELECT s.id as staffId, s.name as staffName, COUNT(DISTINCT f.id) as fraudFlags, SUM(CASE WHEN COALESCE(f.enforcement_action,'review') IN ('block','approval_required') THEN 1 ELSE 0 END) as blockingFlags, MAX(COALESCE(f.risk_score,0)) as maxRiskScore, COUNT(DISTINCT o.id) as pendingOverrides FROM staff s LEFT JOIN attendance_fraud_flags f ON f.staff_id = s.id AND f.created_at BETWEEN ? AND ? AND f.status = 'open' LEFT JOIN attendance_manager_overrides o ON o.staff_id = s.id AND o.created_at BETWEEN ? AND ? AND o.status = 'pending' GROUP BY s.id, s.name HAVING fraudFlags > 0 OR pendingOverrides > 0 ORDER BY blockingFlags DESC, maxRiskScore DESC, s.name ASC").all(period.fromIso, period.toIso, period.fromIso, period.toIso);
    return { period: { from: period.from, to: period.to }, rows };
  }

}
