import crypto from 'node:crypto';
import { withTransaction, db } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { AuditService } from './audit.service.js';
import { FinancialLedgerService } from './financial-ledger.service.js';
import { FinancialJournalService } from './financial-journal.service.js';
import { FinancialAccountService } from './financial-account.service.js';
import { FinancialAdjustmentService } from './financial-adjustment.service.js';
import { PermissionService } from './permission.service.js';
import { buildDrawerBreakdown, type DrawerSessionContext } from './drawer-reconciliation.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';
import { recordFinancialControlAction } from './financial-control-log.js';
import { CashboxControlService } from './cashbox-control.service.js';

type DrawerSessionRow = {
  id: string;
  cashboxId: string;
  cashboxName: string;
  openingAmount: number;
  openedAt: string;
  closedAt?: string | null;
  status: string;
};

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export class CashManagementService {
  constructor(
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly auditService = new AuditService(),
    private readonly financialLedgerService = new FinancialLedgerService(),
    private readonly financialAdjustmentService = new FinancialAdjustmentService(),
    private readonly permissionService = new PermissionService(),
    private readonly financialJournalService = new FinancialJournalService(),
    private readonly financialAccountService = new FinancialAccountService(),
    private readonly cashboxControlService = new CashboxControlService()
  ) {}

  transferToMainCashbox(input: {
    sourceCashboxId: string;
    mainCashboxId: string;
    targetCashboxId?: string;
    transferDirection?: 'branch_to_main' | 'main_to_branch';
    amount: number;
    note?: string;
    userId: string;
  }) {
    this.permissionService.ensure(input.userId, 'cashbox', 'transfer', 'ليس لديك صلاحية ترحيل النقد بين الخزن');
    const amount = Number(input.amount ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('قيمة التحويل يجب أن تكون أكبر من صفر');

    const transferDirection = input.transferDirection === 'main_to_branch' ? 'main_to_branch' : 'branch_to_main';
    const fromCashboxId = transferDirection === 'main_to_branch' ? input.mainCashboxId : input.sourceCashboxId;
    const toCashboxId = transferDirection === 'main_to_branch' ? String(input.targetCashboxId ?? '') : input.mainCashboxId;
    if (!fromCashboxId || !toCashboxId) throw new Error('خزنة المصدر وخزنة الاستقبال مطلوبتان');
    if (fromCashboxId === toCashboxId) throw new Error('لا يمكن التحويل لنفس الخزنة');

    const sourceCashbox = db.prepare(`SELECT id, name, cashbox_kind as cashboxKind FROM cashboxes WHERE id = ? AND is_active = 1`).get(fromCashboxId) as { id: string; name: string; cashboxKind: string } | undefined;
    const targetCashbox = db.prepare(`SELECT id, name, cashbox_kind as cashboxKind FROM cashboxes WHERE id = ? AND is_active = 1`).get(toCashboxId) as { id: string; name: string; cashboxKind: string } | undefined;
    if (!sourceCashbox) throw new Error('الخزنة المصدر غير موجودة أو غير مفعلة');
    if (!targetCashbox) throw new Error('الخزنة المستقبلة غير موجودة أو غير مفعلة');
    if (transferDirection === 'branch_to_main' && targetCashbox.cashboxKind !== 'main') throw new Error('الخزنة المستقبلة يجب أن تكون الخزنة الرئيسية');
    if (transferDirection === 'main_to_branch' && sourceCashbox.cashboxKind !== 'main') throw new Error('مصدر التمويل يجب أن يكون الخزنة الرئيسية');

    this.cashboxControlService.ensureAction({ cashboxId: fromCashboxId, action: 'transfer_out', amount, userId: input.userId, note: input.note });
    this.cashboxControlService.ensureAction({ cashboxId: toCashboxId, action: 'transfer_in', amount, userId: input.userId, note: input.note });

    return withTransaction(() => {
      const transferId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const correlation = createCorrelationContext(`treasury_transfer:${transferId}`);
      const note = input.note ?? (transferDirection === 'main_to_branch' ? 'تمويل خزنة فرعية من الخزنة الرئيسية' : 'تحويل إلى الخزنة الرئيسية');

      const transferRefType = transferDirection === 'branch_to_main' ? 'main_cashbox_transfer' : 'cashbox_transfer';
      const toAccountType: 'cashbox' | 'main_cashbox' = transferDirection === 'branch_to_main' ? 'main_cashbox' : 'cashbox';

      this.cashboxRepo.addTransaction({ cashboxId: fromCashboxId, direction: 'out', amount, refType: transferRefType, refId: transferId, note, createdAt, createdBy: input.userId, skipLedger: true });
      this.cashboxRepo.addTransaction({ cashboxId: toCashboxId, direction: 'in', amount, refType: transferRefType, refId: transferId, note, createdAt, createdBy: input.userId, skipLedger: true });

      db.prepare(`
        INSERT INTO main_cashbox_transactions (
          id, main_cashbox_id, direction, amount, ref_type, ref_id, note, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), transferDirection === 'main_to_branch' ? fromCashboxId : toCashboxId, transferDirection === 'main_to_branch' ? 'out' : 'in', amount, transferRefType, transferId, note, createdAt, input.userId);

      this.financialLedgerService.recordTransfer({
        entityType: transferRefType,
        entityId: transferId,
        refType: transferRefType,
        amount,
        from: { accountType: 'cashbox', accountId: fromCashboxId, note },
        to: { accountType: toAccountType, accountId: toCashboxId, note },
        metadata: withCorrelationMetadata({ fromCashboxId, toCashboxId, transferDirection }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.userId
      });

      this.auditService.record({ actorUserId: input.userId, actionType: 'cashbox.transfer', moduleKey: 'cashbox', entityType: 'cashbox_transfer', entityId: transferId, metadata: withCorrelationMetadata({ ...input, fromCashboxId, toCashboxId, amount }, correlation), correlationId: correlation.correlationId, createdAt });

      return { transferId, createdAt, fromCashboxId, toCashboxId };
    });
  }

  reconcileCashbox(input: {
    cashboxId: string;
    actualAmount: number;
    expectedAmount?: number;
    reason?: string;
    note?: string;
    userId: string;
  }) {
    this.permissionService.ensure(input.userId, 'cashbox', 'reconcile', 'ليس لديك صلاحية تسوية الخزنة');
    const cashboxId = String(input.cashboxId ?? '').trim();
    if (!cashboxId) throw new Error('الخزنة مطلوبة للتسوية');
    const actualAmount = round2(Number(input.actualAmount ?? 0));
    if (!Number.isFinite(actualAmount) || actualAmount < 0) throw new Error('الرصيد الفعلي يجب أن يكون رقمًا غير سالب');

    return withTransaction(() => {
      const cashbox = db.prepare(`SELECT id, name FROM cashboxes WHERE id = ? AND is_active = 1 LIMIT 1`).get(cashboxId) as { id: string; name: string } | undefined;
      if (!cashbox) throw new Error('الخزنة غير موجودة أو غير مفعلة');
      this.cashboxControlService.ensureAction({ cashboxId, action: 'reconcile', amount: actualAmount, userId: input.userId, note: input.note ?? input.reason });

      const journalExpected = round2(this.financialLedgerService.getAccountBalance('cashbox', cashboxId));
      const operationalExpectedRow = db.prepare(`
        SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance
        FROM cashbox_transactions
        WHERE cashbox_id = ?
      `).get(cashboxId) as { balance: number } | undefined;
      const operationalExpected = round2(Number(operationalExpectedRow?.balance ?? 0));
      const expectedAmount = input.expectedAmount !== undefined ? round2(Number(input.expectedAmount)) : operationalExpected;
      if (!Number.isFinite(expectedAmount)) throw new Error('الرصيد المتوقع غير صالح');

      const differenceAmount = round2(actualAmount - expectedAmount);
      const reason = String(input.reason ?? input.note ?? '').trim() || null;
      if (Math.abs(differenceAmount) > 0.009 && !reason) {
        throw new Error('سبب الفرق مطلوب عند وجود عجز أو زيادة');
      }

      const reconciliationId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const correlation = createCorrelationContext(`cashbox_reconciliation:${cashboxId}`);
      const status = Math.abs(differenceAmount) <= 0.009 ? 'balanced' : differenceAmount > 0 ? 'overage' : 'shortage';
      let journalId: string | null = null;
      let movementId: string | null = null;

      if (Math.abs(differenceAmount) > 0.009) {
        const amount = Math.abs(differenceAmount);
        const cashAccount = this.financialAccountService.ensureCashboxAccount(cashboxId);
        const cashSide = differenceAmount > 0 ? 'debit' : 'credit';
        const counterSide = differenceAmount > 0 ? 'credit' : 'debit';
        const counterAccountType = differenceAmount > 0 ? 'revenue' : 'expense';
        const counterAccountId = differenceAmount > 0 ? 'CASHBOX_RECONCILIATION_OVERAGE' : 'CASHBOX_RECONCILIATION_SHORTAGE';
        const journal = this.financialJournalService.postBalancedEntry({
          entryType: 'cashbox_reconciliation',
          entityType: 'cashbox_reconciliation',
          entityId: reconciliationId,
          refType: 'cashbox_reconciliation',
          referenceCode: reconciliationId,
          lines: [
            { accountType: 'cash', accountId: cashAccount.accountId, side: cashSide, amount, note: reason ?? (differenceAmount > 0 ? 'زيادة خزنة' : 'عجز خزنة') },
            { accountType: counterAccountType, accountId: counterAccountId, side: counterSide, amount, note: reason ?? (differenceAmount > 0 ? 'إيراد زيادة خزنة' : 'مصروف عجز خزنة') }
          ],
          metadata: withCorrelationMetadata({ cashboxId, expectedAmount, actualAmount, differenceAmount, operationalExpected, journalExpected, status }, correlation),
          correlationId: correlation.correlationId,
          createdAt,
          createdBy: input.userId
        });
        journalId = journal.journalId;

        // Reconciliation is audit + journal only. Do not write cashbox_transactions here; it double-counts the variance.
        movementId = null;
      }

      db.prepare(`
        INSERT INTO cashbox_reconciliations (
          id, cashbox_id, expected_amount, actual_amount, difference_amount, status,
          reason, journal_id, movement_id, correlation_id, metadata_json, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        reconciliationId,
        cashboxId,
        expectedAmount,
        actualAmount,
        differenceAmount,
        status,
        reason,
        journalId,
        movementId,
        correlation.correlationId,
        JSON.stringify(withCorrelationMetadata({ operationalExpected, journalExpected, source: 'cashbox_reconciliation_engine' }, correlation)),
        createdAt,
        input.userId
      );

      recordFinancialControlAction({
        actionKind: 'reconciliation',
        ruleKey: 'cashbox_reconciliation',
        targetEntityType: 'cashbox',
        targetEntityId: cashboxId,
        targetRefType: 'cashbox_reconciliation',
        targetReferenceId: reconciliationId,
        status: 'executed',
        note: reason,
        metadata: withCorrelationMetadata({ expectedAmount, actualAmount, differenceAmount, status, journalId, movementId }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.userId
      });

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'cashbox.reconciled',
        moduleKey: 'cashbox',
        entityType: 'cashbox',
        entityId: cashboxId,
        metadata: withCorrelationMetadata({ reconciliationId, expectedAmount, actualAmount, differenceAmount, status, journalId, movementId }, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });

      return { reconciliationId, cashboxId, expectedAmount, actualAmount, differenceAmount, status, journalId, movementId, createdAt, correlationId: correlation.correlationId };
    });
  }

  setCashboxState(input: { cashboxId: string; state: 'active' | 'locked' | 'reconciling' | 'closed'; reason?: string; userId: string }) {
    this.permissionService.ensure(input.userId, 'cashbox', 'reconcile', 'ليس لديك صلاحية تغيير حالة الخزنة');
    return withTransaction(() => this.cashboxControlService.setState(input));
  }

  updateCashboxPolicy(input: {
    cashboxId: string;
    allowNegative?: boolean;
    maxTransactionAmount?: number;
    requireApprovalAbove?: number;
    parentId?: string | null;
    currency?: string;
    reason?: string;
    userId: string;
  }) {
    this.permissionService.ensure(input.userId, 'cashbox', 'reconcile', 'ليس لديك صلاحية تعديل سياسات الخزنة');
    return withTransaction(() => this.cashboxControlService.updatePolicy(input));
  }

  getCashboxAuditLogs(input: { cashboxId?: string; limit?: number } = {}) {
    return this.cashboxControlService.getAuditLogs(input);
  }

  openDrawer(input: { cashboxId: string; openingAmount: number; userId: string }) {
    this.permissionService.ensure(input.userId, 'cashbox', 'operate', 'ليس لديك صلاحية تشغيل الخزنة أثناء الشيفت');
    const openingAmount = Number(input.openingAmount ?? 0);
    if (Number.isNaN(openingAmount) || openingAmount < 0) {
      throw new Error('الرصيد الافتتاحي يجب أن يكون رقمًا غير سالب');
    }

    this.cashboxControlService.ensureAction({ cashboxId: input.cashboxId, action: 'open_drawer', amount: openingAmount, userId: input.userId });

    return withTransaction(() => {
      const existingOpenSession = db.prepare(`
        SELECT id FROM drawer_sessions WHERE cashbox_id = ? AND status = 'open' LIMIT 1
      `).get(input.cashboxId) as { id: string } | undefined;
      if (existingOpenSession) throw new Error('يوجد درج مفتوح بالفعل لهذه الخزنة');

      const sessionId = crypto.randomUUID();
      const openedAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO drawer_sessions (
          id, cashbox_id, opened_by, opening_balance, opened_at, status
        ) VALUES (?, ?, ?, ?, ?, 'open')
      `).run(sessionId, input.cashboxId, input.userId, openingAmount, openedAt);

      db.prepare(`
        INSERT INTO drawer_movements (id, session_id, movement_type, amount, ref_type, ref_id, created_at)
        VALUES (?, ?, 'open_float', ?, 'drawer_open', ?, ?)
      `).run(crypto.randomUUID(), sessionId, openingAmount, sessionId, openedAt);

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'drawer.opened',
        moduleKey: 'cashbox',
        entityType: 'drawer_session',
        entityId: sessionId,
        metadata: { ...input, openingAmount },
        createdAt: openedAt
      });

      return { sessionId, openedAt };
    });
  }

  closeDrawer(input: { sessionId: string; closingAmount: number; expectedAmount?: number; reason?: string; note?: string; userId: string }) {
    this.permissionService.ensure(input.userId, 'cashbox', 'reconcile', 'ليس لديك صلاحية تسوية الدرج');
    this.permissionService.ensure(input.userId, 'cashbox', 'close_session', 'ليس لديك صلاحية إغلاق جلسة الدرج');

    const closingAmount = Number(input.closingAmount ?? 0);
    if (Number.isNaN(closingAmount) || closingAmount < 0) {
      throw new Error('الرصيد عند الإغلاق يجب أن يكون رقمًا غير سالب');
    }

    return withTransaction(() => {
      const session = this.getSession(input.sessionId);
      if (session.status !== 'open') throw new Error('جلسة الدرج غير موجودة أو مغلقة');
      this.cashboxControlService.ensureAction({ cashboxId: session.cashboxId, action: 'close_drawer', amount: closingAmount, userId: input.userId, note: input.note ?? input.reason });

      const breakdown = buildDrawerBreakdown({
        sessionId: session.id,
        cashboxId: session.cashboxId,
        openingAmount: session.openingAmount,
        openedAt: session.openedAt
      });
      const expectedAmount = round2(breakdown.expectedAmount);
      const differenceAmount = round2(closingAmount - expectedAmount);
      const reason = String(input.reason ?? input.note ?? '').trim() || null;
      if (Math.abs(differenceAmount) > 0.009 && !reason) {
        throw new Error('سبب الفرق مطلوب عند وجود عجز أو زيادة في تسوية الدرج');
      }

      const closedAt = new Date().toISOString();
      const correlation = createCorrelationContext(`drawer_reconciliation:${session.cashboxId}`);
      let adjustmentId: string | null = null;
      let journalId: string | null = null;
      let movementId: string | null = null;

      if (Math.abs(differenceAmount) > 0.009) {
        const amount = Math.abs(differenceAmount);
        const cashAccount = this.financialAccountService.ensureCashboxAccount(session.cashboxId);
        const cashSide = differenceAmount > 0 ? 'debit' : 'credit';
        const counterSide = differenceAmount > 0 ? 'credit' : 'debit';
        const counterAccountType = differenceAmount > 0 ? 'revenue' : 'expense';
        const counterAccountId = differenceAmount > 0 ? 'DRAWER_RECONCILIATION_OVERAGE' : 'DRAWER_RECONCILIATION_SHORTAGE';
        const journal = this.financialJournalService.postBalancedEntry({
          entryType: 'drawer_reconciliation',
          entityType: 'drawer_reconciliation',
          entityId: session.id,
          refType: 'cashbox_reconciliation',
          referenceCode: session.id,
          lines: [
            { accountType: 'cash', accountId: cashAccount.accountId, side: cashSide, amount, note: reason ?? (differenceAmount > 0 ? 'زيادة درج' : 'عجز درج') },
            { accountType: counterAccountType, accountId: counterAccountId, side: counterSide, amount, note: reason ?? (differenceAmount > 0 ? 'إيراد زيادة درج' : 'مصروف عجز درج') }
          ],
          metadata: withCorrelationMetadata({ cashboxId: session.cashboxId, sessionId: session.id, expectedAmount, actualAmount: closingAmount, differenceAmount }, correlation),
          correlationId: correlation.correlationId,
          createdAt: closedAt,
          createdBy: input.userId
        });
        journalId = journal.journalId;
        // Drawer reconciliation is audit + journal only. Do not write cashbox_transactions here; it double-counts the variance.
        movementId = null;
      }

      db.prepare(`
        UPDATE drawer_sessions
        SET actual_amount = ?, expected_amount = ?, variance_amount = ?, closed_at = ?, closed_by = ?, status = 'closed'
        WHERE id = ?
      `).run(closingAmount, expectedAmount, differenceAmount, closedAt, input.userId, input.sessionId);

      db.prepare(`
        INSERT INTO drawer_movements (id, session_id, movement_type, amount, ref_type, ref_id, created_at)
        VALUES (?, ?, 'close_count', ?, 'drawer_close', ?, ?)
      `).run(crypto.randomUUID(), input.sessionId, closingAmount, input.sessionId, closedAt);

      const reconciliationId = crypto.randomUUID();
      const reconciliationStatus = differenceAmount === 0 ? 'balanced' : differenceAmount > 0 ? 'overage' : 'shortage';
      db.prepare(`
        INSERT INTO drawer_reconciliations (
          id, session_id, cashbox_id, expected_amount, actual_amount, difference_amount, status,
          reason, adjustment_id, breakdown_json, correlation_id, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        reconciliationId,
        session.id,
        session.cashboxId,
        expectedAmount,
        closingAmount,
        differenceAmount,
        reconciliationStatus,
        reason,
        adjustmentId,
        JSON.stringify(breakdown),
        correlation.correlationId,
        closedAt,
        input.userId
      );

      if (journalId || movementId) {
        db.prepare(`UPDATE drawer_reconciliations SET journal_id = ?, movement_id = ? WHERE id = ?`).run(journalId, movementId, reconciliationId);
      }

      db.prepare(`
        INSERT INTO cashbox_reconciliations (
          id, cashbox_id, expected_amount, actual_amount, difference_amount, status,
          reason, journal_id, movement_id, correlation_id, metadata_json, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        session.cashboxId,
        expectedAmount,
        closingAmount,
        differenceAmount,
        reconciliationStatus === 'balanced' ? 'balanced' : reconciliationStatus === 'overage' ? 'overage' : 'shortage',
        reason,
        journalId,
        movementId,
        correlation.correlationId,
        JSON.stringify(withCorrelationMetadata({ source: 'drawer_close', drawerReconciliationId: reconciliationId, sessionId: session.id }, correlation)),
        closedAt,
        input.userId
      );

      recordFinancialControlAction({
        actionKind: 'reconciliation',
        ruleKey: 'drawer_session_reconciliation',
        targetEntityType: 'drawer_session',
        targetEntityId: session.id,
        targetRefType: 'drawer_reconciliation',
        targetReferenceId: reconciliationId,
        status: 'executed',
        note: reason,
        metadata: withCorrelationMetadata({
          cashboxId: session.cashboxId,
          expectedAmount,
          actualAmount: closingAmount,
          differenceAmount,
          adjustmentId,
          breakdown
        }, correlation),
        correlationId: correlation.correlationId,
        createdAt: closedAt,
        createdBy: input.userId
      });

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'drawer.reconciled',
        moduleKey: 'cashbox',
        entityType: 'drawer_session',
        entityId: input.sessionId,
        metadata: withCorrelationMetadata({
          reconciliationId,
          cashboxId: session.cashboxId,
          expectedAmount,
          actualAmount: closingAmount,
          differenceAmount,
          reason,
          adjustmentId,
          status: reconciliationStatus
        }, correlation),
        correlationId: correlation.correlationId,
        createdAt: closedAt
      });

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'drawer.closed',
        moduleKey: 'cashbox',
        entityType: 'drawer_session',
        entityId: input.sessionId,
        metadata: withCorrelationMetadata({
          closingAmount,
          expectedAmount,
          differenceAmount,
          reason,
          reconciliationId,
          adjustmentId
        }, correlation),
        correlationId: correlation.correlationId,
        createdAt: closedAt
      });

      return {
        sessionId: input.sessionId,
        reconciliationId,
        differenceAmount,
        expectedAmount,
        closedAt,
        adjustmentId,
        status: reconciliationStatus,
        breakdown,
        correlationId: correlation.correlationId
      };
    });
  }

  private getSession(sessionId: string): DrawerSessionRow {
    const row = db.prepare(`
      SELECT ds.id, ds.cashbox_id as cashboxId, cb.name as cashboxName,
             ds.opening_balance as openingAmount, ds.opened_at as openedAt,
             ds.closed_at as closedAt, ds.status
      FROM drawer_sessions ds
      LEFT JOIN cashboxes cb ON cb.id = ds.cashbox_id
      WHERE ds.id = ?
      LIMIT 1
    `).get(sessionId) as DrawerSessionRow | undefined;
    if (!row) throw new Error('جلسة الدرج غير موجودة');
    return row;
  }
}
