import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { PermissionService } from './permission.service.js';

type CashboxState = 'active' | 'locked' | 'reconciling' | 'closed';
type CashboxAction =
  | 'transaction_in'
  | 'transaction_out'
  | 'transfer_in'
  | 'transfer_out'
  | 'reconcile'
  | 'open_drawer'
  | 'close_drawer'
  | 'configure';

type CashboxControlRow = {
  id: string;
  code: string;
  name: string;
  cashboxKind: string;
  isActive: number;
  state: CashboxState;
  allowNegative: number;
  maxTransactionAmount: number;
  requireApprovalAbove: number;
  currency: string;
};

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function isMovementAction(action: CashboxAction) {
  return ['transaction_in', 'transaction_out', 'transfer_in', 'transfer_out'].includes(action);
}

export class CashboxControlService {
  private readonly permissionService = new PermissionService();
  getOperationalBalance(cashboxId: string) {
    const row = db.prepare(`
      SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance
      FROM cashbox_transactions
      WHERE cashbox_id = ? AND COALESCE(ref_type, '') <> 'cashbox_reconciliation'
    `).get(cashboxId) as { balance: number } | undefined;
    return round2(Number(row?.balance ?? 0));
  }

  getCashbox(cashboxId: string) {
    const row = db.prepare(`
      SELECT id, code, name, cashbox_kind as cashboxKind, is_active as isActive,
             COALESCE(state, 'active') as state,
             COALESCE(allow_negative, 0) as allowNegative,
             COALESCE(max_transaction_amount, 0) as maxTransactionAmount,
             COALESCE(require_approval_above, 0) as requireApprovalAbove,
             COALESCE(currency, 'EGP') as currency
      FROM cashboxes
      WHERE id = ?
      LIMIT 1
    `).get(cashboxId) as CashboxControlRow | undefined;
    if (!row) throw new Error('الخزنة غير موجودة');
    return row;
  }

  private requireGovernanceReason(reason?: string | null) {
    if (!String(reason ?? '').trim()) throw new Error('سبب القرار مطلوب لأي تغيير في حالة أو سياسة الخزنة');
  }

  private requireOverride(userId: string | undefined, message: string) {
    if (!userId) throw new Error(message);
    this.permissionService.ensure(userId, 'cashbox', 'override', message);
  }

  ensureAction(input: {
    cashboxId: string;
    action: CashboxAction;
    amount?: number;
    userId?: string;
    note?: string;
  }) {
    const cashbox = this.getCashbox(input.cashboxId);
    const amount = round2(Number(input.amount ?? 0));
    if (input.amount !== undefined && (!Number.isFinite(amount) || amount < 0)) {
      throw new Error('قيمة حركة الخزنة غير صالحة');
    }

    if (!Number(cashbox.isActive)) throw new Error('الخزنة غير مفعلة');
    if (cashbox.state === 'closed') throw new Error('الخزنة مغلقة ولا تقبل أي حركات');
    if (cashbox.state === 'locked' && input.action !== 'configure') throw new Error('الخزنة مقفلة إداريًا');
    if (cashbox.state === 'reconciling' && !['reconcile', 'configure'].includes(input.action)) {
      throw new Error('الخزنة تحت التسوية؛ ممنوع تسجيل حركات جديدة حتى الانتهاء');
    }

    if (isMovementAction(input.action) && amount > 0 && Number(cashbox.maxTransactionAmount) > 0 && amount > Number(cashbox.maxTransactionAmount)) {
      throw new Error(`قيمة الحركة تتجاوز حد الخزنة (${cashbox.maxTransactionAmount})`);
    }

    if (isMovementAction(input.action) && amount > 0 && Number(cashbox.requireApprovalAbove) > 0 && amount > Number(cashbox.requireApprovalAbove)) {
      throw new Error(`الحركة تتجاوز حد الاعتماد (${cashbox.requireApprovalAbove})؛ approval flow غير مفعل بعد`);
    }

    if (['transaction_out', 'transfer_out'].includes(input.action) && !Number(cashbox.allowNegative)) {
      const balance = this.getOperationalBalance(input.cashboxId);
      if (balance - amount < -0.001) throw new Error(`الرصيد الحالي للخزنة لا يكفي لهذه الحركة (${balance})`);
    }

    return cashbox;
  }

  setState(input: { cashboxId: string; state: CashboxState; userId: string; reason?: string; confirmed?: boolean }) {
    const cashbox = this.getCashbox(input.cashboxId);
    const next = input.state;
    if (!['active', 'locked', 'reconciling', 'closed'].includes(next)) throw new Error('حالة الخزنة غير صالحة');
    if (cashbox.state === next) return { cashboxId: input.cashboxId, state: next, skipped: true };
    this.requireGovernanceReason(input.reason);
    if (!input.confirmed) throw new Error('تأكيد القرار مطلوب من الواجهة قبل تغيير حالة الخزنة');
    if (cashbox.state === 'closed' && next !== 'closed') throw new Error('الخزنة المغلقة نهائيًا لا يمكن إعادة فتحها من هنا');

    const balance = this.getOperationalBalance(input.cashboxId);
    const dangerous = next === 'closed' || cashbox.state === 'closed' || next === 'active' || next === 'locked' || next === 'reconciling';
    if (dangerous) this.requireOverride(input.userId, 'هذا القرار يتطلب صلاحية اعتماد قرارات الخزن الخطرة');
    if (next === 'closed' && Math.abs(balance) > 0.001) {
      throw new Error('ممنوع إغلاق خزنة نهائيًا وفيها رصيد. صفّر الرصيد أو رحّله أولًا');
    }

    const before = { state: cashbox.state, balance };
    db.prepare(`UPDATE cashboxes SET state = ?, updated_at = ? WHERE id = ?`).run(next, new Date().toISOString(), input.cashboxId);
    this.recordAudit({
      cashboxId: input.cashboxId,
      action: 'state_changed',
      userId: input.userId,
      before,
      after: { state: next, balance },
      reason: input.reason ?? null,
      metadata: { confirmed: true, governance: 'state_change' }
    });
    return { cashboxId: input.cashboxId, state: next };
  }

  updatePolicy(input: {
    cashboxId: string;
    allowNegative?: boolean;
    maxTransactionAmount?: number;
    requireApprovalAbove?: number;
    parentId?: string | null;
    currency?: string;
    userId: string;
    reason?: string;
    confirmed?: boolean;
  }) {
    const cashbox = this.getCashbox(input.cashboxId);
    this.requireGovernanceReason(input.reason);
    if (!input.confirmed) throw new Error('تأكيد القرار مطلوب من الواجهة قبل تعديل سياسات الخزنة');
    this.ensureAction({ cashboxId: input.cashboxId, action: 'configure', userId: input.userId, note: input.reason });

    const nextAllowNegative = input.allowNegative === undefined ? Number(cashbox.allowNegative) : input.allowNegative ? 1 : 0;
    const nextMaxTransactionAmount = input.maxTransactionAmount === undefined ? Number(cashbox.maxTransactionAmount) : round2(Number(input.maxTransactionAmount));
    const nextRequireApprovalAbove = input.requireApprovalAbove === undefined ? Number(cashbox.requireApprovalAbove) : round2(Number(input.requireApprovalAbove));
    if (!Number.isFinite(nextMaxTransactionAmount) || !Number.isFinite(nextRequireApprovalAbove)) throw new Error('حدود الخزنة غير صالحة');
    if (nextMaxTransactionAmount < 0 || nextRequireApprovalAbove < 0) throw new Error('حدود الخزنة يجب ألا تكون سالبة');
    if (nextMaxTransactionAmount > 0 && nextRequireApprovalAbove > nextMaxTransactionAmount) throw new Error('حد الاعتماد لا يجوز أن يكون أكبر من حد الحركة الواحدة');

    const currency = String(input.currency ?? cashbox.currency ?? 'EGP').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('كود العملة يجب أن يكون من 3 حروف مثل EGP');

    const allowsNegativeNow = Boolean(Number(cashbox.allowNegative));
    const dangerousPolicyChange = Boolean(nextAllowNegative) || allowsNegativeNow !== Boolean(nextAllowNegative);
    if (dangerousPolicyChange) {
      this.requireOverride(input.userId, 'السماح بالسالب أو تغيير هذه السياسة يتطلب صلاحية اعتماد قرارات الخزن الخطرة');
    }

    db.prepare(`
      UPDATE cashboxes
      SET allow_negative = ?, max_transaction_amount = ?, require_approval_above = ?,
          parent_id = COALESCE(?, parent_id), currency = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextAllowNegative,
      nextMaxTransactionAmount,
      nextRequireApprovalAbove,
      input.parentId ?? null,
      currency,
      new Date().toISOString(),
      input.cashboxId
    );

    this.recordAudit({
      cashboxId: input.cashboxId,
      action: 'policy_updated',
      userId: input.userId,
      before: {
        allowNegative: Number(cashbox.allowNegative),
        maxTransactionAmount: Number(cashbox.maxTransactionAmount),
        requireApprovalAbove: Number(cashbox.requireApprovalAbove),
        currency: cashbox.currency
      },
      after: { allowNegative: nextAllowNegative, maxTransactionAmount: nextMaxTransactionAmount, requireApprovalAbove: nextRequireApprovalAbove, currency },
      reason: input.reason ?? null
    });

    return this.getCashbox(input.cashboxId);
  }

  getAuditLogs(input: { cashboxId?: string; limit?: number } = {}) {
    const limit = Math.max(1, Math.min(200, Number(input.limit ?? 80)));
    const params: Array<string | number | null> = [];
    let where = '';
    if (input.cashboxId) {
      where = 'WHERE cal.cashbox_id = ?';
      params.push(input.cashboxId);
    }
    params.push(limit);
    return db.prepare(`
      SELECT cal.id, cal.cashbox_id as cashboxId, cb.name as cashboxName, cal.action,
             COALESCE(u.full_name, u.username, cal.actor_user_id) as actorName,
             cal.reason, cal.before_json as beforeJson, cal.after_json as afterJson,
             cal.metadata_json as metadataJson, cal.created_at as createdAt
      FROM cashbox_audit_logs cal
      LEFT JOIN cashboxes cb ON cb.id = cal.cashbox_id
      LEFT JOIN users u ON u.id = cal.actor_user_id
      ${where}
      ORDER BY cal.created_at DESC
      LIMIT ?
    `).all(...params);
  }

  recordAudit(input: {
    cashboxId: string;
    action: string;
    userId?: string | null;
    before?: unknown;
    after?: unknown;
    reason?: string | null;
    metadata?: unknown;
  }) {
    db.prepare(`
      INSERT INTO cashbox_audit_logs (
        id, cashbox_id, action, actor_user_id, before_json, after_json, reason, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.cashboxId,
      input.action,
      input.userId ?? null,
      input.before === undefined ? null : JSON.stringify(input.before),
      input.after === undefined ? null : JSON.stringify(input.after),
      input.reason ?? null,
      input.metadata === undefined ? null : JSON.stringify(input.metadata),
      new Date().toISOString()
    );
  }
}
