import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { FinancialLedgerService } from './financial-ledger.service.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { createCorrelationContext, withCorrelationMetadata } from './correlation-context.js';
import { PermissionService } from './permission.service.js';

function nowIso() {
  return new Date().toISOString();
}

type WalletStateRow = {
  id: string;
  code?: string;
  name: string;
  provider?: string | null;
  phone?: string | null;
  walletType?: string | null;
  isActive: number;
  maxTransferLimit: number | null;
  transferLimitUsed: number | null;
  transferLimitIsLocked: number | null;
  balance: number;
};

type CashboxStateRow = {
  id: string;
  name: string;
  balance: number;
};

type WalletTransferOperationRow = {
  id: string;
  wallet_id: string;
  direction: 'cash_in' | 'cash_out';
  amount: number;
  commission_amount: number;
  commission_mode: 'added' | 'deducted';
  net_amount: number;
  cashbox_id: string;
  status: string;
  reference_code?: string | null;
};

function getWalletState(walletId: string, requireActive = true) {
  const wallet = db.prepare(`
    SELECT
      w.id,
      w.code,
      w.name,
      w.provider,
      w.phone,
      w.wallet_type as walletType,
      w.is_active as isActive,
      w.max_transfer_limit as maxTransferLimit,
      w.transfer_limit_used as transferLimitUsed,
      w.transfer_limit_is_locked as transferLimitIsLocked,
      COALESCE(SUM(CASE wt.direction WHEN 'in' THEN wt.net_amount ELSE -wt.net_amount END), 0) as balance
    FROM wallets w
    LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
    WHERE w.id = ?
    GROUP BY w.id, w.code, w.name, w.provider, w.phone, w.wallet_type, w.is_active, w.max_transfer_limit, w.transfer_limit_used, w.transfer_limit_is_locked
  `).get(walletId) as WalletStateRow | undefined;
  if (!wallet) throw new Error('المحفظة غير موجودة');
  if (requireActive && Number(wallet.isActive ?? 1) !== 1) throw new Error('المحفظة موقوفة حاليًا ولا يمكن استخدامها');
  return wallet;
}

function getWalletLifecycleState(walletId: string) {
  const wallet = getWalletState(walletId, false);
  const txRow = db.prepare(`SELECT COUNT(*) as count FROM wallet_transactions WHERE wallet_id = ?`).get(walletId) as { count: number } | undefined;
  const opRow = db.prepare(`SELECT COUNT(*) as count FROM wallet_transfer_operations WHERE wallet_id = ?`).get(walletId) as { count: number } | undefined;
  const transferRow = db.prepare(`SELECT COUNT(*) as count FROM wallet_transfers WHERE source_wallet_id = ? OR target_wallet_id = ?`).get(walletId, walletId) as { count: number } | undefined;
  return {
    ...wallet,
    transactionsCount: Number(txRow?.count ?? 0),
    operationsCount: Number(opRow?.count ?? 0),
    transfersCount: Number(transferRow?.count ?? 0)
  };
}

function getCashboxState(cashboxId: string) {
  const cashbox = db.prepare(`
    SELECT
      c.id,
      c.name,
      COALESCE(SUM(CASE ct.direction WHEN 'in' THEN ct.amount ELSE -ct.amount END), 0) as balance
    FROM cashboxes c
    LEFT JOIN cashbox_transactions ct ON ct.cashbox_id = c.id
    WHERE c.id = ?
    GROUP BY c.id, c.name
  `).get(cashboxId) as CashboxStateRow | undefined;
  if (!cashbox) throw new Error('الخزنة غير موجودة');
  return cashbox;
}

function ensurePositiveMoney(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} يجب أن تكون أكبر من صفر`);
  }
}

function ensureNonNegativeMoney(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} غير صالحة`);
  }
}

function calculateNetAmount(input: {
  direction: 'cash_in' | 'cash_out';
  amount: number;
  commissionAmount: number;
  commissionMode: 'added' | 'deducted';
}) {
  if (input.direction === 'cash_in') {
    return Math.max(0, input.commissionMode === 'deducted' ? input.amount - input.commissionAmount : input.amount);
  }
  return input.commissionMode === 'added' ? input.amount + input.commissionAmount : input.amount;
}

function insertWalletAndCashboxEffects(input: {
  operationId: string;
  walletId: string;
  walletName: string;
  cashboxId: string;
  direction: 'cash_in' | 'cash_out';
  amount: number;
  commissionAmount: number;
  netAmount: number;
  createdAt: string;
  actorUserId: string;
  walletRepo: WalletRepository;
  cashboxRepo: CashboxRepository;
}) {
  if (input.direction === 'cash_in') {
    input.walletRepo.addTransaction({
      walletId: input.walletId,
      direction: 'in',
      amount: input.amount,
      feeAmount: input.commissionAmount,
      netAmount: input.netAmount,
      refType: 'wallet_cash_transfer',
      refId: input.operationId,
      createdAt: input.createdAt,
      createdBy: input.actorUserId,
      skipLedger: true
    });
    input.cashboxRepo.addTransaction({
      cashboxId: input.cashboxId,
      direction: 'out',
      amount: input.amount,
      refType: 'wallet_cash_transfer',
      refId: input.operationId,
      note: `شحن محفظة ${input.walletName}`,
      createdAt: input.createdAt,
      createdBy: input.actorUserId,
      skipLedger: true
    });
    return;
  }

  input.walletRepo.addTransaction({
    walletId: input.walletId,
    direction: 'out',
    amount: input.amount,
    feeAmount: input.commissionAmount,
    netAmount: input.netAmount,
    refType: 'wallet_cash_transfer',
    refId: input.operationId,
    createdAt: input.createdAt,
    createdBy: input.actorUserId,
    skipLedger: true
  });
  input.cashboxRepo.addTransaction({
    cashboxId: input.cashboxId,
    direction: 'in',
    amount: input.amount,
    refType: 'wallet_cash_transfer',
    refId: input.operationId,
    note: `سحب من محفظة ${input.walletName}`,
    createdAt: input.createdAt,
    createdBy: input.actorUserId,
    skipLedger: true
  });
}

export class WalletTransferService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly financialLedgerService = new FinancialLedgerService(),
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly walletRepo = new WalletRepository(),
    private readonly permissionService = new PermissionService()
  ) {}
  createWallet(input: { code: string; name: string; provider: string; phone?: string | null; maxTransferLimit?: number; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'create', 'ليس لديك صلاحية إنشاء محافظ إلكترونية جديدة');
    const code = String(input.code ?? '').trim();
    const name = String(input.name ?? '').trim();
    const provider = String(input.provider ?? '').trim();
    const phone = String(input.phone ?? '').trim() || null;
    const maxTransferLimit = Math.max(0, Number(input.maxTransferLimit ?? 0));
    if (!code || !name || !provider) throw new Error('كود واسم ومزود المحفظة مطلوب');
    return withTransaction(() => {
      const existing = db.prepare(`SELECT id FROM wallets WHERE code = ? LIMIT 1`).get(code) as { id: string } | undefined;
      if (existing) throw new Error('كود المحفظة مستخدم بالفعل');
      const walletId = crypto.randomUUID();
      const createdAt = nowIso();
      db.prepare(`
        INSERT INTO wallets (id, code, name, wallet_type, provider, phone, is_active, max_transfer_limit, transfer_limit_used, transfer_limit_is_locked)
        VALUES (?, ?, ?, 'ewallet', ?, ?, 1, ?, 0, 0)
      `).run(walletId, code, name, provider, phone, maxTransferLimit);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'wallet.created',
        moduleKey: 'Wallet Transfers',
        entityType: 'wallet',
        entityId: walletId,
        metadata: { code, name, provider, phone, maxTransferLimit, walletType: 'ewallet' },
        createdAt
      });
      return { id: walletId, createdAt };
    });
  }


  createOperation(input: {
    walletId: string;
    cashboxId: string;
    direction: 'cash_in' | 'cash_out';
    amount: number;
    commissionAmount?: number;
    commissionMode?: 'added' | 'deducted';
    referenceCode?: string;
    note?: string;
    actorUserId: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'create', 'ليس لديك صلاحية تنفيذ عمليات المحافظ');
    const amount = Number(input.amount ?? 0);
    const commissionAmount = Number(input.commissionAmount ?? 0);
    const commissionMode: 'added' | 'deducted' = input.commissionMode === 'added' ? 'added' : 'deducted';

    ensurePositiveMoney(amount, 'القيمة');
    ensureNonNegativeMoney(commissionAmount, 'العمولة');
    if (input.direction === 'cash_in' && commissionAmount > amount) throw new Error('العمولة لا يمكن أن تتجاوز قيمة الشحن');

    const wallet = getWalletState(input.walletId);
    const cashbox = getCashboxState(input.cashboxId);
    const netAmount = calculateNetAmount({
      direction: input.direction,
      amount,
      commissionAmount,
      commissionMode
    });

    if (Number(wallet.transferLimitIsLocked ?? 0) === 1) throw new Error('المحفظة مقفلة بسبب تجاوز الحد الأقصى للتحويل');
    const nextUsed = Number(wallet.transferLimitUsed ?? 0) + amount;
    const limit = Number(wallet.maxTransferLimit ?? 0);
    if (limit > 0 && nextUsed > limit) {
      db.prepare(`UPDATE wallets SET transfer_limit_is_locked = 1 WHERE id = ?`).run(input.walletId);
      throw new Error('تجاوزت العملية الحد الأقصى للتحويل لهذه المحفظة وتم قفلها تلقائيًا');
    }

    if (input.direction === 'cash_in' && Number(cashbox.balance ?? 0) - amount < -0.001) {
      throw new Error(`رصيد الخزنة ${cashbox.name} لا يكفي للشحن (${Number(cashbox.balance ?? 0)})`);
    }
    if (input.direction === 'cash_out' && Number(wallet.balance ?? 0) - netAmount < -0.001) {
      throw new Error(`رصيد المحفظة ${wallet.name} لا يكفي للسحب (${Number(wallet.balance ?? 0)})`);
    }

    return withTransaction(() => {
      const id = crypto.randomUUID();
      const createdAt = nowIso();
      const correlation = createCorrelationContext(`wallet_transfer:${id}`);

      db.prepare(`
        INSERT INTO wallet_transfer_operations (
          id, wallet_id, direction, amount, commission_amount, commission_mode, net_amount, cashbox_id, status, note, reference_code, reversed_from_id, created_at, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, NULL, ?, ?)
      `).run(id, input.walletId, input.direction, amount, commissionAmount, commissionMode, netAmount, input.cashboxId, input.note?.trim() || null, input.referenceCode?.trim() || null, createdAt, input.actorUserId);

      insertWalletAndCashboxEffects({
        operationId: id,
        walletId: input.walletId,
        walletName: wallet.name,
        cashboxId: input.cashboxId,
        direction: input.direction,
        amount,
        commissionAmount,
        netAmount,
        createdAt,
        actorUserId: input.actorUserId,
        walletRepo: this.walletRepo,
        cashboxRepo: this.cashboxRepo
      });

      this.financialLedgerService.recordTransfer({
        entityType: 'wallet_transfer',
        entityId: id,
        refType: 'wallet_cash_transfer',
        amount,
        from: input.direction === 'cash_in'
          ? { accountType: 'cashbox', accountId: input.cashboxId, note: `شحن محفظة ${wallet.name}` }
          : { accountType: 'wallet', accountId: input.walletId, feeAmount: commissionAmount, netAmount, note: `سحب من محفظة ${wallet.name}` },
        to: input.direction === 'cash_in'
          ? { accountType: 'wallet', accountId: input.walletId, feeAmount: commissionAmount, netAmount, note: `شحن محفظة ${wallet.name}` }
          : { accountType: 'cashbox', accountId: input.cashboxId, note: `سحب من محفظة ${wallet.name}` },
        metadata: withCorrelationMetadata({
          direction: input.direction,
          commissionAmount,
          commissionMode,
          referenceCode: input.referenceCode?.trim() || null,
          cashboxId: input.cashboxId,
          walletId: input.walletId,
          accountingRuleKey: 'wallet_transfer',
          accountingSourceDocumentType: 'wallet_transfer',
          accountingTreasuryImpact: ['transfer_between_treasury_accounts'],
          accountingPartnerSide: 'none',
          accountingPartnerEffect: 'none',
          accountingReversalMode: 'dedicated_reversal'
        }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.actorUserId
      });

      db.prepare(`UPDATE wallets SET transfer_limit_used = COALESCE(transfer_limit_used, 0) + ? WHERE id = ?`).run(amount, input.walletId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'wallet_transfer.posted',
        moduleKey: 'Wallet Transfers',
        entityType: 'wallet_transfer',
        entityId: id,
        metadata: withCorrelationMetadata({
          ...input,
          netAmount,
          walletBalanceBefore: Number(wallet.balance ?? 0),
          cashboxBalanceBefore: Number(cashbox.balance ?? 0)
        }, correlation),
        correlationId: correlation.correlationId,
        createdAt
      });
      return { id, createdAt, netAmount };
    });
  }


  unlockWallet(input: { walletId: string; actorUserId: string; resetUsedAmount?: boolean }) {
    this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'unlock_wallet', 'ليس لديك صلاحية إعادة فتح المحافظ');
    if (!String(input.walletId || '').trim()) throw new Error('معرف المحفظة مطلوب');
    return withTransaction(() => {
      const wallet = getWalletState(input.walletId);
      const createdAt = nowIso();
      const nextUsed = input.resetUsedAmount ? 0 : Number(wallet.transferLimitUsed ?? 0);
      db.prepare(`UPDATE wallets SET transfer_limit_is_locked = 0, transfer_limit_used = ? WHERE id = ?`).run(nextUsed, input.walletId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'wallet_transfer.wallet_unlocked',
        moduleKey: 'Wallet Transfers',
        entityType: 'wallet',
        entityId: input.walletId,
        metadata: { resetUsedAmount: Boolean(input.resetUsedAmount), previousUsed: Number(wallet.transferLimitUsed ?? 0), nextUsed },
        createdAt
      });
      return { walletId: input.walletId, transferLimitUsed: nextUsed, transferLimitIsLocked: 0 };
    });
  }

  updateWallet(input: { walletId: string; code: string; name: string; provider: string; phone?: string | null; maxTransferLimit?: number; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'edit', 'ليس لديك صلاحية تعديل بيانات المحافظ');
    const code = String(input.code ?? '').trim();
    const name = String(input.name ?? '').trim();
    const provider = String(input.provider ?? '').trim();
    const phone = String(input.phone ?? '').trim() || null;
    const maxTransferLimit = Math.max(0, Number(input.maxTransferLimit ?? 0));
    if (!code || !name || !provider) throw new Error('كود واسم ومزود المحفظة مطلوب');
    return withTransaction(() => {
      const wallet = getWalletLifecycleState(input.walletId);
      const existing = db.prepare(`SELECT id FROM wallets WHERE code = ? AND id <> ? LIMIT 1`).get(code, input.walletId) as { id: string } | undefined;
      if (existing) throw new Error('كود المحفظة مستخدم بالفعل');
      if (maxTransferLimit > 0 && maxTransferLimit + 0.001 < Number(wallet.transferLimitUsed ?? 0)) {
        throw new Error('لا يمكن جعل الحد الأقصى أقل من الاستخدام الحالي للمحفظة');
      }
      const createdAt = nowIso();
      db.prepare(`UPDATE wallets SET code = ?, name = ?, provider = ?, phone = ?, max_transfer_limit = ?, transfer_limit_is_locked = CASE WHEN ? > 0 AND COALESCE(transfer_limit_used, 0) > ? THEN 1 ELSE transfer_limit_is_locked END WHERE id = ?`)
        .run(code, name, provider, phone, maxTransferLimit, maxTransferLimit, maxTransferLimit, input.walletId);
      db.prepare(`UPDATE wallets SET transfer_limit_is_locked = 0 WHERE id = ? AND ? > 0 AND COALESCE(transfer_limit_used, 0) <= ?`).run(input.walletId, maxTransferLimit, maxTransferLimit);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'wallet.updated',
        moduleKey: 'Wallet Transfers',
        entityType: 'wallet',
        entityId: input.walletId,
        metadata: {
          before: {
            code: wallet.code ?? null,
            name: wallet.name,
            provider: wallet.provider ?? null,
            phone: wallet.phone ?? null,
            maxTransferLimit: Number(wallet.maxTransferLimit ?? 0)
          },
          after: { code, name, provider, phone, maxTransferLimit },
          historyCount: Number(wallet.transactionsCount ?? 0) + Number(wallet.operationsCount ?? 0) + Number(wallet.transfersCount ?? 0)
        },
        createdAt
      });
      return { id: input.walletId };
    });
  }

  setWalletActive(input: { walletId: string; isActive: boolean; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'archive', input.isActive ? 'ليس لديك صلاحية إعادة تفعيل المحافظ' : 'ليس لديك صلاحية أرشفة المحافظ');
    return withTransaction(() => {
      const wallet = getWalletLifecycleState(input.walletId);
      const nextActive = input.isActive ? 1 : 0;
      if (nextActive === 0 && Math.abs(Number(wallet.balance ?? 0)) > 0.001) {
        throw new Error('لا يمكن أرشفة المحفظة بينما رصيدها الحالي ليس صفراً');
      }
      const createdAt = nowIso();
      db.prepare(`UPDATE wallets SET is_active = ? WHERE id = ?`).run(nextActive, input.walletId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: nextActive === 1 ? 'wallet.reactivated' : 'wallet.archived',
        moduleKey: 'Wallet Transfers',
        entityType: 'wallet',
        entityId: input.walletId,
        metadata: { previousIsActive: Number(wallet.isActive ?? 1), nextIsActive: nextActive, balance: Number(wallet.balance ?? 0) },
        createdAt
      });
      return { walletId: input.walletId, isActive: nextActive };
    });
  }

  deleteWallet(input: { walletId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'delete', 'ليس لديك صلاحية حذف المحافظ');
    return withTransaction(() => {
      const wallet = getWalletLifecycleState(input.walletId);
      const historyCount = Number(wallet.transactionsCount ?? 0) + Number(wallet.operationsCount ?? 0) + Number(wallet.transfersCount ?? 0);
      if (historyCount > 0) throw new Error('لا يمكن حذف المحفظة بعد تسجيل أي حركة عليها. استخدم الأرشفة بدلًا من ذلك');
      if (Math.abs(Number(wallet.balance ?? 0)) > 0.001) throw new Error('لا يمكن حذف المحفظة بينما رصيدها الحالي ليس صفراً');
      const createdAt = nowIso();
      db.prepare(`DELETE FROM wallets WHERE id = ?`).run(input.walletId);
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'wallet.deleted',
        moduleKey: 'Wallet Transfers',
        entityType: 'wallet',
        entityId: input.walletId,
        metadata: { code: wallet.code ?? null, name: wallet.name, provider: wallet.provider ?? null },
        createdAt
      });
      return { walletId: input.walletId };
    });
  }

  reverseOperation(input: { operationId: string; actorUserId: string; note?: string; correlationId?: string }) {
    return withTransaction(() => {
      this.permissionService.ensure(input.actorUserId, 'Wallet Transfers', 'reverse', 'ليس لديك صلاحية عكس عمليات المحافظ');
      const row = db.prepare(`SELECT * FROM wallet_transfer_operations WHERE id = ?`).get(input.operationId) as WalletTransferOperationRow | undefined;
      if (!row) throw new Error('عملية التحويل غير موجودة');
      if (row.status === 'reversed') throw new Error('تم عكس العملية بالفعل');
      const wallet = getWalletState(row.wallet_id, false);
      const reverseDirection = row.direction === 'cash_in' ? 'cash_out' : 'cash_in';
      const reverseId = crypto.randomUUID();
      const createdAt = nowIso();
      const correlation = createCorrelationContext(`wallet_transfer_reversal:${reverseId}`, input.correlationId ?? null);
      const amount = Number(row.amount ?? 0);
      const commissionAmount = Number(row.commission_amount ?? 0);
      const commissionMode = row.commission_mode === 'added' ? 'added' : 'deducted';
      const reverseNetAmount = Number(row.net_amount ?? 0);
      const cashbox = getCashboxState(row.cashbox_id);
      if (reverseDirection === 'cash_in' && Number(cashbox.balance ?? 0) - amount < -0.001) {
        throw new Error(`رصيد الخزنة ${cashbox.name} لا يكفي لعكس العملية (${Number(cashbox.balance ?? 0)})`);
      }
      if (reverseDirection === 'cash_out' && Number(wallet.balance ?? 0) - reverseNetAmount < -0.001) {
        throw new Error(`رصيد المحفظة ${wallet.name} لا يكفي لعكس العملية (${Number(wallet.balance ?? 0)})`);
      }
      db.prepare(`INSERT INTO wallet_transfer_operations (id, wallet_id, direction, amount, commission_amount, commission_mode, net_amount, cashbox_id, status, note, reference_code, reversed_from_id, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?)`)
        .run(reverseId, row.wallet_id, reverseDirection, amount, commissionAmount, commissionMode, reverseNetAmount, row.cashbox_id, input.note?.trim() || `عكس العملية ${row.id}`, row.reference_code ?? null, row.id, createdAt, input.actorUserId);
      insertWalletAndCashboxEffects({
        operationId: reverseId,
        walletId: row.wallet_id,
        walletName: wallet.name,
        cashboxId: row.cashbox_id,
        direction: reverseDirection,
        amount,
        commissionAmount,
        netAmount: reverseNetAmount,
        createdAt,
        actorUserId: input.actorUserId,
        walletRepo: this.walletRepo,
        cashboxRepo: this.cashboxRepo
      });
      this.financialLedgerService.recordTransfer({
        entityType: 'wallet_transfer_reversal',
        entityId: reverseId,
        refType: 'wallet_cash_transfer_reversal',
        amount,
        from: reverseDirection === 'cash_in'
          ? { accountType: 'cashbox', accountId: row.cashbox_id, note: `عكس شحن محفظة ${wallet.name}` }
          : { accountType: 'wallet', accountId: row.wallet_id, feeAmount: commissionAmount, netAmount: reverseNetAmount, note: `عكس سحب من محفظة ${wallet.name}` },
        to: reverseDirection === 'cash_in'
          ? { accountType: 'wallet', accountId: row.wallet_id, feeAmount: commissionAmount, netAmount: reverseNetAmount, note: `عكس شحن محفظة ${wallet.name}` }
          : { accountType: 'cashbox', accountId: row.cashbox_id, note: `عكس سحب من محفظة ${wallet.name}` },
        metadata: withCorrelationMetadata({
          reversedFromId: row.id,
          reverseDirection,
          accountingRuleKey: 'wallet_transfer_reversal',
          accountingSourceDocumentType: 'wallet_transfer_reversal',
          accountingTreasuryImpact: ['transfer_between_treasury_accounts'],
          accountingPartnerSide: 'none',
          accountingPartnerEffect: 'none',
          accountingReversalMode: 'none'
        }, correlation),
        correlationId: correlation.correlationId,
        createdAt,
        createdBy: input.actorUserId
      });
      db.prepare(`UPDATE wallet_transfer_operations SET status = 'reversed' WHERE id = ?`).run(row.id);
      db.prepare(`UPDATE wallets SET transfer_limit_used = MAX(0, COALESCE(transfer_limit_used, 0) - ?) WHERE id = ?`).run(row.amount, row.wallet_id);
      db.prepare(`UPDATE wallets SET transfer_limit_is_locked = 0 WHERE id = ? AND COALESCE(max_transfer_limit, 0) > 0 AND COALESCE(transfer_limit_used, 0) <= max_transfer_limit`).run(row.wallet_id);
      this.auditService.record({ actorUserId: input.actorUserId, actionType: 'wallet_transfer.reversed', moduleKey: 'Wallet Transfers', entityType: 'wallet_transfer', entityId: row.id, metadata: withCorrelationMetadata({ reverseId, commissionMode, referenceCode: row.reference_code ?? null }, correlation), correlationId: correlation.correlationId, createdAt });
      return { reverseId };
    });
  }
}
