import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { AttendanceEngineService } from './attendance-engine.service.js';

export type StaffIntelligenceSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type StaffIntelligenceEnforcement = 'alert' | 'approval_required' | 'block';
export type StaffIntelligenceActionStatus = 'active' | 'approved' | 'rejected' | 'resolved' | 'auto_resolved';

export type StaffIntelligenceDecision = {
  ruleKey: string;
  title: string;
  description: string;
  severity: StaffIntelligenceSeverity;
  enforcementLevel: StaffIntelligenceEnforcement;
  recommendation: string;
  payload?: Record<string, unknown>;
};

export type StaffIntelligenceSnapshot = {
  id: string;
  staffId: string;
  staffName?: string | null;
  periodStart: string;
  periodEnd: string;
  totalSales: number;
  totalHours: number;
  salaryCost: number;
  performanceScore: number;
  efficiencyScore: number;
  riskScore: number;
  flags: string[];
  insights: string[];
  decisions: StaffIntelligenceDecision[];
  formulaVersion: string;
  createdAt: string;
};

export type StaffIntelligenceActionRow = {
  id: string;
  staffId?: string | null;
  staffName?: string | null;
  ruleKey: string;
  title: string;
  description: string;
  severity: StaffIntelligenceSeverity;
  enforcementLevel: StaffIntelligenceEnforcement;
  status: StaffIntelligenceActionStatus;
  periodStart?: string | null;
  periodEnd?: string | null;
  decision?: StaffIntelligenceDecision | null;
  createdAt: string;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
};

const FORMULA_VERSION = 'workforce-intelligence-v8.4-shift-attendance-v1';

function round(value: unknown, digits = 2) {
  const number = Number(value ?? 0);
  if (!Number.isFinite(number)) return 0;
  const factor = 10 ** digits;
  return Math.round((number + Number.EPSILON) * factor) / factor;
}

function parseJsonArray(value: unknown): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function parseDecision(value: unknown): StaffIntelligenceDecision | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed as StaffIntelligenceDecision : null;
  } catch {
    return null;
  }
}

function parseDateMs(value: unknown) {
  if (!value) return NaN;
  const raw = String(value);
  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z';
  return new Date(normalized).getTime();
}

function normalizePeriod(input: { from?: string; to?: string }) {
  const now = new Date();
  let from = String(input.from || new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)).slice(0, 10);
  let to = String(input.to || now.toISOString().slice(0, 10)).slice(0, 10);
  if (new Date(`${from}T00:00:00.000Z`).getTime() > new Date(`${to}T00:00:00.000Z`).getTime()) {
    const tmp = from; from = to; to = tmp;
  }
  return { from, to, fromIso: `${from}T00:00:00.000Z`, toIso: `${to}T23:59:59.999Z` };
}

export class StaffIntelligenceService {
  private readonly attendanceEngineService: AttendanceEngineService;

  constructor(private readonly auditService = new AuditService()) {
    this.attendanceEngineService = new AttendanceEngineService();
  }

  private getSales(staffId: string, fromIso: string, toIso: string) {
    const row = db.prepare(`
      SELECT COUNT(*) as count, COALESCE(SUM(total), 0) as total, MAX(created_at) as lastSaleAt
      FROM sales
      WHERE staff_id = ? AND status = 'posted' AND created_at >= ? AND created_at <= ?
    `).get(staffId, fromIso, toIso) as any;
    return { count: Number(row?.count || 0), total: round(row?.total || 0), lastSaleAt: row?.lastSaleAt ?? null };
  }

  private getHours(staffId: string, from: string, to: string) {
    const cfg = db.prepare(`
      SELECT COALESCE(NULLIF(cfg.working_days_per_month, 0), 26) as workingDaysPerMonth,
             COALESCE(NULLIF(cfg.working_hours_per_day, 0), 8) as workingHoursPerDay
      FROM staff s
      LEFT JOIN staff_salary_configs cfg ON cfg.staff_id = s.id
      WHERE s.id = ?
      LIMIT 1
    `).get(staffId) as any;
    const attendance = this.attendanceEngineService.getStaffAttendance({
      staffId,
      from,
      to,
      workingDaysPerMonth: Number(cfg?.workingDaysPerMonth || 26),
      workingHoursPerDay: Number(cfg?.workingHoursPerDay || 8),
      includeTestShifts: false,
      debug: true
    });
    return {
      hours: attendance.hoursWorked,
      openShifts: attendance.openShiftCount,
      shiftCount: attendance.shiftCount,
      issues: attendance.issues.length,
      criticalIssues: attendance.issues.filter((issue) => issue.severity === 'error').length
    };
  }

  private getSalaryCost(staffId: string, from: string, to: string) {
    const payroll = db.prepare(`
      SELECT COALESCE(SUM(net_salary), 0) as total
      FROM staff_payroll_items i
      JOIN staff_payroll_runs r ON r.id = i.run_id
      WHERE i.staff_id = ?
        AND r.period_start >= ?
        AND r.period_end <= ?
        AND r.status IN ('approved', 'paid')
    `).get(staffId, from, to) as any;
    const approvedCost = round(payroll?.total || 0);
    if (approvedCost > 0) return approvedCost;
    const fallback = db.prepare(`
      SELECT COALESCE(cfg.base_salary, s.base_salary, 0) as baseSalary,
             COALESCE(NULLIF(cfg.working_days_per_month, 0), 26) as workingDaysPerMonth
      FROM staff s
      LEFT JOIN staff_salary_configs cfg ON cfg.staff_id = s.id
      WHERE s.id = ?
      LIMIT 1
    `).get(staffId) as any;
    const baseSalary = Number(fallback?.baseSalary || 0);
    const workingDays = Math.max(1, Number(fallback?.workingDaysPerMonth || 26));
    const days = Math.max(1, Math.floor((new Date(`${to}T00:00:00.000Z`).getTime() - new Date(`${from}T00:00:00.000Z`).getTime()) / 86400000) + 1);
    return round((baseSalary / workingDays) * Math.min(days, workingDays));
  }

  calculateStaff(input: { staffId: string; from?: string; to?: string }): StaffIntelligenceSnapshot {
    const { from, to, fromIso, toIso } = normalizePeriod(input);
    const staff = db.prepare(`SELECT id, name, status FROM staff WHERE id = ? LIMIT 1`).get(input.staffId) as any;
    if (!staff) throw new Error('الموظف غير موجود');
    const sales = this.getSales(input.staffId, fromIso, toIso);
    const attendance = this.getHours(input.staffId, from, to);
    const salaryCost = this.getSalaryCost(input.staffId, from, to);
    const activeContext = db.prepare(`
      SELECT ssa.shift_id as shiftId, cba.cashbox_id as cashboxId
      FROM staff s
      LEFT JOIN staff_shift_assignments ssa ON ssa.staff_id = s.id AND ssa.released_at IS NULL
      LEFT JOIN staff_cashbox_assignments cba ON cba.staff_id = s.id AND cba.released_at IS NULL
      WHERE s.id = ? LIMIT 1
    `).get(input.staffId) as any;

    const performanceScore = attendance.hours > 0 ? round(sales.total / attendance.hours) : 0;
    const efficiencyScore = salaryCost > 0 ? round(sales.total / salaryCost, 3) : 0;
    const flags: string[] = [];
    const insights: string[] = [];
    const decisions: StaffIntelligenceDecision[] = [];

    const pushDecision = (decision: StaffIntelligenceDecision) => {
      decisions.push(decision);
      flags.push(decision.ruleKey);
      insights.push(decision.description);
    };

    if (staff.status !== 'active') {
      pushDecision({ ruleKey: 'STAFF_NOT_ACTIVE', title: 'موظف غير نشط', description: 'الموظف ليس نشطًا. أي تشغيل أو بيع عليه لازم يتمنع.', severity: 'high', enforcementLevel: 'block', recommendation: 'راجع الحالة أو أعد تنشيطه رسميًا.' });
    }
    if (attendance.criticalIssues > 0) {
      pushDecision({ ruleKey: 'ATTENDANCE_VALIDATION_FAILED', title: 'حضور غير موثوق', description: 'محرك الحضور اكتشف جلسات متداخلة أو غير صالحة. لا تعتمد مرتب أو قرار أداء قبل التصحيح.', severity: 'critical', enforcementLevel: 'approval_required', recommendation: 'افتح Debug الحضور وراجع الشيفتات المكسورة.', payload: { issues: attendance.issues, criticalIssues: attendance.criticalIssues } });
    }
    if (staff.status === 'active' && activeContext?.cashboxId && !activeContext?.shiftId) {
      pushDecision({ ruleKey: 'CASHBOX_WITHOUT_SHIFT', title: 'خزنة بلا شيفت', description: 'الموظف مسؤول عن خزنة بدون شيفت مفتوح. ده خطر رقابي مباشر.', severity: 'critical', enforcementLevel: 'block', recommendation: 'افتح أو اربط شيفت قبل أي حركة خزنة.', payload: { cashboxId: activeContext.cashboxId } });
    }
    if (staff.status === 'active' && !activeContext?.shiftId) {
      pushDecision({ ruleKey: 'NO_SHIFT_ACTIVE_STAFF', title: 'موظف نشط بلا شيفت', description: 'الموظف نشط لكن ليس له شيفت. لا يصح تسجيل مبيعات عليه.', severity: 'medium', enforcementLevel: 'approval_required', recommendation: 'افتح شيفت أو غيّر حالته إلى غير نشط.' });
    }
    if (salaryCost > 0 && sales.total > 0 && sales.total < salaryCost) {
      pushDecision({ ruleKey: 'LOSS_MAKER', title: 'تكلفة أعلى من الإيراد', description: 'تكلفة الموظف في الفترة أعلى من إيراده المسجل.', severity: 'high', enforcementLevel: 'approval_required', recommendation: 'راجع توزيع الشيفتات أو المرتب أو سبب ضعف الإيراد.', payload: { sales: sales.total, salaryCost } });
    }
    if (attendance.hours > 0 && attendance.hours < 40 && performanceScore > 100) {
      pushDecision({ ruleKey: 'UNDERUTILIZED_HIGH_PERFORMER', title: 'موظف قوي غير مستغل', description: 'إنتاجية الموظف عالية لكن ساعات عمله قليلة.', severity: 'low', enforcementLevel: 'alert', recommendation: 'زود له شيفتات في أوقات الذروة بدل موظفين أقل كفاءة.', payload: { hours: attendance.hours, performanceScore } });
    }
    if (sales.total > 0 && attendance.hours < 2) {
      pushDecision({ ruleKey: 'SALES_WITH_LOW_HOURS', title: 'مبيعات مع ساعات شبه معدومة', description: 'فيه مبيعات مسجلة على الموظف مع ساعات تشغيل قليلة جدًا. احتمال ربط خاطئ أو تلاعب.', severity: 'critical', enforcementLevel: 'approval_required', recommendation: 'راجع الفواتير والشيفت قبل اعتماد أي مرتب أو تسوية.', payload: { sales: sales.total, hours: attendance.hours } });
    }

    const riskScore = round(decisions.reduce((sum, item) => sum + (item.severity === 'critical' ? 40 : item.severity === 'high' ? 25 : item.severity === 'medium' ? 15 : item.severity === 'low' ? 5 : 1), 0));
    return {
      id: crypto.randomUUID(),
      staffId: input.staffId,
      staffName: staff.name,
      periodStart: from,
      periodEnd: to,
      totalSales: sales.total,
      totalHours: attendance.hours,
      salaryCost,
      performanceScore,
      efficiencyScore,
      riskScore,
      flags: Array.from(new Set(flags)),
      insights: Array.from(new Set(insights)),
      decisions,
      formulaVersion: FORMULA_VERSION,
      createdAt: new Date().toISOString()
    };
  }

  createSnapshot(input: { staffId: string; from?: string; to?: string; actorUserId?: string }) {
    const snapshot = this.calculateStaff(input);
    return withTransaction(() => {
      db.prepare(`
        INSERT INTO staff_intelligence_snapshots (id, staff_id, period_start, period_end, total_sales, total_hours, salary_cost, performance_score, efficiency_score, risk_score, flags_json, insights_json, decisions_json, formula_version, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(snapshot.id, snapshot.staffId, snapshot.periodStart, snapshot.periodEnd, snapshot.totalSales, snapshot.totalHours, snapshot.salaryCost, snapshot.performanceScore, snapshot.efficiencyScore, snapshot.riskScore, JSON.stringify(snapshot.flags), JSON.stringify(snapshot.insights), JSON.stringify(snapshot.decisions), snapshot.formulaVersion, snapshot.createdAt);
      for (const decision of snapshot.decisions) this.upsertAction(snapshot, decision);
      if (input.actorUserId) {
        this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.intelligence.snapshot_created', moduleKey: 'sales_staff', entityType: 'staff_intelligence_snapshot', entityId: snapshot.id, metadata: { staffId: snapshot.staffId, periodStart: snapshot.periodStart, periodEnd: snapshot.periodEnd, decisions: snapshot.decisions.length, riskScore: snapshot.riskScore }, createdAt: snapshot.createdAt });
      }
      return snapshot;
    });
  }

  generateActions(input: { from?: string; to?: string; actorUserId?: string }) {
    const staffIds = (db.prepare(`SELECT id FROM staff ORDER BY name ASC`).all() as Array<{ id: string }>).map((row) => row.id);
    const snapshots = staffIds.map((staffId) => this.createSnapshot({ staffId, from: input.from, to: input.to, actorUserId: input.actorUserId }));
    const activeActions = this.listActions({ status: 'active' });
    return { snapshots, actions: activeActions, generatedAt: new Date().toISOString() };
  }

  private upsertAction(snapshot: StaffIntelligenceSnapshot, decision: StaffIntelligenceDecision) {
    const existing = db.prepare(`SELECT id FROM staff_intelligence_actions WHERE staff_id = ? AND rule_key = ? AND status = 'active' LIMIT 1`).get(snapshot.staffId, decision.ruleKey) as any;
    if (existing?.id) {
      db.prepare(`
        UPDATE staff_intelligence_actions
        SET title = ?, description = ?, severity = ?, enforcement_level = ?, period_start = ?, period_end = ?, source_snapshot_id = ?, decision_json = ?, created_at = ?
        WHERE id = ?
      `).run(decision.title, decision.description, decision.severity, decision.enforcementLevel, snapshot.periodStart, snapshot.periodEnd, snapshot.id, JSON.stringify(decision), snapshot.createdAt, existing.id);
      return existing.id;
    }
    const actionId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO staff_intelligence_actions (id, staff_id, rule_key, title, description, severity, enforcement_level, status, period_start, period_end, source_snapshot_id, decision_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
    `).run(actionId, snapshot.staffId, decision.ruleKey, decision.title, decision.description, decision.severity, decision.enforcementLevel, snapshot.periodStart, snapshot.periodEnd, snapshot.id, JSON.stringify(decision), snapshot.createdAt);
    return actionId;
  }

  listActions(input: { staffId?: string; status?: StaffIntelligenceActionStatus | 'all'; severity?: StaffIntelligenceSeverity | 'all' } = {}): StaffIntelligenceActionRow[] {
    const filters: string[] = [];
    const values: string[] = [];
    if (input.staffId) { filters.push('a.staff_id = ?'); values.push(input.staffId); }
    if (input.status && input.status !== 'all') { filters.push('a.status = ?'); values.push(input.status); }
    if (input.severity && input.severity !== 'all') { filters.push('a.severity = ?'); values.push(input.severity); }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    return (db.prepare(`
      SELECT a.id, a.staff_id as staffId, s.name as staffName, a.rule_key as ruleKey, a.title, a.description,
             a.severity, a.enforcement_level as enforcementLevel, a.status,
             a.period_start as periodStart, a.period_end as periodEnd, a.decision_json as decisionJson,
             a.created_at as createdAt, a.resolved_at as resolvedAt, a.resolved_by as resolvedBy, a.resolution_note as resolutionNote
      FROM staff_intelligence_actions a
      LEFT JOIN staff s ON s.id = a.staff_id
      ${where}
      ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END, a.created_at DESC
    `).all(...values) as any[]).map((row) => ({
      id: row.id,
      staffId: row.staffId ?? null,
      staffName: row.staffName ?? null,
      ruleKey: row.ruleKey,
      title: row.title,
      description: row.description,
      severity: row.severity,
      enforcementLevel: row.enforcementLevel,
      status: row.status,
      periodStart: row.periodStart ?? null,
      periodEnd: row.periodEnd ?? null,
      decision: parseDecision(row.decisionJson),
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt ?? null,
      resolvedBy: row.resolvedBy ?? null,
      resolutionNote: row.resolutionNote ?? null
    }));
  }

  resolveAction(input: { actionId: string; status?: 'approved' | 'rejected' | 'resolved'; note?: string | null; actorUserId: string }) {
    const nextStatus = input.status || 'resolved';
    const now = new Date().toISOString();
    return withTransaction(() => {
      const action = db.prepare(`SELECT * FROM staff_intelligence_actions WHERE id = ? LIMIT 1`).get(input.actionId) as any;
      if (!action) throw new Error('قرار الذكاء غير موجود');
      if (action.status !== 'active') throw new Error('هذا القرار تم التعامل معه بالفعل');
      db.prepare(`UPDATE staff_intelligence_actions SET status = ?, resolved_at = ?, resolved_by = ?, resolution_note = ? WHERE id = ?`).run(nextStatus, now, input.actorUserId, input.note || null, input.actionId);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: `staff.intelligence.action.${nextStatus}`, moduleKey: 'sales_staff', entityType: 'staff_intelligence_action', entityId: input.actionId, metadata: { ruleKey: action.rule_key, staffId: action.staff_id, note: input.note || null }, createdAt: now });
      return { actionId: input.actionId, status: nextStatus, resolvedAt: now };
    });
  }

  assertNoBlockingActions(staffId: string, context: string) {
    const blocking = this.listActions({ staffId, status: 'active' }).filter((action) => action.enforcementLevel === 'block');
    if (blocking.length) {
      const titles = blocking.map((item) => item.title).join('، ');
      throw new Error(`تم منع ${context}: توجد قرارات ذكاء حاسمة على الموظف (${titles})`);
    }
  }

  latestSnapshotForStaff(staffId: string): StaffIntelligenceSnapshot | null {
    const row = db.prepare(`
      SELECT sn.id, sn.staff_id as staffId, s.name as staffName, sn.period_start as periodStart, sn.period_end as periodEnd,
             sn.total_sales as totalSales, sn.total_hours as totalHours, sn.salary_cost as salaryCost,
             sn.performance_score as performanceScore, sn.efficiency_score as efficiencyScore, sn.risk_score as riskScore,
             sn.flags_json as flagsJson, sn.insights_json as insightsJson, sn.decisions_json as decisionsJson,
             sn.formula_version as formulaVersion, sn.created_at as createdAt
      FROM staff_intelligence_snapshots sn
      LEFT JOIN staff s ON s.id = sn.staff_id
      WHERE sn.staff_id = ?
      ORDER BY sn.created_at DESC
      LIMIT 1
    `).get(staffId) as any;
    if (!row) return null;
    let decisions: StaffIntelligenceDecision[] = [];
    try { decisions = JSON.parse(String(row.decisionsJson || '[]')); } catch { decisions = []; }
    return {
      id: row.id,
      staffId: row.staffId,
      staffName: row.staffName ?? null,
      periodStart: row.periodStart,
      periodEnd: row.periodEnd,
      totalSales: round(row.totalSales),
      totalHours: round(row.totalHours),
      salaryCost: round(row.salaryCost),
      performanceScore: round(row.performanceScore),
      efficiencyScore: round(row.efficiencyScore, 3),
      riskScore: round(row.riskScore),
      flags: parseJsonArray(row.flagsJson),
      insights: parseJsonArray(row.insightsJson),
      decisions,
      formulaVersion: row.formulaVersion || FORMULA_VERSION,
      createdAt: row.createdAt
    };
  }
}
