import { BaseRepository } from './base.repository.js';
import { BusinessRulesService } from '../services/business-rules.service.js';
import { FinancialLedgerService } from '../services/financial-ledger.service.js';
import { prepareFinancialIntegrityContext } from '../services/financial-integrity-guard.js';

export class WalletRepository extends BaseRepository {
  private readonly businessRulesService = new BusinessRulesService();

  constructor(private readonly financialLedgerService = new FinancialLedgerService()) {
    super();
  }

  addTransaction(input: {
    walletId: string;
    direction: 'in' | 'out';
    amount: number;
    feeAmount?: number;
    netAmount: number;
    refType: string;
    refId: string;
    referenceCode?: string;
    createdAt: string;
    createdBy: string;
    ledgerEntityType?: string;
    ledgerEntityId?: string;
    ledgerMetadata?: unknown;
    skipLedger?: boolean;
  }) {
    if (input.direction === 'out' && !this.businessRulesService.shouldAllowNegativeWallet()) {
      const balanceRow = this.db.prepare(`
        SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as balance
        FROM wallet_transactions
        WHERE wallet_id = ?
      `).get(input.walletId) as { balance: number };
      const balance = Number(balanceRow?.balance ?? 0);
      if (balance - Number(input.netAmount) < -0.001) throw new Error(`رصيد المحفظة لا يكفي لهذه الحركة (${balance})`);
    }

    this.db.prepare(`
      INSERT INTO wallet_transactions (
        id, wallet_id, direction, amount, fee_amount, net_amount, ref_type, ref_id, reference_code, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.walletId,
      input.direction,
      input.amount,
      input.feeAmount ?? 0,
      input.netAmount,
      input.refType,
      input.refId,
      input.referenceCode ?? null,
      input.createdAt,
      input.createdBy
    );

    if (!input.skipLedger) {
      const guard = prepareFinancialIntegrityContext({
        scope: 'wallet_repository.add_transaction',
        origin: `wallet:${input.refType}`,
        entityType: input.ledgerEntityType ?? 'wallet_transaction',
        entityId: input.ledgerEntityId ?? input.refId,
        refType: input.refType,
        metadata: typeof input.ledgerMetadata === 'object' && input.ledgerMetadata ? input.ledgerMetadata as Record<string, unknown> : undefined,
        createdAt: input.createdAt,
        createdBy: input.createdBy
      });
      this.financialLedgerService.recordMovement({
        accountType: 'wallet',
        accountId: input.walletId,
        direction: input.direction,
        amount: Number(input.amount),
        feeAmount: Number(input.feeAmount ?? 0),
        netAmount: Number(input.netAmount),
        entityType: input.ledgerEntityType ?? 'wallet_transaction',
        entityId: input.ledgerEntityId ?? input.refId,
        refType: input.refType,
        referenceCode: input.referenceCode,
        metadata: guard.metadata,
        correlationId: guard.correlationId,
        createdAt: input.createdAt,
        createdBy: input.createdBy
      });
    }
  }
}
