import type { IntelligenceRuntimeService, SystemEvent } from './intelligence-runtime.service.js';
import { isIntelligenceChecked } from './intelligence-runtime.service.js';
import { buildCashboxEvent, buildExpenseEvent, buildIntelligenceEvent, buildPosSaleEvent, buildReturnEvent } from './intelligence-events.js';

type AnyRecord = Record<string, unknown>;
type AnyFn = (...args: any[]) => any;

type GuardedMethod = {
  service: AnyRecord;
  method: string;
  buildEvent: (payload: AnyRecord, actorUserId: string) => SystemEvent;
};

const SERVICE_GUARD_FLAG = Symbol.for('daman.intelligence.serviceGuarded');

function asPayload(args: unknown[]) {
  const first = args[0];
  if (first && typeof first === 'object') return first as AnyRecord;
  return { value: first } as AnyRecord;
}

function actorFrom(payload: AnyRecord) {
  for (const key of ['actorUserId', 'userId', 'createdBy', 'updatedBy', 'approvedBy']) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return 'system';
}

function wrapMethod(runtime: IntelligenceRuntimeService, spec: GuardedMethod) {
  const original = spec.service?.[spec.method] as AnyFn | undefined;
  if (typeof original !== 'function') return false;
  const current = original as AnyFn & { [SERVICE_GUARD_FLAG]?: boolean };
  if (current[SERVICE_GUARD_FLAG]) return true;

  const wrapped = function guardedIntelligenceMethod(this: unknown, ...args: unknown[]) {
    const payload = asPayload(args);
    if (!isIntelligenceChecked(payload)) {
      runtime.enforce(spec.buildEvent(payload, actorFrom(payload)));
    }
    return original.apply(this, args);
  } as AnyFn & { [SERVICE_GUARD_FLAG]?: boolean };

  wrapped[SERVICE_GUARD_FLAG] = true;
  spec.service[spec.method] = wrapped;
  return true;
}

function genericEvent(type: string, source: string, entityType: string, replayAction: string) {
  return (payload: AnyRecord, actorUserId: string) => buildIntelligenceEvent({
    type,
    source,
    actorUserId,
    entityType,
    payload,
    replay: { action: replayAction, payload }
  });
}

export function attachIntelligenceServiceGuards(registry: AnyRecord, runtime: IntelligenceRuntimeService) {
  const specs: GuardedMethod[] = [
    { service: registry.salesService as AnyRecord, method: 'createSale', buildEvent: buildPosSaleEvent },
    { service: registry.returnsService as AnyRecord, method: 'createReturn', buildEvent: buildReturnEvent },
    { service: registry.expenseService as AnyRecord, method: 'createExpense', buildEvent: buildExpenseEvent },

    { service: registry.cashManagementService as AnyRecord, method: 'transferToMainCashbox', buildEvent: (p, a) => buildCashboxEvent('cashbox.transfer_to_main.requested', p, a, 'cashbox:transfer-to-main') },
    { service: registry.cashManagementService as AnyRecord, method: 'reconcileCashbox', buildEvent: (p, a) => buildCashboxEvent('cashbox.reconcile.requested', p, a, 'cashbox:reconcile') },
    { service: registry.cashManagementService as AnyRecord, method: 'closeDrawer', buildEvent: (p, a) => buildCashboxEvent('drawer.close.requested', p, a, 'drawer:close') },
    { service: registry.cashManagementService as AnyRecord, method: 'openDrawer', buildEvent: (p, a) => buildCashboxEvent('drawer.open.requested', p, a, 'drawer:open') },
    { service: registry.cashManagementService as AnyRecord, method: 'setCashboxState', buildEvent: (p, a) => buildCashboxEvent('cashbox.state.change.requested', p, a, 'cashbox:set-state') },
    { service: registry.cashManagementService as AnyRecord, method: 'updateCashboxPolicy', buildEvent: (p, a) => buildCashboxEvent('cashbox.policy.update.requested', p, a, 'cashbox:update-policy') },

    { service: registry.walletTransferService as AnyRecord, method: 'createTransfer', buildEvent: genericEvent('wallet.transfer.create.requested', 'cashbox', 'wallet_transfer', 'wallet-transfer:create') },
    { service: registry.walletTransferService as AnyRecord, method: 'approveTransfer', buildEvent: genericEvent('wallet.transfer.approve.requested', 'cashbox', 'wallet_transfer', 'wallet-transfer:approve') },
    { service: registry.walletService as AnyRecord, method: 'transfer', buildEvent: genericEvent('wallet.transfer.requested', 'cashbox', 'wallet_transfer', 'wallet:transfer') },
    { service: registry.walletService as AnyRecord, method: 'adjustBalance', buildEvent: genericEvent('wallet.adjust_balance.requested', 'cashbox', 'wallet_adjustment', 'wallet:adjust-balance') },

    { service: registry.serviceMachineService as AnyRecord, method: 'recharge', buildEvent: genericEvent('machine.recharge.requested', 'service_machine', 'machine_transaction', 'machine:recharge') },
    { service: registry.serviceMachineService as AnyRecord, method: 'sellService', buildEvent: genericEvent('machine.sale.requested', 'service_machine', 'machine_transaction', 'machine:sell') },
    { service: registry.serviceMachineService as AnyRecord, method: 'sellServiceForPosPayment', buildEvent: genericEvent('machine.pos_payment_sale.requested', 'service_machine', 'machine_transaction', 'machine:sell-pos-payment') },
    { service: registry.serviceMachineService as AnyRecord, method: 'settleAgent', buildEvent: genericEvent('machine.settle_agent.requested', 'service_machine', 'machine_settlement', 'machine:settle-agent') },
    { service: registry.serviceMachineService as AnyRecord, method: 'createReconciliation', buildEvent: genericEvent('machine.reconciliation.requested', 'service_machine', 'machine_reconciliation', 'machine:reconcile') },
    { service: registry.serviceMachineService as AnyRecord, method: 'approveMachineReconciliation', buildEvent: genericEvent('machine.reconciliation.approve.requested', 'service_machine', 'machine_reconciliation', 'machine:reconcile-approve') },
    { service: registry.serviceMachineService as AnyRecord, method: 'rejectMachineReconciliation', buildEvent: genericEvent('machine.reconciliation.reject.requested', 'service_machine', 'machine_reconciliation', 'machine:reconcile-reject') },
    { service: registry.serviceMachineService as AnyRecord, method: 'reverseTransaction', buildEvent: genericEvent('machine.transaction.reverse.requested', 'service_machine', 'machine_transaction', 'machine:reverse-transaction') },
    { service: registry.serviceMachineService as AnyRecord, method: 'reverseSettlement', buildEvent: genericEvent('machine.settlement.reverse.requested', 'service_machine', 'machine_settlement', 'machine:reverse-settlement') },

    { service: registry.financialAdjustmentService as AnyRecord, method: 'createAdjustment', buildEvent: genericEvent('financial.adjustment.create.requested', 'ledger', 'financial_adjustment', 'financial-adjustment:create') },
    { service: registry.financialPostingService as AnyRecord, method: 'postManualEntry', buildEvent: genericEvent('ledger.manual_post.requested', 'ledger', 'ledger_entry', 'ledger:manual-post') },
    { service: registry.purchaseService as AnyRecord, method: 'postPurchase', buildEvent: genericEvent('purchase.post.requested', 'ledger', 'purchase', 'purchase:post') },
    { service: registry.purchaseService as AnyRecord, method: 'payPurchase', buildEvent: genericEvent('purchase.payment.requested', 'cashbox', 'purchase_payment', 'purchase:pay') },
    { service: registry.repairService as AnyRecord, method: 'collectPayment', buildEvent: genericEvent('repair.payment.collect.requested', 'cashbox', 'repair_payment', 'repair:collect-payment') }
  ];

  let guarded = 0;
  for (const spec of specs) {
    if (wrapMethod(runtime, spec)) guarded += 1;
  }
  return { guarded };
}
