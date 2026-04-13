import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { AuditService } from './audit.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { recordFinancialControlAction } from './financial-control-log.js';
import { PermissionService } from './permission.service.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';

type TreasuryAdjustmentInput = {
  accountType: 'cashbox' | 'wallet';
  accountId: string;
  direction: 'in' | 'out';
  amount: number;
  actorUserId: string;
  note?: string;
  reasonCode: 'payment_correction' | 'expense_correction' | 'balance_correction' | 'manual_adjustment';
  referenceCode?: string;
};

type PartnerAdjustmentInput = {
  partnerType: 'customer' | 'supplier';
  partnerId: string;
  entryType: 'debit' | 'credit';
  amount: number;
  actorUserId: string;
  note?: string;
  reasonCode: 'opening_balance_fix' | 'reconciliation_correction' | 'manual_adjustment';
};

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export class FinancialAdjustmentService {
  constructor(
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly walletRepo = new WalletRepository(),
    private readonly customerAccountService = new CustomerAccountService(),
    private readonly auditService = new AuditService(),
    private readonly permissionService = new PermissionService()
  ) {}

  createTreasuryAdjustment(input: TreasuryAdjustmentInput) {
    this.permissionService.ensure(input.actorUserId, 'Financial Control', 'adjust', 'ليس لديك صلاحية إنشاء تسوية مالية');
    return withTransaction(() => {
      const adjustmentId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const correlation = createCorrelationContext(`treasury_adjustment:${input.accountType}:${input.direction}`);
      const amount = round2(Number(input.amount ?? 0));
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('قيمة التسوية غير صالحة');
      const targetId = String(input.accountId ?? '').trim();
      if (!targetId) throw new Error('الحساب المستهدف غير صالح');

      db.prepare(`
        INSERT INTO financial_adjustments (
          id, adjustment_kind, target_type, target_id, entry_direction, amount,
          ref_type, reference_code, note, metadata_json, correlation_id, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        adjustmentId,
        'treasury',
        input.accountType,
        targetId,
        input.direction,
        amount,
        'financial_adjustment',
        input.referenceCode ?? null,
        input.note ?? null,
        JSON.stringify({ reasonCode: input.reasonCode, accountType: input.accountType, correlationId: correlation.correlationId }),
        correlation.correlationId,
        createdAt,
        input.actorUserId
      );

      const ledgerMetadata = withCorrelationMetadata({
        ruleKey: 'financial_adjustment',
        accountingRuleKey: input.accountType === 'wallet' ? 'financial_adjustment_wallet' : 'financial_adjustment_cashbox',
        accountingSourceDocumentType: 'financial_adjustment',
        accountingPartnerSide: 'none',
        accountingPartnerEffect: 'none',
        accountingTreasuryImpact: [input.accountType === 'wallet' ? (input.direction === 'in' ? 'wallet_in' : 'wallet_out') : (input.direction === 'in' ? 'cashbox_in' : 'cashbox_out')],
        accountingReversalMode: 'counter_entry',
        reasonCode: input.reasonCode,
        adjustmentKind: 'treasury'
      }, correlation);

      if (input.accountType === 'wallet') {
        this.walletRepo.addTransaction({
          walletId: targetId,
          direction: input.direction,
          amount,
          netAmount: amount,
          refType: 'financial_adjustment',
          refId: adjustmentId,
          referenceCode: input.referenceCode,
          createdAt,
          createdBy: input.actorUserId,
          ledgerEntityType: 'financial_adjustment',
          ledgerEntityId: adjustmentId,
          ledgerMetadata
        });
      } else {
        this.cashboxRepo.addTransaction({
          cashboxId: targetId,
          direction: input.direction,
          amount,
          refType: 'financial_adjustment',
          refId: adjustmentId,
          note: input.note,
          createdAt,
          createdBy: input.actorUserId,
          ledgerEntityType: 'financial_adjustment',
          ledgerEntityId: adjustmentId,
          ledgerMetadata
        });
      }

      recordFinancialControlAction({
        actionKind: 'adjustment',
        ruleKey: `treasury_adjustment_${input.accountType}_${input.direction}`,
        targetEntityType: input.accountType,
        targetEntityId: targetId,
        targetRefType: 'financial_adjustment',
        targetReferenceId: adjustmentId,
        status: 'executed',
        note: input.note ?? null,
        metadata: withCorrelationMetadata({ amount, reasonCode: input.reasonCode, referenceCode: input.referenceCode ?? null }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'financial.treasury_adjustment_created',
        moduleKey: 'Financial Control',
        entityType: input.accountType,
        entityId: targetId,
        metadata: withCorrelationMetadata({ adjustmentId, direction: input.direction, amount, reasonCode: input.reasonCode }, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });

      return { adjustmentId, createdAt, targetType: input.accountType, targetId, amount, direction: input.direction };
    });
  }

  createPartnerAdjustment(input: PartnerAdjustmentInput) {
    this.permissionService.ensure(input.actorUserId, 'Financial Control', 'adjust', 'ليس لديك صلاحية إنشاء تسوية مالية');
    return withTransaction(() => {
      const adjustmentId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const correlation = createCorrelationContext(`partner_adjustment:${input.partnerType}:${input.entryType}`);
      const amount = round2(Number(input.amount ?? 0));
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('قيمة التسوية غير صالحة');
      const partnerId = String(input.partnerId ?? '').trim();
      if (!partnerId) throw new Error('الطرف المستهدف غير صالح');

      db.prepare(`
        INSERT INTO financial_adjustments (
          id, adjustment_kind, target_type, target_id, entry_direction, amount,
          ref_type, reference_code, note, metadata_json, correlation_id, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        adjustmentId,
        'partner',
        input.partnerType,
        partnerId,
        input.entryType,
        amount,
        'partner_balance_adjustment',
        null,
        input.note ?? null,
        JSON.stringify({ reasonCode: input.reasonCode, partnerType: input.partnerType, correlationId: correlation.correlationId }),
        correlation.correlationId,
        createdAt,
        input.actorUserId
      );

      if (input.partnerType === 'customer') {
        this.customerAccountService.addEntry({
          customerId: partnerId,
          entryType: input.entryType,
          amount,
          refType: 'partner_balance_adjustment',
          refId: adjustmentId,
          createdAt,
          createdBy: input.actorUserId
        });
      } else {
        this.addSupplierLedger({
          supplierId: partnerId,
          entryType: input.entryType,
          amount,
          refType: 'partner_balance_adjustment',
          refId: adjustmentId,
          createdAt,
          createdBy: input.actorUserId
        });
      }

      recordFinancialControlAction({
        actionKind: 'adjustment',
        ruleKey: `${input.partnerType}_balance_adjustment_${input.entryType}`,
        targetEntityType: input.partnerType,
        targetEntityId: partnerId,
        targetRefType: 'partner_balance_adjustment',
        targetReferenceId: adjustmentId,
        status: 'executed',
        note: input.note ?? null,
        metadata: withCorrelationMetadata({ amount, reasonCode: input.reasonCode }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.actorUserId
      });

      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: `financial.${input.partnerType}_balance_adjustment_created`,
        moduleKey: 'Financial Control',
        entityType: input.partnerType,
        entityId: partnerId,
        metadata: withCorrelationMetadata({ adjustmentId, entryType: input.entryType, amount, reasonCode: input.reasonCode }, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });

      return { adjustmentId, createdAt, targetType: input.partnerType, targetId: partnerId, amount, entryType: input.entryType };
    });
  }

  private addSupplierLedger(input: {
    supplierId: string;
    entryType: 'credit' | 'debit';
    amount: number;
    refType: string;
    refId: string;
    createdAt: string;
    createdBy: string;
  }) {
    const supplier = db.prepare(`SELECT balance FROM suppliers WHERE id = ?`).get(input.supplierId) as { balance: number } | undefined;
    if (!supplier) throw new Error('المورد غير موجود');
    const nextBalance = input.entryType === 'credit'
      ? round2((supplier.balance ?? 0) + input.amount)
      : round2((supplier.balance ?? 0) - input.amount);

    db.prepare(`UPDATE suppliers SET balance = ? WHERE id = ?`).run(nextBalance, input.supplierId);
    db.prepare(`
      INSERT INTO supplier_ledgers (
        id, supplier_id, entry_type, amount, balance_after, ref_type, ref_id, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), input.supplierId, input.entryType, input.amount, nextBalance, input.refType, input.refId, input.createdAt, input.createdBy);
    return nextBalance;
  }
}
