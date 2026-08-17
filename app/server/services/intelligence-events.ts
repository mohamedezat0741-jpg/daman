import type { SystemEvent, SystemEventSource } from './intelligence-runtime.service.js';

function safeNumber(value: unknown, fallback = 0) {
  const parsed = Number(value ?? fallback);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function firstString(input: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

function firstNumber(input: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = input[key];
    const parsed = safeNumber(value, NaN);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function buildIntelligenceEvent(input: {
  type: string;
  source: SystemEventSource | string;
  actorUserId?: string | null;
  sessionId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  amount?: number | null;
  payload?: Record<string, unknown>;
  replay?: { action: string; payload: Record<string, unknown> } | null;
  staffId?: string | null;
}): SystemEvent {
  const payload = input.payload ?? {};
  const cashboxId = firstString(payload, ['cashboxId', 'fromCashboxId', 'toCashboxId', 'drawerId']);
  const machineId = firstString(payload, ['machineId', 'serviceMachineId', 'machine_id']);
  const amount = input.amount ?? firstNumber(payload, ['amount', 'total', 'totalAmount', 'paidAmount', 'difference', 'differenceAmount', 'transferAmount']);
  return {
    type: input.type,
    source: input.source,
    actorUserId: input.actorUserId ?? firstString(payload, ['userId', 'actorUserId', 'createdBy']),
    sessionId: input.sessionId ?? firstString(payload, ['sessionId', 'shiftId', 'drawerSessionId']),
    cashboxId,
    machineId,
    staffId: input.staffId ?? firstString(payload, ['staffId', 'salesStaffId', 'actorStaffId']) ?? null,
    entityType: input.entityType ?? firstString(payload, ['entityType']) ?? null,
    entityId: input.entityId ?? firstString(payload, ['entityId', 'saleId', 'returnId', 'expenseId', 'reconciliationId']) ?? null,
    amount,
    payload,
    replay: input.replay ?? null
  };
}

export function buildPosSaleEvent(payload: Record<string, unknown>, actorUserId: string): SystemEvent {
  return buildIntelligenceEvent({ type: 'pos.sale.create.requested', source: 'pos', actorUserId, entityType: 'sale', amount: firstNumber(payload, ['total', 'totalAmount', 'grandTotal', 'netTotal']), payload, replay: { action: 'sales:create', payload } });
}

export function buildReturnEvent(payload: Record<string, unknown>, actorUserId: string): SystemEvent {
  return buildIntelligenceEvent({ type: 'pos.return.create.requested', source: 'pos', actorUserId, entityType: 'return', amount: firstNumber(payload, ['refundAmount', 'totalRefund', 'total', 'amount']), payload, replay: { action: 'returns:create', payload } });
}

export function buildExpenseEvent(payload: Record<string, unknown>, actorUserId: string): SystemEvent {
  return buildIntelligenceEvent({ type: 'expense.create.requested', source: 'cashbox', actorUserId, entityType: 'expense', amount: firstNumber(payload, ['amount', 'total']), payload, replay: { action: 'expenses:create', payload } });
}

export function buildCashboxEvent(type: string, payload: Record<string, unknown>, actorUserId: string, replayAction: string): SystemEvent {
  return buildIntelligenceEvent({ type, source: 'cashbox', actorUserId, entityType: 'cashbox_operation', amount: firstNumber(payload, ['amount', 'difference', 'differenceAmount', 'transferAmount', 'closingBalance', 'actualBalance']), payload, replay: { action: replayAction, payload } });
}
