import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { BusinessRulesService } from './business-rules.service.js';
import { FinancialPostingService } from './financial-posting.service.js';
import { PermissionService } from './permission.service.js';
import { CustomerAccountService } from './customer-account.service.js';

export class RepairService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly walletRepo = new WalletRepository(),
    private readonly businessRulesService = new BusinessRulesService(),
    private readonly financialPostingService = new FinancialPostingService(cashboxRepo, walletRepo),
    private readonly permissionService = new PermissionService(),
    private readonly customerAccountService = new CustomerAccountService()
  ) {}

  private postRepairChargeIfNeeded(input: { repairId: string; userId: string; createdAt: string }) {
    const repair = db.prepare(`
      SELECT id, repair_no as repairNo, customer_id as customerId, estimated_cost as estimatedCost
      FROM repairs
      WHERE id = ?
    `).get(input.repairId) as { id: string; repairNo: string; customerId?: string | null; estimatedCost: number } | undefined;
    if (!repair?.customerId) return null;

    const amount = Number(repair.estimatedCost ?? 0);
    if (!(amount > 0)) return null;

    const existing = db.prepare(`
      SELECT id
      FROM customer_ledgers
      WHERE customer_id = ? AND ref_id = ? AND ref_type IN ('repair_charge', 'repair')
      LIMIT 1
    `).get(repair.customerId, input.repairId) as { id: string } | undefined;
    if (existing) return null;

    this.customerAccountService.addEntry({
      customerId: repair.customerId,
      entryType: 'debit',
      amount,
      refType: 'repair_charge',
      refId: input.repairId,
      createdAt: input.createdAt,
      createdBy: input.userId
    });

    this.auditService.record({
      actorUserId: input.userId,
      actionType: 'repair.charge.posted',
      moduleKey: 'Repairs',
      entityType: 'repair_charge',
      entityId: input.repairId,
      metadata: {
        repairId: input.repairId,
        repairNo: repair.repairNo,
        customerId: repair.customerId,
        amount
      },
      createdAt: input.createdAt
    });

    return { customerId: repair.customerId, amount };
  }

  changeStatus(input: {
    repairId: string;
    oldStatus?: string;
    newStatus: 'received' | 'diagnosing' | 'repairing' | 'ready' | 'delivered';
    note?: string;
    userId: string;
  }) {
    this.permissionService.ensure(input.userId, 'Repairs', 'edit_status', 'ليس لديك صلاحية تغيير حالة أوامر الصيانة');
    return withTransaction(() => {
      const createdAt = new Date().toISOString();
      if (input.newStatus === 'delivered') {
        db.prepare(`UPDATE repairs SET delivered_at = COALESCE(delivered_at, ?) WHERE id = ?`).run(createdAt, input.repairId);
        this.postRepairChargeIfNeeded({ repairId: input.repairId, userId: input.userId, createdAt });
      }
      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'repair.status.changed',
        moduleKey: 'Repairs',
        entityType: 'repair',
        entityId: input.repairId,
        metadata: input,
        createdAt
      });
      return { repairId: input.repairId, status: input.newStatus, deliveredAt: input.newStatus === 'delivered' ? createdAt : null };
    });
  }

  addPayment(input: {
    repairId: string;
    amount: number;
    method: 'cash' | 'wallet' | 'card';
    userId: string;
    note?: string;
    cashboxId?: string;
    walletId?: string;
    terminalId?: string;
  }) {
    this.permissionService.ensure(input.userId, 'Repairs', 'collect_payment', 'ليس لديك صلاحية تحصيل مدفوعات الصيانة');
    const amount = Number(input.amount ?? 0);
    if (amount <= 0) throw new Error('مبلغ التحصيل يجب أن يكون أكبر من صفر');

    return withTransaction(() => {
      const repair = db.prepare(`
        WITH payment_totals AS (
          SELECT repair_id, COALESCE(SUM(amount), 0) as paidAmount
          FROM repair_payments
          GROUP BY repair_id
        )
        SELECT r.id, r.repair_no as repairNo, r.customer_id as customerId, r.estimated_cost as estimatedCost,
               COALESCE(pt.paidAmount, 0) as paidAmount
        FROM repairs r
        LEFT JOIN payment_totals pt ON pt.repair_id = r.id
        WHERE r.id = ?
      `).get(input.repairId) as { id: string; repairNo: string; customerId?: string | null; estimatedCost: number; paidAmount: number } | undefined;
      if (!repair) throw new Error('أمر الصيانة غير موجود');

      const remainingBeforePayment = Math.max(0, Number(repair.estimatedCost ?? 0) - Number(repair.paidAmount ?? 0));
      this.businessRulesService.assertRepairPaymentAllowed(remainingBeforePayment, amount);

      const createdAt = new Date().toISOString();
      const paymentId = crypto.randomUUID();
      const cashboxId = input.cashboxId?.trim() || 'cashbox-main';
      const walletId = input.walletId?.trim() || null;
      const terminalId = input.terminalId?.trim() || null;

      if (input.method === 'wallet' && !walletId) throw new Error('تحصيل المحفظة يحتاج تحديد محفظة');
      if (input.method === 'card' && !terminalId) throw new Error('تحصيل البطاقة يحتاج تحديد ماكينة');

      db.prepare(`
        INSERT INTO repair_payments (id, repair_id, amount, method, cashbox_id, wallet_id, terminal_id, note, created_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(paymentId, input.repairId, amount, input.method, cashboxId, walletId, terminalId, input.note ?? null, createdAt, input.userId);

      this.financialPostingService.postRepairPayment({
        entityType: 'repair_payment',
        entityId: paymentId,
        amount,
        method: input.method,
        cashboxId,
        walletId,
        referenceCode: repair.repairNo,
        terminalId,
        note: input.method === 'cash'
          ? input.note ?? `تحصيل صيانة ${repair.repairNo}`
          : `${input.note ?? 'تحصيل بطاقة لصيانة'}${terminalId ? ` عبر ${terminalId}` : ''}`,
        metadata: { repairId: input.repairId },
        createdAt,
        createdBy: input.userId
      });

      const paidAmount = Number(repair.paidAmount ?? 0) + amount;
      const remainingAmount = Math.max(0, Number(repair.estimatedCost ?? 0) - paidAmount);

      if (repair.customerId) {
        this.customerAccountService.addEntry({
          customerId: repair.customerId,
          entryType: 'credit',
          amount,
          refType: 'repair_payment',
          refId: input.repairId,
          createdAt,
          createdBy: input.userId
        });
      }

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'repair.payment.added',
        moduleKey: 'Repairs',
        entityType: 'repair_payment',
        entityId: paymentId,
        metadata: {
          repairId: input.repairId,
          amount,
          method: input.method,
          cashboxId,
          walletId,
          terminalId,
          note: input.note ?? null,
          paidAmount,
          remainingAmount
        },
        createdAt
      });

      return { paymentId, repairId: input.repairId, paidAmount, remainingAmount, createdAt };
    });
  }
}
