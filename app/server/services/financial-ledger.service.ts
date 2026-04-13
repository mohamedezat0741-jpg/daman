import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { prepareFinancialIntegrityContext, assertLedgerWriteRecorded } from './financial-integrity-guard.js';

type FinancialAccountType = 'cashbox' | 'main_cashbox' | 'wallet';

type LedgerMovementInput = {
  accountType: FinancialAccountType;
  accountId: string;
  direction: 'in' | 'out';
  amount: number;
  feeAmount?: number;
  netAmount?: number;
  entityType: string;
  entityId: string;
  refType: string;
  referenceCode?: string;
  note?: string;
  counterpartyAccountType?: FinancialAccountType;
  counterpartyAccountId?: string;
  metadata?: unknown;
  correlationId?: string;
  createdAt: string;
  createdBy: string;
};

export class FinancialLedgerService {
  recordMovement(input: LedgerMovementInput) {
    const amount = Number(input.amount ?? 0);
    const feeAmount = Math.max(0, Number(input.feeAmount ?? 0));
    const netAmount = Number(input.netAmount ?? amount);
    if (!input.accountId?.trim()) throw new Error('accountId مطلوب لتسجيل الحركة المالية');
    if (!input.entityType?.trim()) throw new Error('entityType مطلوب لتسجيل الحركة المالية');
    if (!input.entityId?.trim()) throw new Error('entityId مطلوب لتسجيل الحركة المالية');
    if (amount <= 0 || Number.isNaN(amount)) throw new Error('amount يجب أن يكون أكبر من صفر');
    if (Number.isNaN(netAmount) || netAmount < 0) throw new Error('netAmount غير صالح');
    const guard = prepareFinancialIntegrityContext({
      scope: 'financial_ledger.record_movement',
      origin: `${input.entityType}:${input.refType}`,
      entityType: input.entityType,
      entityId: input.entityId,
      refType: input.refType,
      metadata: typeof input.metadata === 'object' && input.metadata ? input.metadata as Record<string, unknown> : undefined,
      correlationId: input.correlationId,
      createdAt: input.createdAt,
      createdBy: input.createdBy
    });

    const result = db.prepare(`
      INSERT INTO financial_ledger_entries (
        id, account_type, account_id, direction, amount, fee_amount, net_amount,
        entity_type, entity_id, ref_type, reference_code, note,
        counterparty_account_type, counterparty_account_id, metadata_json, correlation_id,
        created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.accountType,
      input.accountId,
      input.direction,
      amount,
      feeAmount,
      netAmount,
      input.entityType,
      input.entityId,
      input.refType,
      input.referenceCode ?? null,
      input.note ?? null,
      input.counterpartyAccountType ?? null,
      input.counterpartyAccountId ?? null,
      JSON.stringify(guard.metadata),
      guard.correlationId,
      input.createdAt,
      input.createdBy
    );

    assertLedgerWriteRecorded({
      scope: 'financial_ledger.record_movement',
      entityType: input.entityType,
      entityId: input.entityId,
      refType: input.refType,
      correlationId: guard.correlationId,
      metadata: guard.metadata,
      createdAt: input.createdAt,
      createdBy: input.createdBy,
      changes: Number(result.changes ?? 0)
    });
  }

  recordTransfer(input: {
    entityType: string;
    entityId: string;
    refType: string;
    amount: number;
    from: { accountType: FinancialAccountType; accountId: string; feeAmount?: number; netAmount?: number; note?: string; referenceCode?: string };
    to: { accountType: FinancialAccountType; accountId: string; feeAmount?: number; netAmount?: number; note?: string; referenceCode?: string };
    metadata?: unknown;
    correlationId?: string;
    createdAt: string;
    createdBy: string;
  }) {
    this.recordMovement({
      accountType: input.from.accountType,
      accountId: input.from.accountId,
      direction: 'out',
      amount: input.amount,
      feeAmount: input.from.feeAmount,
      netAmount: input.from.netAmount,
      entityType: input.entityType,
      entityId: input.entityId,
      refType: input.refType,
      referenceCode: input.from.referenceCode,
      note: input.from.note,
      counterpartyAccountType: input.to.accountType,
      counterpartyAccountId: input.to.accountId,
      metadata: input.metadata,
      correlationId: input.correlationId,
      createdAt: input.createdAt,
      createdBy: input.createdBy
    });

    this.recordMovement({
      accountType: input.to.accountType,
      accountId: input.to.accountId,
      direction: 'in',
      amount: input.amount,
      feeAmount: input.to.feeAmount,
      netAmount: input.to.netAmount,
      entityType: input.entityType,
      entityId: input.entityId,
      refType: input.refType,
      referenceCode: input.to.referenceCode,
      note: input.to.note,
      counterpartyAccountType: input.from.accountType,
      counterpartyAccountId: input.from.accountId,
      metadata: input.metadata,
      correlationId: input.correlationId,
      createdAt: input.createdAt,
      createdBy: input.createdBy
    });
  }

  getAccountBalance(accountType: FinancialAccountType, accountId: string) {
    const row = db.prepare(`
      SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as balance
      FROM financial_ledger_entries
      WHERE account_type = ? AND account_id = ?
    `).get(accountType, accountId) as { balance: number } | undefined;
    return Number(row?.balance ?? 0);
  }
}
