import { BaseRepository } from './base.repository.js';
import { BusinessRulesService } from '../services/business-rules.service.js';
import { FinancialLedgerService } from '../services/financial-ledger.service.js';
import { prepareFinancialIntegrityContext } from '../services/financial-integrity-guard.js';

export class CashboxRepository extends BaseRepository {
  private readonly businessRulesService = new BusinessRulesService();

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
    ledgerEntityType?: string;
    ledgerEntityId?: string;
    ledgerMetadata?: unknown;
    skipLedger?: boolean;
  }) {
    if (input.direction === 'out' && !this.businessRulesService.shouldAllowNegativeCashbox()) {
      const balanceRow = this.db.prepare(`
        SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance
        FROM cashbox_transactions
        WHERE cashbox_id = ?
      `).get(input.cashboxId) as { balance: number };
      const balance = Number(balanceRow?.balance ?? 0);
      if (balance - Number(input.amount) < -0.001) throw new Error(`الرصيد الحالي للخزنة لا يكفي لهذه الحركة (${balance})`);
    }

    this.db.prepare(`
      INSERT INTO cashbox_transactions (
        id, cashbox_id, direction, amount, ref_type, ref_id, note, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.cashboxId,
      input.direction,
      input.amount,
      input.refType,
      input.refId,
      input.note ?? null,
      input.createdAt,
      input.createdBy
    );

    if (!input.skipLedger) {
      const guard = prepareFinancialIntegrityContext({
        scope: 'cashbox_repository.add_transaction',
        origin: `cashbox:${input.refType}`,
        entityType: input.ledgerEntityType ?? 'cashbox_transaction',
        entityId: input.ledgerEntityId ?? input.refId,
        refType: input.refType,
        metadata: typeof input.ledgerMetadata === 'object' && input.ledgerMetadata ? input.ledgerMetadata as Record<string, unknown> : undefined,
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
  }
}
