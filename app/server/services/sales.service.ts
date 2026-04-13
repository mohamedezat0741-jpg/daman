import { db, withTransaction } from '../db/database.js';
import { SalesRepository } from '../repositories/sales.repository.js';
import { InventoryService } from './inventory.service.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { AuditService } from './audit.service.js';
import { PrintService } from './print.service.js';
import { PermissionService } from './permission.service.js';
import { CreateSaleInput } from '../../shared/types/domain.js';
import type { SaleReceiptPayload } from '../../shared/types/ipc.js';
import { CustomerAccountService } from './customer-account.service.js';
import { SalesStaffService } from './sales-staff.service.js';
import { BusinessRulesService } from './business-rules.service.js';
import { FinancialPostingService } from './financial-posting.service.js';

type SalesServiceDeps = {
  salesRepo?: SalesRepository;
  inventoryService?: InventoryService;
  cashboxRepo?: CashboxRepository;
  walletRepo?: WalletRepository;
  customerAccountService?: CustomerAccountService;
  salesStaffService?: SalesStaffService;
  businessRulesService?: BusinessRulesService;
  auditService?: AuditService;
  printService?: PrintService;
  permissionService?: PermissionService;
  financialPostingService?: FinancialPostingService;
};

export class SalesService {
  private readonly salesRepo: SalesRepository;
  private readonly inventoryService: InventoryService;
  private readonly cashboxRepo: CashboxRepository;
  private readonly walletRepo: WalletRepository;
  private readonly customerAccountService: CustomerAccountService;
  private readonly salesStaffService: SalesStaffService;
  private readonly businessRulesService: BusinessRulesService;
  private readonly auditService: AuditService;
  private readonly printService: PrintService;
  private readonly permissionService: PermissionService;
  private readonly financialPostingService: FinancialPostingService;

  constructor(deps: SalesServiceDeps = {}) {
    this.salesRepo = deps.salesRepo ?? new SalesRepository();
    this.inventoryService = deps.inventoryService ?? new InventoryService();
    this.cashboxRepo = deps.cashboxRepo ?? new CashboxRepository();
    this.walletRepo = deps.walletRepo ?? new WalletRepository();
    this.customerAccountService = deps.customerAccountService ?? new CustomerAccountService();
    this.salesStaffService = deps.salesStaffService ?? new SalesStaffService();
    this.businessRulesService = deps.businessRulesService ?? new BusinessRulesService();
    this.auditService = deps.auditService ?? new AuditService();
    this.printService = deps.printService ?? new PrintService();
    this.permissionService = deps.permissionService ?? new PermissionService();
    this.financialPostingService = deps.financialPostingService ?? new FinancialPostingService(this.cashboxRepo, this.walletRepo);
  }

  createSale(input: CreateSaleInput & { storeId: string; warehouseId: string; cashboxId: string; redeemPoints?: number }) {
    if (!input.lines.length) throw new Error('لا يمكن إنشاء فاتورة فارغة');
    if (!input.payments.length) throw new Error('يجب تسجيل دفعة واحدة على الأقل');
    this.permissionService.ensure(input.userId, 'POS', 'create_sale', 'ليس لديك صلاحية اعتماد البيع');

    return withTransaction(() => {
      const saleId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const subtotal = input.lines.reduce((sum, line) => sum + line.qty * line.price, 0);
      const discountTotal = input.lines.reduce((sum, line) => sum + (line.discount ?? 0), 0);
      const total = subtotal - discountTotal;
      const invoiceNo = `INV-${Date.now()}`;
      const paymentsTotal = input.payments.reduce((sum, payment) => sum + payment.amount, 0);
      const unsupportedPayment = input.payments.find((payment) => payment.method === 'transfer' || payment.method === 'mixed');

      if (unsupportedPayment) {
        throw new Error(`طريقة الدفع ${unsupportedPayment.method} غير مدعومة داخل المسار المالي الحالي ويجب نمذجتها أولًا داخل accounting map`);
      }
      if (Math.abs(paymentsTotal - total) > 0.001) throw new Error('مجموع الدفعات لا يساوي إجمالي الفاتورة');

      if (input.customerId) {
        const customerRisk = db.prepare(`SELECT balance, credit_limit as creditLimit, auto_block_on_limit as autoBlockOnLimit, is_active as isActive FROM customers WHERE id = ?`).get(input.customerId) as any;
        if (!customerRisk) throw new Error('العميل غير موجود');
        this.businessRulesService.assertInactiveCustomerSalesAllowed(Number(customerRisk.isActive ?? 1) === 1);
        const creditPart = input.payments.filter((payment) => payment.method === 'credit').reduce((sum, payment) => sum + payment.amount, 0);
        if (creditPart > 0) {
          const projected = Number(customerRisk.balance ?? 0) + creditPart;
          const limit = Number(customerRisk.creditLimit ?? 0);
          if (limit > 0 && projected > limit) {
            if (Number(customerRisk.autoBlockOnLimit ?? 0) === 1) db.prepare(`UPDATE customers SET is_active = 0 WHERE id = ?`).run(input.customerId);
            throw new Error('تجاوزت هذه الفاتورة الحد الائتماني للعميل');
          }
        }
      }

      this.salesRepo.insertSale({ id: saleId, invoiceNo, storeId: input.storeId, warehouseId: input.warehouseId, customerId: input.customerId, userId: input.userId, subtotal, discountTotal, taxTotal: 0, total, notes: input.notes, createdAt });
      this.salesRepo.insertItems(saleId, input.lines);
      const insertedPayments = this.salesRepo.insertPayments(saleId, input.payments);
      const financialPayments = insertedPayments.filter((payment): payment is typeof payment & { method: 'cash' | 'wallet' | 'card' | 'credit' } => (
        payment.method === 'cash'
        || payment.method === 'wallet'
        || payment.method === 'card'
        || payment.method === 'credit'
      ));

      for (const line of input.lines) {
        this.inventoryService.reserveAndIssueForSale({ warehouseId: input.warehouseId, productId: line.productId, qty: line.qty, saleId, userId: input.userId, createdAt });
      }

      for (const payment of financialPayments) {
        if (payment.method === 'credit') {
          if (!input.customerId) throw new Error('البيع الآجل يحتاج عميلًا محددًا');
          this.customerAccountService.addEntry({ customerId: input.customerId, entryType: 'debit', amount: payment.amount, refType: 'sale', refId: saleId, createdAt, createdBy: input.userId });
          continue;
        }
        this.financialPostingService.postSalePayment({
          entityType: 'sale_payment',
          entityId: payment.id,
          amount: payment.amount,
          method: payment.method,
          cashboxId: input.cashboxId,
          walletId: payment.walletId ?? null,
          referenceCode: payment.reference ?? null,
          terminalId: payment.terminalId ?? null,
          note: payment.method === 'cash'
            ? 'تحصيل نقدي من بيع'
            : payment.method === 'card'
              ? `تحصيل بطاقة${payment.terminalId ? ` عبر ${payment.terminalId}` : ''}`
              : undefined,
          metadata: { saleId },
          createdAt,
          createdBy: input.userId
        });
      }

      let loyalty: { redeemedPoints: number; earnedPoints: number; nextPoints: number } | null = null;
      if (input.customerId) {
        const customer = db.prepare('SELECT loyalty_points as loyaltyPoints FROM customers WHERE id = ?').get(input.customerId) as { loyaltyPoints: number } | undefined;
        if (!customer) throw new Error('العميل غير موجود');
        const loyaltyRow = db.prepare("SELECT value_json as valueJson FROM app_settings WHERE key = 'loyalty.config'").get() as { valueJson?: string } | undefined;
        const loyaltyConfig = loyaltyRow?.valueJson ? JSON.parse(loyaltyRow.valueJson) : { enabled: true, amountPerPoint: 10, pointValue: 0.05 };
        const redeemedPoints = Math.max(0, Number(input.redeemPoints ?? 0));
        if (redeemedPoints > Number(customer.loyaltyPoints ?? 0)) throw new Error('عدد نقاط الولاء المطلوب استهلاكه أكبر من رصيد العميل');
        const earnedPoints = loyaltyConfig.enabled ? Math.floor(total / Math.max(1, Number(loyaltyConfig.amountPerPoint ?? 10))) : 0;
        const afterRedeem = Number(customer.loyaltyPoints ?? 0) - redeemedPoints;
        const nextPoints = afterRedeem + earnedPoints;
        db.prepare('UPDATE customers SET loyalty_points = ? WHERE id = ?').run(nextPoints, input.customerId);
        if (redeemedPoints > 0) db.prepare(`INSERT INTO loyalty_ledgers (id, customer_id, entry_type, points_delta, points_after, reason, ref_type, ref_id, created_at, created_by) VALUES (?, ?, 'debit', ?, ?, 'استهلاك نقاط داخل البيع', 'sale', ?, ?, ?)`).run(crypto.randomUUID(), input.customerId, -redeemedPoints, afterRedeem, saleId, createdAt, input.userId);
        if (earnedPoints > 0) db.prepare(`INSERT INTO loyalty_ledgers (id, customer_id, entry_type, points_delta, points_after, reason, ref_type, ref_id, created_at, created_by) VALUES (?, ?, 'credit', ?, ?, 'اكتساب نقاط من البيع', 'sale', ?, ?, ?)`).run(crypto.randomUUID(), input.customerId, earnedPoints, nextPoints, saleId, createdAt, input.userId);
        loyalty = { redeemedPoints, earnedPoints, nextPoints };
      }

      const commission = input.salesStaffId ? this.salesStaffService.addCommission({ salesStaffId: input.salesStaffId, saleId, saleTotal: total, createdAt }) : null;

      this.auditService.record({ actorUserId: input.userId, actionType: 'sale.created', moduleKey: 'POS', entityType: 'sale', entityId: saleId, metadata: { invoiceNo, total, items: input.lines.length, payments: input.payments.length, paymentMethods: input.payments.map((payment) => payment.method), salesStaffId: input.salesStaffId ?? null, commission, loyalty }, createdAt });

      const customerSnapshot = input.customerId
        ? (db.prepare(`SELECT name, phone FROM customers WHERE id = ?`).get(input.customerId) as { name?: string; phone?: string } | undefined)
        : undefined;
      const cashierSnapshot = db.prepare(`SELECT full_name as fullName, username FROM users WHERE id = ?`).get(input.userId) as { fullName?: string; username?: string } | undefined;
      const printPayload: SaleReceiptPayload = {
        storeName: 'DAMAN POS',
        invoiceNo,
        createdAt,
        status: 'posted',
        customerName: customerSnapshot?.name || 'عميل نقدي',
        customerPhone: customerSnapshot?.phone || '',
        cashierName: cashierSnapshot?.fullName || cashierSnapshot?.username || input.userId,
        notes: input.notes || '',
        subtotal,
        discountTotal,
        taxTotal: 0,
        total,
        lines: input.lines.map((line) => ({
          sku: line.sku,
          name: line.name,
          qty: line.qty,
          price: line.price,
          discountTotal: line.discount ?? 0,
          lineTotal: (line.qty * line.price) - Number(line.discount ?? 0)
        })),
        payments: input.payments.map((payment) => ({
          method: payment.method,
          amount: payment.amount,
          reference: payment.reference,
          terminalId: payment.terminalId,
          walletId: payment.walletId
        }))
      };
      return {
        saleId,
        invoiceNo,
        total,
        printRequest: {
          kind: 'sale-receipt' as const,
          title: `فاتورة ${invoiceNo}`,
          profile: 'thermal80' as const,
          payload: printPayload
        }
      };
    });
  }
}
