import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { CashboxControlService } from './cashbox-control.service.js';

export type StaffOperationalState = 'READY' | 'NO_SHIFT' | 'NO_CASHBOX' | 'IDLE' | 'BLOCKED';

type StaffSummary = { id: string; name: string; role: string; status: string; userId: string | null };

type ActiveContext = {
  staffId: string;
  staffName: string;
  role: string;
  staffStatus: string;
  userId: string | null;
  shiftId: string | null;
  shiftStatus: string | null;
  cashboxId: string | null;
  cashboxName: string | null;
  openedAt: string | null;
  assignedAt: string | null;
  shiftClosedAt?: string | null;
  isTestShift?: boolean;
  disciplineMode?: string | null;
  minCloseMinutes?: number;
  activeMinutes?: number;
  sessionLabel?: string;
  roleLabel?: string;
  staffDisplayName?: string;
  attendanceStatus?: 'present' | 'absent' | 'blocked';
  state: StaffOperationalState;
  canSell: boolean;
  canHandleCash: boolean;
  blockers: string[];
  nextActions: string[];
};

function nowIso() { return new Date().toISOString(); }
function required(value: unknown, message: string) {
  const text = String(value ?? '').trim();
  if (!text) throw new Error(message);
  return text;
}

const ROLE_LABELS: Record<string, string> = { sales: 'مبيعات', cashier: 'كاشير', shift_lead: 'مسؤول شيفت', technician: 'فني', manager: 'مدير', other: 'أخرى' };
function minutesBetween(start?: string | null, end?: string | null) {
  if (!start) return 0;
  const startMs = new Date(start).getTime();
  const endMs = end ? new Date(end).getTime() : Date.now();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  return Math.round((endMs - startMs) / 60000);
}

export class ShiftEngineService {
  constructor(private readonly auditService = new AuditService(), private readonly cashboxControlService = new CashboxControlService()) {}

  private getStaff(staffId: string): StaffSummary {
    const staff = db.prepare(`
      SELECT id, name, role, status, user_id as userId
      FROM staff
      WHERE id = ?
      LIMIT 1
    `).get(staffId) as StaffSummary | undefined;
    if (!staff) throw new Error('الموظف غير موجود');
    return staff;
  }

  getActiveContext(staffId: string): ActiveContext {
    const staff = this.getStaff(staffId);
    const shift = db.prepare(`
      SELECT ssa.shift_id as shiftId, ssa.assigned_at as assignedAt,
             ds.status as shiftStatus, ds.cashbox_id as shiftCashboxId, ds.opened_at as openedAt, ds.closed_at as shiftClosedAt,
             COALESCE(ds.is_test_shift, 0) as isTestShift, COALESCE(ds.discipline_mode, 'production') as disciplineMode,
             COALESCE(ds.min_close_minutes, 15) as minCloseMinutes, cb.name as shiftCashboxName
      FROM staff_shift_assignments ssa
      JOIN drawer_sessions ds ON ds.id = ssa.shift_id
      LEFT JOIN cashboxes cb ON cb.id = ds.cashbox_id
      WHERE ssa.staff_id = ? AND ssa.released_at IS NULL
      ORDER BY ssa.assigned_at DESC
      LIMIT 1
    `).get(staffId) as any;

    const cashbox = db.prepare(`
      SELECT sca.cashbox_id as cashboxId, sca.assigned_at as assignedAt, cb.name as cashboxName
      FROM staff_cashbox_assignments sca
      LEFT JOIN cashboxes cb ON cb.id = sca.cashbox_id
      WHERE sca.staff_id = ? AND sca.released_at IS NULL
      ORDER BY sca.assigned_at DESC
      LIMIT 1
    `).get(staffId) as any;

    const blockers: string[] = [];
    let state: StaffOperationalState = 'READY';
    if (staff.status !== 'active') {
      state = 'BLOCKED';
      blockers.push('الموظف غير نشط أو موقوف');
    } else if (!shift?.shiftId || shift?.shiftStatus !== 'open') {
      state = 'NO_SHIFT';
      blockers.push('لا يوجد شيفت مفتوح مربوط بالموظف');
    } else if (!cashbox?.cashboxId) {
      state = 'NO_CASHBOX';
      blockers.push('لا توجد خزنة مسؤولة مربوطة بالشيفت');
    }

    const nextActions = state === 'BLOCKED'
      ? ['reactivate_staff']
      : state === 'NO_SHIFT'
        ? ['check_in_open_shift']
        : state === 'NO_CASHBOX'
          ? ['assign_cashbox']
          : ['check_out_close_shift'];

    const roleLabel = ROLE_LABELS[staff.role] ?? staff.role;
    const activeMinutes = minutesBetween(shift?.openedAt ?? null, shift?.shiftClosedAt ?? null);
    const staffDisplayName = staff.name + " (" + roleLabel + ")";
    const sessionLabel = shift?.shiftId ? staffDisplayName + " — " + (shift?.shiftCashboxName ?? cashbox?.cashboxName ?? "خزنة غير محددة") : staffDisplayName + " — غير حاضر";

    return {
      staffId: staff.id,
      staffName: staff.name,
      role: staff.role,
      staffStatus: staff.status,
      userId: staff.userId ?? null,
      shiftId: shift?.shiftId ?? null,
      shiftStatus: shift?.shiftStatus ?? null,
      cashboxId: cashbox?.cashboxId ?? null,
      cashboxName: cashbox?.cashboxName ?? shift?.shiftCashboxName ?? null,
      openedAt: shift?.openedAt ?? null,
      assignedAt: shift?.assignedAt ?? cashbox?.assignedAt ?? null,
      shiftClosedAt: shift?.shiftClosedAt ?? null,
      isTestShift: Number(shift?.isTestShift ?? 0) === 1 || shift?.disciplineMode === 'test',
      disciplineMode: shift?.disciplineMode ?? null,
      minCloseMinutes: Number(shift?.minCloseMinutes ?? 15),
      activeMinutes,
      sessionLabel,
      roleLabel,
      staffDisplayName,
      attendanceStatus: state === 'BLOCKED' ? 'blocked' : shift?.shiftId ? 'present' : 'absent',
      state,
      canSell: state === 'READY',
      canHandleCash: state === 'READY',
      blockers,
      nextActions
    };
  }

  listContexts() {
    const rows = db.prepare(`SELECT id FROM staff ORDER BY name ASC`).all() as Array<{ id: string }>;
    return rows.map((row) => this.getActiveContext(row.id));
  }

  listOpenShifts() {
    return db.prepare(`
      SELECT ds.id, ds.cashbox_id as cashboxId, cb.name as cashboxName, ds.opening_balance as openingBalance,
             ds.opened_at as openedAt, ds.opened_by as openedBy
      FROM drawer_sessions ds
      LEFT JOIN cashboxes cb ON cb.id = ds.cashbox_id
      LEFT JOIN staff_shift_assignments ssa ON ssa.shift_id = ds.id AND ssa.released_at IS NULL
      WHERE ds.status = 'open' AND ssa.id IS NULL
      ORDER BY ds.opened_at DESC
    `).all();
  }

  private recordEvent(input: {
    staffId: string;
    shiftId?: string | null;
    cashboxId?: string | null;
    eventType: 'shift.opened' | 'shift.attached' | 'shift.closed' | 'cashbox.assigned' | 'cashbox.released' | 'state.blocked';
    fromState?: StaffOperationalState | null;
    toState: StaffOperationalState;
    actorUserId: string;
    reason?: string | null;
    metadata?: Record<string, unknown>;
    createdAt?: string;
  }) {
    const createdAt = input.createdAt ?? nowIso();
    db.prepare(`
      INSERT INTO staff_shift_events (
        id, staff_id, shift_id, cashbox_id, event_type, from_state, to_state,
        actor_user_id, reason, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(), input.staffId, input.shiftId ?? null, input.cashboxId ?? null,
      input.eventType, input.fromState ?? null, input.toState, input.actorUserId,
      input.reason?.trim() || null, input.metadata ? JSON.stringify(input.metadata) : null, createdAt
    );
  }

  private clearActiveCashboxLinks(staffId: string, cashboxId: string, releasedAt: string) {
    db.prepare(`UPDATE staff_cashbox_assignments SET released_at = ? WHERE staff_id = ? AND released_at IS NULL`).run(releasedAt, staffId);
    db.prepare(`UPDATE staff_cashbox_assignments SET released_at = ? WHERE cashbox_id = ? AND released_at IS NULL`).run(releasedAt, cashboxId);
  }

  openShift(input: { staffId: string; cashboxId: string; openingAmount?: number; actorUserId: string; reason?: string | null; testMode?: boolean; minCloseMinutes?: number }) {
    const staff = this.getStaff(input.staffId);
    if (staff.status !== 'active') throw new Error('لا يمكن فتح شيفت لموظف غير نشط');
    const cashboxId = required(input.cashboxId, 'الخزنة مطلوبة لفتح الشيفت');
    const openingAmount = Number(input.openingAmount ?? 0);
    if (!Number.isFinite(openingAmount) || openingAmount < 0) throw new Error('الرصيد الافتتاحي غير صالح');

    return withTransaction(() => {
      const before = this.getActiveContext(input.staffId);
      if (before.shiftId) throw new Error('الموظف لديه شيفت مفتوح بالفعل');
      this.cashboxControlService.ensureAction({ cashboxId, action: 'open_drawer', amount: openingAmount, userId: input.actorUserId, note: input.reason ?? undefined });
      const existing = db.prepare(`SELECT id FROM drawer_sessions WHERE cashbox_id = ? AND status = 'open' LIMIT 1`).get(cashboxId) as { id: string } | undefined;
      if (existing) throw new Error('يوجد شيفت مفتوح بالفعل لهذه الخزنة');

      const createdAt = nowIso();
      const shiftId = crypto.randomUUID();
      const isTestMode = Boolean(input.testMode);
      const minCloseMinutes = isTestMode ? 0 : Math.max(5, Math.round(Number(input.minCloseMinutes ?? 15)));
      db.prepare(`INSERT INTO drawer_sessions (id, cashbox_id, opened_by, opening_balance, opened_at, status, is_test_shift, discipline_mode, min_close_minutes, min_payroll_minutes, discipline_note) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`).run(shiftId, cashboxId, input.actorUserId, openingAmount, createdAt, isTestMode ? 1 : 0, isTestMode ? 'test' : 'production', minCloseMinutes, isTestMode ? 0 : 30, isTestMode ? 'test attendance/session - excluded from payroll' : null);
      db.prepare(`INSERT INTO drawer_movements (id, session_id, movement_type, amount, ref_type, ref_id, created_at) VALUES (?, ?, 'open_float', ?, 'drawer_open', ?, ?)`).run(crypto.randomUUID(), shiftId, openingAmount, shiftId, createdAt);
      db.prepare(`INSERT INTO staff_shift_assignments (id, staff_id, shift_id, assigned_at, assigned_by, note) VALUES (?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.staffId, shiftId, createdAt, input.actorUserId, input.reason?.trim() || null);
      this.clearActiveCashboxLinks(input.staffId, cashboxId, createdAt);
      db.prepare(`INSERT INTO staff_cashbox_assignments (id, staff_id, cashbox_id, assigned_at, assigned_by, note) VALUES (?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.staffId, cashboxId, createdAt, input.actorUserId, input.reason?.trim() || null);

      const after = this.getActiveContext(input.staffId);
      this.recordEvent({ staffId: input.staffId, shiftId, cashboxId, eventType: 'shift.opened', fromState: before.state, toState: after.state, actorUserId: input.actorUserId, reason: input.reason, metadata: { openingAmount, testMode: Boolean(input.testMode) }, createdAt });
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.shift.opened', moduleKey: 'sales_staff', entityType: 'drawer_session', entityId: shiftId, metadata: { staffId: input.staffId, cashboxId, openingAmount, state: after.state }, createdAt });
      return { shiftId, staffId: input.staffId, cashboxId, openedAt: createdAt, state: after.state };
    });
  }

  attachOpenShift(input: { staffId: string; shiftId: string; actorUserId: string; reason?: string | null }) {
    const staff = this.getStaff(input.staffId);
    if (staff.status !== 'active') throw new Error('لا يمكن ربط شيفت لموظف غير نشط');
    const shiftId = required(input.shiftId, 'الشيفت مطلوب');

    return withTransaction(() => {
      const before = this.getActiveContext(input.staffId);
      if (before.shiftId) throw new Error('الموظف لديه شيفت مفتوح بالفعل');
      const shift = db.prepare(`SELECT id, cashbox_id as cashboxId, status FROM drawer_sessions WHERE id = ? LIMIT 1`).get(shiftId) as any;
      if (!shift) throw new Error('الشيفت غير موجود');
      if (shift.status !== 'open') throw new Error('لا يمكن ربط موظف بشيفت مغلق');
      const occupied = db.prepare(`SELECT staff_id as staffId FROM staff_shift_assignments WHERE shift_id = ? AND released_at IS NULL LIMIT 1`).get(shiftId) as any;
      if (occupied) throw new Error('الشيفت مربوط بالفعل بموظف آخر');

      const createdAt = nowIso();
      db.prepare(`INSERT INTO staff_shift_assignments (id, staff_id, shift_id, assigned_at, assigned_by, note) VALUES (?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.staffId, shiftId, createdAt, input.actorUserId, input.reason?.trim() || null);
      this.clearActiveCashboxLinks(input.staffId, shift.cashboxId, createdAt);
      db.prepare(`INSERT INTO staff_cashbox_assignments (id, staff_id, cashbox_id, assigned_at, assigned_by, note) VALUES (?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.staffId, shift.cashboxId, createdAt, input.actorUserId, input.reason?.trim() || null);

      const after = this.getActiveContext(input.staffId);
      this.recordEvent({ staffId: input.staffId, shiftId, cashboxId: shift.cashboxId, eventType: 'shift.attached', fromState: before.state, toState: after.state, actorUserId: input.actorUserId, reason: input.reason, createdAt });
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.shift.attached', moduleKey: 'sales_staff', entityType: 'drawer_session', entityId: shiftId, metadata: { staffId: input.staffId, cashboxId: shift.cashboxId, state: after.state }, createdAt });
      return { shiftId, staffId: input.staffId, cashboxId: shift.cashboxId, attachedAt: createdAt, state: after.state };
    });
  }

  assignCashbox(input: { staffId: string; cashboxId: string; actorUserId: string; reason?: string | null }) {
    const cashboxId = required(input.cashboxId, 'الخزنة مطلوبة');
    return withTransaction(() => {
      const before = this.getActiveContext(input.staffId);
      if (before.staffStatus !== 'active') throw new Error('الموظف غير نشط');
      if (!before.shiftId) throw new Error('ممنوع ربط خزنة بدون شيفت مفتوح. افتح الشيفت أولًا');
      const shift = db.prepare(`SELECT cashbox_id as cashboxId, status FROM drawer_sessions WHERE id = ? LIMIT 1`).get(before.shiftId) as any;
      if (!shift || shift.status !== 'open') throw new Error('الشيفت الحالي غير مفتوح');
      if (shift.cashboxId !== cashboxId) throw new Error('الخزنة يجب أن تطابق خزنة الشيفت المفتوح. النقل بين الخزن يحتاج إغلاق/فتح شيفت جديد');
      this.cashboxControlService.ensureAction({ cashboxId, action: 'open_drawer', userId: input.actorUserId, note: input.reason ?? undefined });

      const createdAt = nowIso();
      this.clearActiveCashboxLinks(input.staffId, cashboxId, createdAt);
      db.prepare(`INSERT INTO staff_cashbox_assignments (id, staff_id, cashbox_id, assigned_at, assigned_by, note) VALUES (?, ?, ?, ?, ?, ?)`).run(crypto.randomUUID(), input.staffId, cashboxId, createdAt, input.actorUserId, input.reason?.trim() || null);

      const after = this.getActiveContext(input.staffId);
      this.recordEvent({ staffId: input.staffId, shiftId: before.shiftId, cashboxId, eventType: 'cashbox.assigned', fromState: before.state, toState: after.state, actorUserId: input.actorUserId, reason: input.reason, createdAt });
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.cashbox.assigned', moduleKey: 'cashbox', entityType: 'staff_cashbox_assignment', entityId: cashboxId, metadata: { staffId: input.staffId, shiftId: before.shiftId, state: after.state }, createdAt });
      return { staffId: input.staffId, shiftId: before.shiftId, cashboxId, assignedAt: createdAt, state: after.state };
    });
  }

  closeShift(input: { staffId: string; closingAmount: number; actorUserId: string; reason?: string | null; shiftId?: string | null; cashboxId?: string | null }) {
    const closingAmount = Number(input.closingAmount ?? 0);
    if (!Number.isFinite(closingAmount) || closingAmount < 0) throw new Error('قيمة إغلاق الشيفت غير صالحة');
    return withTransaction(() => {
      const before = this.getActiveContext(input.staffId);
      if (!before.shiftId) throw new Error('لا يوجد شيفت مفتوح لإغلاقه');
      if (input.shiftId && before.shiftId !== input.shiftId) {
        throw new Error('الشيفت المختار لا يطابق الشيفت النشط لهذا الموظف. حدّث الشاشة وحاول مرة أخرى.');
      }
      if (input.cashboxId && before.cashboxId && before.cashboxId !== input.cashboxId) {
        throw new Error('الموظف مسؤول عن خزنة مختلفة. لا يمكن إغلاق هذا الشيفت من سياق خزنة غير مطابق.');
      }
      const createdAt = nowIso();
      const shiftMeta = db.prepare(`SELECT status, opened_at as openedAt, COALESCE(is_test_shift, 0) as isTestShift, COALESCE(discipline_mode, 'production') as disciplineMode, COALESCE(min_close_minutes, 15) as minCloseMinutes FROM drawer_sessions WHERE id = ? LIMIT 1`).get(before.shiftId) as any;
      if (!shiftMeta || shiftMeta.status !== 'open') throw new Error('الشيفت لم يعد مفتوحًا. حدّث الشاشة.');
      const durationMinutes = minutesBetween(shiftMeta?.openedAt ?? null, createdAt);
      const isTestShift = Number(shiftMeta?.isTestShift ?? 0) === 1 || shiftMeta?.disciplineMode === 'test';
      const minCloseMinutes = Number(shiftMeta?.minCloseMinutes ?? 15);
      if (!isTestShift && durationMinutes < minCloseMinutes) {
        throw new Error('لا يمكن تسجيل انصراف لشيفت إنتاجي قبل ' + minCloseMinutes + ' دقيقة. استخدم Test Mode للاختبار القصير.');
      }
      const closeResult = db.prepare(`UPDATE drawer_sessions SET actual_amount = ?, closed_at = ?, closed_by = ?, status = 'closed' WHERE id = ? AND status = 'open'`).run(closingAmount, createdAt, input.actorUserId, before.shiftId);
      if (closeResult.changes !== 1) throw new Error('تعذر إغلاق الشيفت. يبدو أنه مغلق أو تغيرت حالته بالفعل.');
      db.prepare(`INSERT INTO drawer_movements (id, session_id, movement_type, amount, ref_type, ref_id, created_at) VALUES (?, ?, 'close_count', ?, 'drawer_close', ?, ?)`).run(crypto.randomUUID(), before.shiftId, closingAmount, before.shiftId, createdAt);
      db.prepare(`UPDATE staff_shift_assignments SET released_at = ? WHERE staff_id = ? AND released_at IS NULL`).run(createdAt, input.staffId);
      db.prepare(`UPDATE staff_cashbox_assignments SET released_at = ? WHERE staff_id = ? AND released_at IS NULL`).run(createdAt, input.staffId);
      this.recordEvent({ staffId: input.staffId, shiftId: before.shiftId, cashboxId: before.cashboxId, eventType: 'shift.closed', fromState: before.state, toState: 'NO_SHIFT', actorUserId: input.actorUserId, reason: input.reason, metadata: { closingAmount, durationMinutes }, createdAt });
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'staff.shift.closed', moduleKey: 'sales_staff', entityType: 'drawer_session', entityId: before.shiftId, metadata: { staffId: input.staffId, cashboxId: before.cashboxId, closingAmount }, createdAt });
      return { staffId: input.staffId, shiftId: before.shiftId, closedAt: createdAt, state: 'NO_SHIFT' };
    });
  }

  listActiveStaffSessions() {
    return this.listContexts()
      .filter((context) => context.shiftId)
      .map((context) => ({
        staffId: context.staffId, staffName: context.staffName, role: context.role, roleLabel: context.roleLabel,
        staffDisplayName: context.staffDisplayName, attendanceStatus: context.attendanceStatus, shiftId: context.shiftId,
        cashboxId: context.cashboxId, cashboxName: context.cashboxName, openedAt: context.openedAt, activeMinutes: context.activeMinutes,
        isTestShift: context.isTestShift, sessionLabel: context.sessionLabel, state: context.state, canSell: context.canSell, canHandleCash: context.canHandleCash
      }));
  }

  ensureCanSell(input: { staffId?: string | null; cashboxId?: string | null }) {
    if (!input.staffId) throw new Error('لا يمكن تسجيل بيع بدون تحديد موظف التشغيل');
    const context = this.getActiveContext(input.staffId);
    if (!context.canSell) throw new Error(`الموظف غير جاهز للبيع: ${context.blockers.join('، ')}`);
    if (input.cashboxId && context.cashboxId !== input.cashboxId) throw new Error('خزنة البيع لا تطابق خزنة شيفت الموظف');
    return context;
  }

  resolveActiveStaffForCashbox(cashboxId: string): ActiveContext {
    const cashbox = required(cashboxId, 'الخزنة مطلوبة لتحديد الموظف المسؤول');
    const rows = db.prepare(`
      SELECT DISTINCT s.id as staffId
      FROM staff s
      JOIN staff_shift_assignments ssa
        ON ssa.staff_id = s.id
       AND ssa.released_at IS NULL
      JOIN drawer_sessions ds
        ON ds.id = ssa.shift_id
       AND ds.status = 'open'
      JOIN staff_cashbox_assignments sca
        ON sca.staff_id = s.id
       AND sca.cashbox_id = ds.cashbox_id
       AND sca.released_at IS NULL
      WHERE s.status = 'active'
        AND ds.cashbox_id = ?
      ORDER BY sca.assigned_at DESC
    `).all(cashbox) as Array<{ staffId: string }>;

    if (rows.length === 0) {
      throw new Error('لا يوجد موظف نشط مسؤول عن هذه الخزنة. افتح Workforce ثم افتح شيفت للموظف واربطه بنفس الخزنة.');
    }
    if (rows.length > 1) {
      throw new Error('يوجد أكثر من موظف نشط على نفس الخزنة. أغلق أو حرر الشيفتات الزائدة قبل تسجيل الحركة.');
    }

    const context = this.getActiveContext(rows[0].staffId);
    if (!context.canHandleCash) {
      throw new Error('الموظف النشط غير جاهز لحركة الخزنة: ' + context.blockers.join('، '));
    }
    if (context.cashboxId !== cashbox) {
      throw new Error('الموظف النشط غير مربوط بنفس الخزنة المختارة. اختر خزنة الشيفت أو عدّل ربط الموظف من Workforce.');
    }
    return context;
  }

  ensureCanHandleCashbox(input: { staffId?: string | null; cashboxId: string }) {
    const context = input.staffId
      ? this.getActiveContext(input.staffId)
      : this.resolveActiveStaffForCashbox(input.cashboxId);
    if (!context.canHandleCash) throw new Error('الموظف غير جاهز لحركة الخزنة: ' + context.blockers.join('، '));
    if (context.cashboxId !== input.cashboxId) throw new Error('الموظف غير مسؤول عن هذه الخزنة داخل الشيفت الحالي');
    return context;
  }

}
