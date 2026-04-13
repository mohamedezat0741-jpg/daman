import crypto from 'node:crypto';
import { withTransaction, db } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { AuditService } from './audit.service.js';
import { FinancialLedgerService } from './financial-ledger.service.js';
import { FinancialAdjustmentService } from './financial-adjustment.service.js';
import { PermissionService } from './permission.service.js';
import { buildDrawerBreakdown, type DrawerSessionContext } from './drawer-reconciliation.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';
import { recordFinancialControlAction } from './financial-control-log.js';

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
    private readonly permissionService = new PermissionService()
  ) {}

  transferToMainCashbox(input: {
    sourceCashboxId: string;
    mainCashboxId: string;
    amount: number;
    note?: string;
    userId: string;
  }) {
    if (input.amount <= 0) throw new Error('قيمة التحويل يجب أن تكون أكبر من صفر');

    return withTransaction(() => {
      const transferId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const correlation = createCorrelationContext(`main_cashbox_transfer:${transferId}`);

      this.cashboxRepo.addTransaction({
        cashboxId: input.sourceCashboxId,
        direction: 'out',
        amount: input.amount,
        refType: 'main_cashbox_transfer',
        refId: transferId,
        note: input.note ?? 'تحويل إلى الخزنة الرئيسية',
        createdAt,
        createdBy: input.userId,
        skipLedger: true
      });

      db.prepare(`
        INSERT INTO main_cashbox_transactions (
          id, main_cashbox_id, direction, amount, ref_type, ref_id, note, created_at, created_by
        ) VALUES (?, ?, 'in', ?, 'main_cashbox_transfer', ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        input.mainCashboxId,
        input.amount,
        transferId,
        input.note ?? 'تحويل وارد من خزنة فرعية',
        createdAt,
        input.userId
      );

      this.financialLedgerService.recordTransfer({
        entityType: 'main_cashbox_transfer',
        entityId: transferId,
        refType: 'main_cashbox_transfer',
        amount: input.amount,
        from: { accountType: 'cashbox', accountId: input.sourceCashboxId, note: input.note ?? 'تحويل إلى الخزنة الرئيسية' },
        to: { accountType: 'main_cashbox', accountId: input.mainCashboxId, note: input.note ?? 'تحويل وارد من خزنة فرعية' },
        metadata: withCorrelationMetadata({ sourceCashboxId: input.sourceCashboxId, mainCashboxId: input.mainCashboxId }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.userId
      });

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'cashbox.transfer_to_main',
        moduleKey: 'Main Cashbox',
        entityType: 'main_cashbox_transfer',
        entityId: transferId,
        metadata: withCorrelationMetadata(input, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });

      return { transferId, createdAt };
    });
  }

  openDrawer(input: { cashboxId: string; openingAmount: number; userId: string }) {
    const openingAmount = Number(input.openingAmount ?? 0);
    if (Number.isNaN(openingAmount) || openingAmount < 0) {
      throw new Error('الرصيد الافتتاحي يجب أن يكون رقمًا غير سالب');
    }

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
        moduleKey: 'Drawer Settlement',
        entityType: 'drawer_session',
        entityId: sessionId,
        metadata: { ...input, openingAmount },
        createdAt: openedAt
      });

      return { sessionId, openedAt };
    });
  }

  closeDrawer(input: { sessionId: string; closingAmount: number; expectedAmount?: number; reason?: string; note?: string; userId: string }) {
    this.permissionService.ensure(input.userId, 'Cashbox', 'reconcile', 'ليس لديك صلاحية تسوية الدرج');
    this.permissionService.ensure(input.userId, 'Cashbox', 'close_session', 'ليس لديك صلاحية إغلاق جلسة الدرج');

    const closingAmount = Number(input.closingAmount ?? 0);
    if (Number.isNaN(closingAmount) || closingAmount < 0) {
      throw new Error('الرصيد عند الإغلاق يجب أن يكون رقمًا غير سالب');
    }

    return withTransaction(() => {
      const session = this.getSession(input.sessionId);
      if (session.status !== 'open') throw new Error('جلسة الدرج غير موجودة أو مغلقة');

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

      if (Math.abs(differenceAmount) > 0.009) {
        const adjustment = this.financialAdjustmentService.createTreasuryAdjustment({
          accountType: 'cashbox',
          accountId: session.cashboxId,
          direction: differenceAmount > 0 ? 'in' : 'out',
          amount: Math.abs(differenceAmount),
          actorUserId: input.userId,
          note: reason ?? (differenceAmount > 0 ? 'زيادة درج' : 'عجز درج'),
          reasonCode: 'balance_correction',
          referenceCode: session.id
        });
        adjustmentId = adjustment.adjustmentId;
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
        moduleKey: 'Drawer Settlement',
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
        moduleKey: 'Drawer Settlement',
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
