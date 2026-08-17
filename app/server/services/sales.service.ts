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
import { ShiftEngineService } from './shift-engine.service.js';
import { MarketingCouponService } from './marketing/marketing-coupon.service.js';
import { getCustomerRuntimeSnapshot } from './customer-runtime.service.js';
import { ProductLocationService } from './product-location.service.js';
import { CompatibilityService } from './compatibility.service.js';
import { RuntimeEventService } from './runtime/runtime-event.service.js';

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
  shiftEngineService?: ShiftEngineService;
  marketingCouponService?: MarketingCouponService;
  productLocationService?: ProductLocationService;
  compatibilityService?: CompatibilityService;
  runtimeEventService?: RuntimeEventService;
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
  private readonly shiftEngineService: ShiftEngineService;
  private readonly marketingCouponService: MarketingCouponService;
  private readonly productLocationService: ProductLocationService;
  private readonly compatibilityService: CompatibilityService;
  private readonly runtimeEventService: RuntimeEventService;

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
    this.shiftEngineService = deps.shiftEngineService ?? new ShiftEngineService();
    this.marketingCouponService = deps.marketingCouponService ?? new MarketingCouponService();
    this.productLocationService = deps.productLocationService ?? new ProductLocationService();
    this.compatibilityService = deps.compatibilityService ?? new CompatibilityService();
    this.runtimeEventService = deps.runtimeEventService ?? new RuntimeEventService(this.auditService);
  }

  createSale(input: CreateSaleInput & { storeId: string; warehouseId: string; cashboxId: string; redeemPoints?: number }) {
    if (!input.lines.length) throw new Error('لا يمكن إنشاء فاتورة فارغة');
    if (!input.payments.length) throw new Error('يجب تسجيل دفعة واحدة على الأقل');
    this.permissionService.ensure(input.userId, 'pos', 'create_sale', 'ليس لديك صلاحية اعتماد البيع');

    return withTransaction(() => {
      const idempotencyKey = String(input.idempotencyKey ?? '').trim();
      if (!idempotencyKey) throw new Error('مفتاح أمان البيع مفقود. أعد فتح شاشة البيع وحاول مرة أخرى.');
      const existingSale = this.salesRepo.findByIdempotencyKey(idempotencyKey);
      if (existingSale) {
        return {
          saleId: existingSale.id,
          invoiceNo: existingSale.invoiceNo,
          total: Number(existingSale.total ?? 0),
          replayed: true as const
        };
      }

      const saleId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const subtotal = input.lines.reduce((sum, line) => sum + line.qty * line.price, 0);
      const discountTotal = input.lines.reduce((sum, line) => sum + (line.discount ?? 0), 0);
      const total = subtotal - discountTotal;
      const invoiceNo = `INV-${Date.now()}`;
      const paymentsTotal = input.payments.reduce((sum, payment) => sum + payment.amount, 0);
      const unsupportedPayment = input.payments.find((payment) => payment.method === 'transfer' || payment.method === 'mixed');
      const customerRuntime = getCustomerRuntimeSnapshot(input.customerId ?? null);
      const realCustomerId = customerRuntime.customerId;

      if (unsupportedPayment) {
        throw new Error(`طريقة الدفع ${unsupportedPayment.method} غير مدعومة داخل المسار المالي الحالي ويجب نمذجتها أولًا داخل accounting map`);
      }
      if (Math.abs(paymentsTotal - total) > 0.001) throw new Error('مجموع الدفعات لا يساوي إجمالي الفاتورة');

      const compatibilityRuntime = this.compatibilityService.validateSaleRuntime(input.lines.map((line) => line.productId));
      if (!compatibilityRuntime.allowed) {
        const firstBlock = compatibilityRuntime.blocking[0];
        throw new Error(`Compatibility blocked this sale: ${firstBlock?.sourceName ?? firstBlock?.sourceProductId} / ${firstBlock?.targetName ?? firstBlock?.targetProductId} (${Math.round((firstBlock?.confidence ?? 0) * 100)}%)`);
      }

      const marketingCouponValidation = input.marketingCouponId
        ? this.marketingCouponService.validateCouponForSale({
            couponId: input.marketingCouponId,
            customerId: realCustomerId,
            lines: input.lines,
            couponDiscount: Number(input.marketingCouponDiscount ?? 0)
          })
        : null;

      if (input.customerId) {
        const customerRisk = db.prepare(`SELECT balance, credit_limit as creditLimit, auto_block_on_limit as autoBlockOnLimit, is_active as isActive FROM customers WHERE id = ?`).get(input.customerId) as any;
        if (!customerRisk) throw new Error('العميل غير موجود');
        this.businessRulesService.assertInactiveCustomerSalesAllowed(Number(customerRisk.isActive ?? 1) === 1);
        const creditPart = input.payments.filter((payment) => payment.method === 'credit').reduce((sum, payment) => sum + payment.amount, 0);
        if (creditPart > 0 && customerRuntime.isAnonymous) throw new Error('البيع الآجل يحتاج عميلًا حقيقيًا وليس بيعًا سريعًا');
        if (creditPart > 0) {
          const projected = Number(customerRisk.balance ?? 0) + creditPart;
          const limit = Number(customerRisk.creditLimit ?? 0);
          if (limit > 0 && projected > limit) {
            if (Number(customerRisk.autoBlockOnLimit ?? 0) === 1) db.prepare(`UPDATE customers SET is_active = 0 WHERE id = ?`).run(input.customerId);
            throw new Error('تجاوزت هذه الفاتورة الحد الائتماني للعميل');
          }
        }
      }

      const effectiveStaffId = input.salesStaffId ?? this.resolveActiveStaffForUser(input.userId, input.cashboxId);
      const staffContext = this.shiftEngineService.ensureCanSell({ staffId: effectiveStaffId, cashboxId: input.cashboxId });
      this.salesRepo.insertSale({
        id: saleId,
        invoiceNo,
        storeId: input.storeId,
        warehouseId: input.warehouseId,
        customerId: input.customerId,
        userId: input.userId,
        subtotal,
        discountTotal,
        taxTotal: 0,
        total,
        notes: input.notes,
        staffId: effectiveStaffId,
        idempotencyKey,
        createdAt,
        marketingCouponId: marketingCouponValidation?.coupon.id ?? null,
        marketingCouponCode: marketingCouponValidation?.coupon.couponCode ?? null
      });
      this.salesRepo.insertItems(saleId, input.lines);
      const insertedPayments = this.salesRepo.insertPayments(saleId, input.payments);
      const financialPayments = insertedPayments.filter((payment): payment is typeof payment & { method: 'cash' | 'wallet' | 'card' | 'credit' } => (
        payment.method === 'cash'
        || payment.method === 'wallet'
        || payment.method === 'card'
        || payment.method === 'credit'
      ));

      const locationWarnings: Array<{ productId: string; sku: string; name: string; requestedQty: number; missingQty?: number; reason: string }> = [];
      const salePickMovements: Array<{ productId: string; locationId: string; locationCode: string; qty: number; movementId: string }> = [];

      for (const line of input.lines) {
        try {
          const bestPick = this.productLocationService.getBestPickLocation(line.productId, line.qty);
          if (!bestPick.picks.length) {
            locationWarnings.push({
              productId: line.productId,
              sku: line.sku,
              name: line.name,
              requestedQty: line.qty,
              missingQty: bestPick.missingQty,
              reason: bestPick.reason
            });
          } else {
            const movements = withTransaction(() => bestPick.picks.map((pick) => {
              const movement = this.productLocationService.salePick({
                productId: line.productId,
                locationId: pick.locationId,
                quantity: pick.qty,
                actorUserId: input.userId,
                referenceType: 'sale',
                referenceId: saleId,
                reason: `POS sale pick ${invoiceNo}`,
                createdAt
              });
              return {
                productId: line.productId,
                locationId: pick.locationId,
                locationCode: pick.locationCode,
                qty: pick.qty,
                movementId: movement.movementId
              };
            }));
            salePickMovements.push(...movements);
            if (!bestPick.canFulfill) {
              locationWarnings.push({
                productId: line.productId,
                sku: line.sku,
                name: line.name,
                requestedQty: line.qty,
                missingQty: bestPick.missingQty,
                reason: bestPick.reason
              });
            }
          }
        } catch (error) {
          locationWarnings.push({
            productId: line.productId,
            sku: line.sku,
            name: line.name,
            requestedQty: line.qty,
            reason: error instanceof Error ? error.message : 'Location pick failed'
          });
        }
        this.inventoryService.reserveAndIssueForSale({ warehouseId: input.warehouseId, productId: line.productId, qty: line.qty, saleId, userId: input.userId, createdAt });
      }

      for (const payment of financialPayments) {
        if (payment.method === 'credit') {
          if (!realCustomerId) throw new Error('البيع الآجل يحتاج عميلًا محددًا');
          this.customerAccountService.addEntry({ customerId: realCustomerId, entryType: 'debit', amount: payment.amount, refType: 'sale', refId: saleId, createdAt, createdBy: input.userId });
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
          metadata: { saleId, staffShiftId: staffContext.shiftId },
          createdAt,
          createdBy: input.userId,
          actorStaffId: effectiveStaffId
        });
      }

      let loyalty: { redeemedPoints: number; earnedPoints: number; nextPoints: number } | null = null;
      if (realCustomerId && customerRuntime.isLoyaltyEligible) {
        const customer = db.prepare('SELECT loyalty_points as loyaltyPoints FROM customers WHERE id = ?').get(realCustomerId) as { loyaltyPoints: number } | undefined;
        if (!customer) throw new Error('العميل غير موجود');
        const loyaltyRow = db.prepare("SELECT value_json as valueJson FROM app_settings WHERE key = 'loyalty.config'").get() as { valueJson?: string } | undefined;
        const loyaltyConfig = loyaltyRow?.valueJson ? JSON.parse(loyaltyRow.valueJson) : { enabled: true, amountPerPoint: 10, pointValue: 0.05 };
        const redeemedPoints = Math.max(0, Number(input.redeemPoints ?? 0));
        if (redeemedPoints > Number(customer.loyaltyPoints ?? 0)) throw new Error('عدد نقاط الولاء المطلوب استهلاكه أكبر من رصيد العميل');
        const earnedPoints = loyaltyConfig.enabled ? Math.floor(total / Math.max(1, Number(loyaltyConfig.amountPerPoint ?? 10))) : 0;
        const afterRedeem = Number(customer.loyaltyPoints ?? 0) - redeemedPoints;
        const nextPoints = afterRedeem + earnedPoints;
        db.prepare('UPDATE customers SET loyalty_points = ? WHERE id = ?').run(nextPoints, realCustomerId);
        if (redeemedPoints > 0) db.prepare(`INSERT INTO loyalty_ledgers (id, customer_id, entry_type, points_delta, points_after, reason, ref_type, ref_id, created_at, created_by) VALUES (?, ?, 'debit', ?, ?, 'استهلاك نقاط داخل البيع', 'sale', ?, ?, ?)`).run(crypto.randomUUID(), realCustomerId, -redeemedPoints, afterRedeem, saleId, createdAt, input.userId);
        if (earnedPoints > 0) db.prepare(`INSERT INTO loyalty_ledgers (id, customer_id, entry_type, points_delta, points_after, reason, ref_type, ref_id, created_at, created_by) VALUES (?, ?, 'credit', ?, ?, 'اكتساب نقاط من البيع', 'sale', ?, ?, ?)`).run(crypto.randomUUID(), realCustomerId, earnedPoints, nextPoints, saleId, createdAt, input.userId);
        loyalty = { redeemedPoints, earnedPoints, nextPoints };
      } else if (Number(input.redeemPoints ?? 0) > 0) {
        throw new Error('لا يمكن استخدام نقاط الولاء في البيع السريع');
      }

      if (marketingCouponValidation) {
        this.marketingCouponService.markCouponUsed({
          couponId: marketingCouponValidation.coupon.id,
          saleId,
          actorUserId: input.userId
        });
        this.auditService.record({
          actorUserId: input.userId,
          actionType: 'marketing.coupon_used',
          moduleKey: 'Marketing',
          entityType: 'marketing_coupon',
          entityId: marketingCouponValidation.coupon.id,
          metadata: {
            saleId,
            couponCode: marketingCouponValidation.coupon.couponCode,
            customerId: realCustomerId,
            couponDiscount: marketingCouponValidation.couponDiscount,
            marginAfterDiscount: marketingCouponValidation.marginAfterDiscount
          },
          createdAt
        });
      }

      for (const warning of locationWarnings) {
        this.auditService.record({
          actorUserId: input.userId,
          actionType: 'sale.location.warning',
          moduleKey: 'pos',
          entityType: 'sale',
          entityId: saleId,
          metadata: warning,
          createdAt
        });
      }

      this.auditService.record({ actorUserId: input.userId, actionType: 'sale.created', moduleKey: 'pos', entityType: 'sale', entityId: saleId, metadata: { invoiceNo, total, items: input.lines.length, payments: input.payments.length, paymentMethods: input.payments.map((payment) => payment.method), staffId: effectiveStaffId, staffShiftId: staffContext.shiftId, loyalty, marketingCouponId: marketingCouponValidation?.coupon.id ?? null, marketingCouponCode: marketingCouponValidation?.coupon.couponCode ?? null, locationWarnings, salePickMovements }, createdAt });
      this.runtimeEventService.emitEvent({
        type: 'sale.completed',
        sourceModule: 'pos',
        aggregateType: 'sale',
        aggregateId: saleId,
        actorUserId: input.userId,
        severity: 'info',
        payload: {
          saleId,
          invoiceNo,
          total,
          customerId: realCustomerId,
          staffId: effectiveStaffId,
          staffShiftId: staffContext.shiftId,
          marketingCouponId: marketingCouponValidation?.coupon.id ?? null,
          marketingCouponCode: marketingCouponValidation?.coupon.couponCode ?? null,
          salePickMovementIds: salePickMovements.map((movement) => movement.movementId)
        }
      });

      const customerSnapshot = input.customerId
        ? (db.prepare(`SELECT name, phone FROM customers WHERE id = ?`).get(input.customerId) as { name?: string; phone?: string } | undefined)
        : undefined;
      const cashierSnapshot = db.prepare(`SELECT full_name as fullName, username FROM users WHERE id = ?`).get(input.userId) as { fullName?: string; username?: string } | undefined;
      const staffSnapshot = db.prepare(`SELECT name FROM staff WHERE id = ?`).get(effectiveStaffId) as { name?: string } | undefined;
      const printPayload: SaleReceiptPayload = {
        storeName: 'DAMAN pos',
        invoiceNo,
        createdAt,
        status: 'posted',
        customerName: customerRuntime.isAnonymous ? 'بيع سريع' : customerSnapshot?.name || 'بيع سريع',
        customerPhone: customerSnapshot?.phone || '',
        cashierName: staffSnapshot?.name || cashierSnapshot?.fullName || cashierSnapshot?.username || input.userId,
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

  private resolveActiveStaffForUser(userId: string, cashboxId: string): string | null {
    const linkedUserStaff = db.prepare(`
      SELECT s.id
      FROM staff s
      LEFT JOIN staff_shift_assignments ssa ON ssa.staff_id = s.id AND ssa.released_at IS NULL
      LEFT JOIN staff_cashbox_assignments cba ON cba.staff_id = s.id AND cba.released_at IS NULL
      WHERE s.user_id = ? AND s.status = 'active'
      ORDER BY CASE WHEN cba.cashbox_id = ? THEN 0 ELSE 1 END,
               CASE WHEN ssa.shift_id IS NOT NULL THEN 0 ELSE 1 END,
               s.created_at DESC
      LIMIT 1
    `).get(userId, cashboxId) as { id?: string } | undefined;

    if (linkedUserStaff?.id) return linkedUserStaff.id;

    const cashboxOwner = db.prepare(`
      SELECT s.id
      FROM staff_cashbox_assignments cba
      JOIN staff s ON s.id = cba.staff_id
      JOIN staff_shift_assignments ssa ON ssa.staff_id = s.id AND ssa.released_at IS NULL
      JOIN drawer_sessions ds ON ds.id = ssa.shift_id AND ds.status = 'open' AND ds.cashbox_id = cba.cashbox_id
      WHERE cba.cashbox_id = ?
        AND cba.released_at IS NULL
        AND s.status = 'active'
      ORDER BY cba.assigned_at DESC
      LIMIT 1
    `).get(cashboxId) as { id?: string } | undefined;

    return cashboxOwner?.id ?? null;
  }
}
