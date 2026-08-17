import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { recordFinancialControlAction } from './financial-control-log.js';
import { PermissionService } from './permission.service.js';

type ReconcileScope = 'customers' | 'suppliers' | 'all';
type ReconcileActionType = 'sync_customer_balance' | 'sync_supplier_balance';

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export class ReconciliationService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly permissionService = new PermissionService()
  ) {}

  private reconcileCustomerById(customerId: string, actorUserId: string, createdAt: string) {
    const row = db.prepare(`
      SELECT c.id, c.balance as storedBalance,
             COALESCE(SUM(CASE WHEN cl.entry_type = 'debit' THEN cl.amount ELSE -cl.amount END), 0) as ledgerBalance
      FROM customers c
      LEFT JOIN customer_ledgers cl ON cl.customer_id = c.id
      WHERE c.id = ?
      GROUP BY c.id, c.balance
    `).get(customerId) as { id: string; storedBalance: number; ledgerBalance: number } | undefined;

    if (!row) throw new Error('العميل غير موجود.');

    const ledgerBalance = round2(row.ledgerBalance ?? 0);
    const storedBalance = round2(row.storedBalance ?? 0);
    const difference = round2(ledgerBalance - storedBalance);
    const changed = Math.abs(difference) >= 0.01;

    if (changed) {
      db.prepare(`UPDATE customers SET balance = ? WHERE id = ?`).run(ledgerBalance, row.id);
      this.auditService.record({
        actorUserId,
        actionType: 'financial.customer_balance_reconciled',
        moduleKey: 'Reports',
        entityType: 'customer',
        entityId: row.id,
        before: { balance: storedBalance },
        after: { balance: ledgerBalance },
        metadata: { difference, source: 'customer_ledgers' },
        createdAt
      });
    }

    return {
      actionType: 'sync_customer_balance' as const,
      referenceType: 'customer' as const,
      referenceId: row.id,
      before: storedBalance,
      after: ledgerBalance,
      difference,
      changed
    };
  }

  private reconcileSupplierById(supplierId: string, actorUserId: string, createdAt: string) {
    const row = db.prepare(`
      SELECT s.id, s.balance as storedBalance,
             COALESCE(SUM(CASE WHEN sl.entry_type = 'credit' THEN sl.amount ELSE -sl.amount END), 0) as ledgerBalance
      FROM suppliers s
      LEFT JOIN supplier_ledgers sl ON sl.supplier_id = s.id
      WHERE s.id = ?
      GROUP BY s.id, s.balance
    `).get(supplierId) as { id: string; storedBalance: number; ledgerBalance: number } | undefined;

    if (!row) throw new Error('المورد غير موجود.');

    const ledgerBalance = round2(row.ledgerBalance ?? 0);
    const storedBalance = round2(row.storedBalance ?? 0);
    const difference = round2(ledgerBalance - storedBalance);
    const changed = Math.abs(difference) >= 0.01;

    if (changed) {
      db.prepare(`UPDATE suppliers SET balance = ? WHERE id = ?`).run(ledgerBalance, row.id);
      this.auditService.record({
        actorUserId,
        actionType: 'financial.supplier_balance_reconciled',
        moduleKey: 'Reports',
        entityType: 'supplier',
        entityId: row.id,
        before: { balance: storedBalance },
        after: { balance: ledgerBalance },
        metadata: { difference, source: 'supplier_ledgers' },
        createdAt
      });
    }

    return {
      actionType: 'sync_supplier_balance' as const,
      referenceType: 'supplier' as const,
      referenceId: row.id,
      before: storedBalance,
      after: ledgerBalance,
      difference,
      changed
    };
  }

  reconcileStoredBalances(input: { scope: ReconcileScope; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'financial_control', 'manage', 'ليس لديك صلاحية تنفيذ تسويات السلامة المالية');
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      const scopes = input.scope === 'all' ? ['customers', 'suppliers'] as const : [input.scope] as const;
      const result = {
        customersUpdated: 0,
        suppliersUpdated: 0,
        totalDifferenceAbs: 0,
        updatedIds: [] as string[]
      };

      if (scopes.includes('customers')) {
        const rows = db.prepare(`
          SELECT c.id
          FROM customers c
          LEFT JOIN customer_ledgers cl ON cl.customer_id = c.id
          GROUP BY c.id, c.balance
          HAVING ABS(COALESCE(SUM(CASE WHEN cl.entry_type = 'debit' THEN cl.amount ELSE -cl.amount END), 0) - c.balance) >= 0.01
        `).all() as Array<{ id: string }>;

        for (const row of rows) {
          const action = this.reconcileCustomerById(row.id, input.actorUserId, createdAt);
          if (!action.changed) continue;
          result.customersUpdated += 1;
          result.totalDifferenceAbs = round2(result.totalDifferenceAbs + Math.abs(action.difference));
          result.updatedIds.push(row.id);
        }
      }

      if (scopes.includes('suppliers')) {
        const rows = db.prepare(`
          SELECT s.id
          FROM suppliers s
          LEFT JOIN supplier_ledgers sl ON sl.supplier_id = s.id
          GROUP BY s.id, s.balance
          HAVING ABS(COALESCE(SUM(CASE WHEN sl.entry_type = 'credit' THEN sl.amount ELSE -sl.amount END), 0) - s.balance) >= 0.01
        `).all() as Array<{ id: string }>;

        for (const row of rows) {
          const action = this.reconcileSupplierById(row.id, input.actorUserId, createdAt);
          if (!action.changed) continue;
          result.suppliersUpdated += 1;
          result.totalDifferenceAbs = round2(result.totalDifferenceAbs + Math.abs(action.difference));
          result.updatedIds.push(row.id);
        }
      }

      recordFinancialControlAction({
        actionKind: 'reconciliation',
        ruleKey: `safe_reconcile_${input.scope}`,
        targetEntityType: 'financial_consistency',
        targetEntityId: input.scope,
        status: result.customersUpdated || result.suppliersUpdated ? 'executed' : 'skipped',
        metadata: result,
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'financial.safe_reconciliation_executed',
        moduleKey: 'Reports',
        entityType: 'financial_consistency',
        entityId: input.scope,
        metadata: result,
        createdAt
      });

      return {
        ...result,
        scope: input.scope,
        createdAt
      };
    });
  }

  executeIssueAction(input: { actionType: ReconcileActionType; referenceId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'financial_control', 'manage', 'ليس لديك صلاحية تنفيذ إجراءات السلامة المالية');
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      let action: ReturnType<ReconciliationService['reconcileCustomerById']> | ReturnType<ReconciliationService['reconcileSupplierById']>;

      if (input.actionType === 'sync_customer_balance') {
        action = this.reconcileCustomerById(input.referenceId, input.actorUserId, createdAt);
      } else if (input.actionType === 'sync_supplier_balance') {
        action = this.reconcileSupplierById(input.referenceId, input.actorUserId, createdAt);
      } else {
        throw new Error('نوع الإجراء غير مدعوم.');
      }

      recordFinancialControlAction({
        actionKind: 'reconciliation',
        ruleKey: input.actionType,
        targetEntityType: action.referenceType,
        targetEntityId: input.referenceId,
        status: action.changed ? 'executed' : 'skipped',
        metadata: action,
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'financial.issue_reconciliation_action_executed',
        moduleKey: 'Reports',
        entityType: 'financial_consistency_issue',
        entityId: `${input.actionType}:${input.referenceId}`,
        metadata: action,
        createdAt
      });

      return {
        ...action,
        createdAt,
        executed: true
      };
    });
  }

  executeManyIssueActions(input: { actions: Array<{ actionType: ReconcileActionType; referenceId: string }>; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'financial_control', 'manage', 'ليس لديك صلاحية تنفيذ الإجراءات الجماعية للسلامة المالية');
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      const results: Array<{
        actionType: ReconcileActionType;
        referenceType: 'customer' | 'supplier';
        referenceId: string;
        before: number;
        after: number;
        difference: number;
        changed: boolean;
      }> = [];

      for (const action of input.actions) {
        const normalizedActionType = action.actionType;
        const normalizedReferenceId = String(action.referenceId ?? '').trim();
        if (!normalizedReferenceId) continue;
        if (normalizedActionType === 'sync_customer_balance') {
          results.push(this.reconcileCustomerById(normalizedReferenceId, input.actorUserId, createdAt));
        } else if (normalizedActionType === 'sync_supplier_balance') {
          results.push(this.reconcileSupplierById(normalizedReferenceId, input.actorUserId, createdAt));
        }
      }

      const summary = {
        executedCount: results.length,
        changedCount: results.filter((item) => item.changed).length,
        skippedCount: results.filter((item) => !item.changed).length,
        totalDifferenceAbs: round2(results.reduce((sum, item) => sum + Math.abs(item.difference ?? 0), 0)),
        results,
        createdAt
      };

      recordFinancialControlAction({
        actionKind: 'reconciliation',
        ruleKey: 'batch_issue_reconciliation',
        targetEntityType: 'financial_consistency_issue_batch',
        targetEntityId: `batch:${results.length}`,
        status: summary.changedCount > 0 ? 'executed' : 'skipped',
        metadata: summary,
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'financial.issue_reconciliation_batch_executed',
        moduleKey: 'Reports',
        entityType: 'financial_consistency_issue_batch',
        entityId: `batch:${results.length}`,
        metadata: summary,
        createdAt
      });

      return summary;
    });
  }
}
