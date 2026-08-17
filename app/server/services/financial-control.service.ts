import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { recordFinancialControlAction } from './financial-control-log.js';
import { ServiceMachineService } from './service-machine.service.js';
import { WalletTransferService } from './wallet-transfer.service.js';
import { PermissionService } from './permission.service.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';

type ReversalTargetType = 'wallet_transfer' | 'service_machine_transaction';

type FinancialReversalRule = {
  key: string;
  targetType: ReversalTargetType;
  description: string;
  permission: { moduleKey: string; actionKey: string; label: string };
  resolveStatus: (targetId: string) => { status: string | null; reversedFromId?: string | null; refType?: string | null } | null;
  execute: (input: { targetId: string; actorUserId: string; note?: string; correlationId?: string }) => { reverseId: string };
};

export class FinancialControlService {
  private readonly reversalRules: Record<ReversalTargetType, FinancialReversalRule>;

  constructor(
    private readonly auditService = new AuditService(),
    private readonly walletTransferService = new WalletTransferService(),
    private readonly serviceMachineService = new ServiceMachineService(),
    private readonly permissionService = new PermissionService()
  ) {
    this.reversalRules = {
      wallet_transfer: {
        key: 'wallet_transfer_reversal',
        targetType: 'wallet_transfer',
        description: 'عكس تحويل محفظة عبر محرك مركزي',
        permission: { moduleKey: 'wallet_transfers', actionKey: 'reverse', label: 'ليس لديك صلاحية عكس عمليات المحافظ' },
        resolveStatus: (targetId) => {
          const row = db.prepare(`SELECT status, reversed_from_id as reversedFromId FROM wallet_transfer_operations WHERE id = ?`).get(targetId) as { status: string; reversedFromId?: string | null } | undefined;
          return row ? { status: row.status, reversedFromId: row.reversedFromId ?? null, refType: 'wallet_cash_transfer' } : null;
        },
        execute: ({ targetId, actorUserId, note, correlationId }) => this.walletTransferService.reverseOperation({ operationId: targetId, actorUserId, note, correlationId })
      },
      service_machine_transaction: {
        key: 'service_machine_transaction_reversal',
        targetType: 'service_machine_transaction',
        description: 'عكس حركة ماكينة خدمات عبر محرك مركزي',
        permission: { moduleKey: 'service_machines', actionKey: 'reverse', label: 'ليس لديك صلاحية عكس حركات ماكينات الخدمات' },
        resolveStatus: (targetId) => {
          const row = db.prepare(`SELECT status, reversed_from_id as reversedFromId, tx_type as refType FROM service_machine_transactions WHERE id = ?`).get(targetId) as { status: string; reversedFromId?: string | null; refType?: string | null } | undefined;
          return row ? { status: row.status, reversedFromId: row.reversedFromId ?? null, refType: row.refType ?? null } : null;
        },
        execute: ({ targetId, actorUserId, note, correlationId }) => this.serviceMachineService.reverseTransaction({ transactionId: targetId, actorUserId, note, correlationId })
      }
    };
  }

  executeReversal(input: { targetType: ReversalTargetType; targetId: string; actorUserId: string; note?: string }) {
    const targetId = String(input.targetId ?? '').trim();
    if (!targetId) throw new Error('المعرّف المطلوب للعكس غير موجود');
    const rule = this.reversalRules[input.targetType];
    if (!rule) throw new Error('نوع عملية العكس غير مدعوم');
    this.permissionService.ensure(input.actorUserId, rule.permission.moduleKey, rule.permission.actionKey, rule.permission.label);

    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      const correlation = createCorrelationContext(`reversal:${input.targetType}`);
      const state = rule.resolveStatus(targetId);
      if (!state) throw new Error('العملية المطلوب عكسها غير موجودة');
      if (state.status === 'reversed') {
        recordFinancialControlAction({
          actionKind: 'reversal',
          ruleKey: rule.key,
          targetEntityType: input.targetType,
          targetEntityId: targetId,
          targetRefType: state.refType ?? null,
          targetReferenceId: targetId,
          status: 'skipped',
          note: 'تم تجاهل طلب العكس لأن العملية معكوسة بالفعل',
          metadata: withCorrelationMetadata({ alreadyReversed: true, reversedFromId: state.reversedFromId ?? null }, correlation),
          correlationId: correlation.correlationId,
          createdAt,
          createdBy: input.actorUserId
        });
        return { reverseId: state.reversedFromId ?? null, skipped: true };
      }

      const result = rule.execute({ targetId, actorUserId: input.actorUserId, note: input.note, correlationId: correlation.correlationId });

      recordFinancialControlAction({
        actionKind: 'reversal',
        ruleKey: rule.key,
        targetEntityType: input.targetType,
        targetEntityId: targetId,
        targetRefType: state.refType ?? null,
        targetReferenceId: result.reverseId,
        status: 'executed',
        note: input.note ?? null,
        metadata: withCorrelationMetadata({ description: rule.description, reverseId: result.reverseId }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'financial.reversal_engine_executed',
        moduleKey: 'financial_control',
        entityType: input.targetType,
        entityId: targetId,
        metadata: withCorrelationMetadata({ ruleKey: rule.key, reverseId: result.reverseId }, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });

      return { ...result, skipped: false };
    });
  }

  getSnapshot() {
    const row = db.prepare(`
      SELECT
        COALESCE((SELECT COUNT(*) FROM financial_control_actions WHERE action_kind = 'reversal' AND status = 'executed'), 0) as executedReversals,
        COALESCE((SELECT COUNT(*) FROM financial_control_actions WHERE action_kind = 'reversal' AND status = 'skipped'), 0) as skippedReversals,
        COALESCE((SELECT COUNT(*) FROM financial_control_actions WHERE action_kind = 'reconciliation' AND status = 'executed'), 0) as executedReconciliations,
        COALESCE((SELECT COUNT(*) FROM financial_control_actions WHERE action_kind = 'reconciliation' AND status = 'skipped'), 0) as skippedReconciliations,
        COALESCE((SELECT COUNT(*) FROM financial_control_actions WHERE action_kind = 'adjustment' AND status = 'executed'), 0) as executedAdjustments,
        COALESCE((SELECT SUM(amount) FROM financial_adjustments), 0) as adjustmentAmountTotal,
        COALESCE((SELECT COUNT(*) FROM wallet_transfer_operations WHERE status = 'posted'), 0) as postedWalletTransfers,
        COALESCE((SELECT COUNT(*) FROM wallet_transfer_operations WHERE status = 'reversed'), 0) as reversedWalletTransfers,
        COALESCE((SELECT COUNT(*) FROM service_machine_transactions WHERE status = 'posted'), 0) as postedServiceMachineTransactions,
        COALESCE((SELECT COUNT(*) FROM service_machine_transactions WHERE status = 'reversed'), 0) as reversedServiceMachineTransactions
    `).get() as Record<string, number> | undefined;

    return {
      supportedReversalRules: Object.keys(this.reversalRules).length,
      executedReversals: Number(row?.executedReversals ?? 0),
      skippedReversals: Number(row?.skippedReversals ?? 0),
      executedReconciliations: Number(row?.executedReconciliations ?? 0),
      skippedReconciliations: Number(row?.skippedReconciliations ?? 0),
      executedAdjustments: Number(row?.executedAdjustments ?? 0),
      adjustmentAmountTotal: Number(row?.adjustmentAmountTotal ?? 0),
      postedWalletTransfers: Number(row?.postedWalletTransfers ?? 0),
      reversedWalletTransfers: Number(row?.reversedWalletTransfers ?? 0),
      postedServiceMachineTransactions: Number(row?.postedServiceMachineTransactions ?? 0),
      reversedServiceMachineTransactions: Number(row?.reversedServiceMachineTransactions ?? 0)
    };
  }
}
