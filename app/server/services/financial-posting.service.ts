import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import type { PostingMethod, PostingRuleKey } from './financial-posting-rules.js';
import { resolvePostingRule } from './financial-posting-rules.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';

type SharedPostingInput = {
  entityType: string;
  entityId: string;
  amount: number;
  method: PostingMethod;
  createdAt: string;
  createdBy: string;
  actorStaffId?: string | null;
  note?: string;
  cashboxId?: string | null;
  walletId?: string | null;
  referenceCode?: string | null;
  terminalId?: string | null;
  metadata?: Record<string, unknown>;
};

export class FinancialPostingService {
  constructor(
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly walletRepo = new WalletRepository()
  ) {}

  postSalePayment(input: SharedPostingInput) {
    this.post('sale_payment', input);
  }

  postPurchasePayment(input: SharedPostingInput) {
    this.post('purchase_payment', input);
  }

  postRepairPayment(input: SharedPostingInput) {
    this.post('repair_payment', input);
  }

  postExpense(input: SharedPostingInput & { categoryId?: string | null }) {
    this.post('expense', input, { categoryId: input.categoryId ?? null });
  }

  postCustomerPayment(input: SharedPostingInput) {
    this.post('customer_payment', input);
  }

  postReturnRefund(input: SharedPostingInput) {
    this.post('return_refund', input);
  }

  postSupplierReturnRefund(input: SharedPostingInput) {
    this.post('supplier_return_refund', input);
  }

  private post(ruleKey: PostingRuleKey, input: SharedPostingInput, extra: { categoryId?: string | null } = {}) {
    const resolved = resolvePostingRule(ruleKey, input.method, {
      terminalId: input.terminalId ?? null,
      categoryId: extra.categoryId ?? null
    });
    if (!resolved) return;

    const correlation = createCorrelationContext(`posting:${ruleKey}:${input.entityId}`, String(input.metadata?.correlationId ?? '').trim() || null);
    const effectiveInput = {
      ...input,
      method: resolved.effectiveMethod,
      note: input.note?.trim() || resolved.note,
      metadata: withCorrelationMetadata({
        ruleKey,
        postingLabel: resolved.rule.labels.ar,
        postingAccount: resolved.rule.labels.account,
        accountingRuleKey: resolved.accountingMap?.key ?? ruleKey,
        accountingSourceDocumentType: resolved.accountingMap?.sourceDocumentType ?? null,
        accountingPartnerSide: resolved.accountingMap?.partnerLedger.side ?? 'none',
        accountingPartnerEffect: resolved.accountingMap?.partnerLedger.effect ?? 'none',
        accountingTreasuryImpact: resolved.accountingMap?.treasuryImpact ?? [],
        accountingReversalMode: resolved.accountingMap?.reversal.mode ?? 'none',
        ...(resolved.metadata ?? {}),
        ...(input.metadata ?? {})
      }, correlation)
    };

    if (resolved.rule.flow === 'inbound') {
      this.postInbound({ ...effectiveInput, refType: resolved.refType });
      return;
    }
    this.postOutbound({ ...effectiveInput, refType: resolved.refType });
  }

  private postInbound(input: SharedPostingInput & { refType: string }) {
    if (input.method === 'credit') return;
    if (input.method === 'wallet') {
      if (!input.walletId?.trim()) throw new Error('المحفظة مطلوبة لهذه الحركة');
      this.walletRepo.addTransaction({
        walletId: input.walletId,
        direction: 'in',
        amount: Number(input.amount),
        netAmount: Number(input.amount),
        refType: input.refType,
        refId: input.entityId,
        referenceCode: input.referenceCode ?? undefined,
        createdAt: input.createdAt,
        createdBy: input.createdBy,
        ledgerEntityType: input.entityType,
        ledgerEntityId: input.entityId,
        ledgerMetadata: this.buildMetadata(input)
      });
      return;
    }

    this.cashboxRepo.addTransaction({
      cashboxId: input.cashboxId?.trim() || 'cashbox-main',
      direction: 'in',
      amount: Number(input.amount),
      refType: input.refType,
      refId: input.entityId,
      note: input.note,
      createdAt: input.createdAt,
      createdBy: input.createdBy,
      actorStaffId: input.actorStaffId ?? null,
      ledgerEntityType: input.entityType,
      ledgerEntityId: input.entityId,
      ledgerMetadata: this.buildMetadata(input)
    });
  }

  private postOutbound(input: SharedPostingInput & { refType: string }) {
    if (input.method === 'credit') return;
    if (input.method === 'wallet') {
      if (!input.walletId?.trim()) throw new Error('المحفظة مطلوبة لهذه الحركة');
      this.walletRepo.addTransaction({
        walletId: input.walletId,
        direction: 'out',
        amount: Number(input.amount),
        netAmount: Number(input.amount),
        refType: input.refType,
        refId: input.entityId,
        referenceCode: input.referenceCode ?? undefined,
        createdAt: input.createdAt,
        createdBy: input.createdBy,
        ledgerEntityType: input.entityType,
        ledgerEntityId: input.entityId,
        ledgerMetadata: this.buildMetadata(input)
      });
      return;
    }

    this.cashboxRepo.addTransaction({
      cashboxId: input.cashboxId?.trim() || 'cashbox-main',
      direction: 'out',
      amount: Number(input.amount),
      refType: input.refType,
      refId: input.entityId,
      note: input.note,
      createdAt: input.createdAt,
      createdBy: input.createdBy,
      actorStaffId: input.actorStaffId ?? null,
      ledgerEntityType: input.entityType,
      ledgerEntityId: input.entityId,
      ledgerMetadata: this.buildMetadata(input)
    });
  }

  private buildMetadata(input: SharedPostingInput) {
    return {
      ...(input.metadata ?? {}),
      method: input.method,
      terminalId: input.terminalId ?? null
    };
  }
}
