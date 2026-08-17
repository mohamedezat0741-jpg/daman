import { BaseRepository } from './base.repository.js';
import { FinancialLedgerService } from '../services/financial-ledger.service.js';
import { prepareFinancialIntegrityContext } from '../services/financial-integrity-guard.js';
import { CashboxControlService } from '../services/cashbox-control.service.js';
import { ShiftEngineService } from '../services/shift-engine.service.js';

export class CashboxRepository extends BaseRepository {
  private readonly cashboxControlService = new CashboxControlService();
  private readonly shiftEngineService = new ShiftEngineService();

  constructor(private readonly financialLedgerService = new FinancialLedgerService()) {
    super();
  }

  addTransaction(input: {
    cashboxId: string;
    direction: 'in' | 'out';
    amount: number;
    refType: string;
    refId: string;
    note?: string;
    createdAt: string;
    createdBy: string;
    actorStaffId?: string | null;
    ledgerEntityType?: string;
    ledgerEntityId?: string;
    ledgerMetadata?: unknown;
    skipLedger?: boolean;
    transactionId?: string;
  }) {
    const staffContext = this.shiftEngineService.ensureCanHandleCashbox({ staffId: input.actorStaffId ?? null, cashboxId: input.cashboxId });
    const actorStaffId = input.actorStaffId ?? staffContext.staffId;
    this.cashboxControlService.ensureAction({
      cashboxId: input.cashboxId,
      action: input.direction === 'out' ? 'transaction_out' : 'transaction_in',
      amount: Number(input.amount),
      userId: input.createdBy,
      note: input.note
    });


    const transactionId = input.transactionId ?? crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO cashbox_transactions (
        id, cashbox_id, direction, amount, ref_type, ref_id, note, created_at, created_by, actor_staff_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      transactionId,
      input.cashboxId,
      input.direction,
      input.amount,
      input.refType,
      input.refId,
      input.note ?? null,
      input.createdAt,
      input.createdBy,
      actorStaffId
    );

    if (!input.skipLedger) {
      const guard = prepareFinancialIntegrityContext({
        scope: 'cashbox_repository.add_transaction',
        origin: `cashbox:${input.refType}`,
        entityType: input.ledgerEntityType ?? 'cashbox_transaction',
        entityId: input.ledgerEntityId ?? input.refId,
        refType: input.refType,
        metadata: { ...(typeof input.ledgerMetadata === 'object' && input.ledgerMetadata ? input.ledgerMetadata as Record<string, unknown> : {}), actorStaffId, staffName: staffContext.staffName },
        createdAt: input.createdAt,
        createdBy: input.createdBy
      });
      this.financialLedgerService.recordMovement({
        accountType: 'cashbox',
        accountId: input.cashboxId,
        direction: input.direction,
        amount: Number(input.amount),
        entityType: input.ledgerEntityType ?? 'cashbox_transaction',
        entityId: input.ledgerEntityId ?? input.refId,
        refType: input.refType,
        note: input.note,
        metadata: guard.metadata,
        correlationId: guard.correlationId,
        createdAt: input.createdAt,
        createdBy: input.createdBy
      });
    }
    return { transactionId };
  }
}
