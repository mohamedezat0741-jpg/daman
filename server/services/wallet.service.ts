import crypto from 'node:crypto';
import { withTransaction } from '../db/database.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { AuditService } from './audit.service.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';

export class WalletService {
  constructor(
    private readonly walletRepo = new WalletRepository(),
    private readonly auditService = new AuditService()
  ) {}

  transfer(input: {
    sourceWalletId: string;
    targetWalletId: string;
    amount: number;
    feeAmount: number;
    referenceCode?: string;
    userId: string;
  }) {
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      const transferId = crypto.randomUUID();
      const correlation = createCorrelationContext(`wallet_transfer:${transferId}`);
      this.walletRepo.addTransaction({
        walletId: input.sourceWalletId,
        direction: 'out',
        amount: input.amount,
        feeAmount: input.feeAmount,
        netAmount: input.amount + input.feeAmount,
        refType: 'wallet_transfer',
        refId: transferId,
        referenceCode: input.referenceCode,
        createdAt,
        createdBy: input.userId,
        ledgerMetadata: withCorrelationMetadata({ accountingRuleKey: 'wallet_transfer_wallet_leg' }, correlation)
      });
      this.walletRepo.addTransaction({
        walletId: input.targetWalletId,
        direction: 'in',
        amount: input.amount,
        netAmount: input.amount,
        refType: 'wallet_transfer',
        refId: transferId,
        referenceCode: input.referenceCode,
        createdAt,
        createdBy: input.userId,
        ledgerMetadata: withCorrelationMetadata({ accountingRuleKey: 'wallet_transfer_wallet_leg' }, correlation)
      });
      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'wallet.transfer',
        moduleKey: 'Wallets',
        entityType: 'wallet_transfer',
        entityId: transferId,
        metadata: withCorrelationMetadata(input, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });
      return { transferId };
    });
  }
}
