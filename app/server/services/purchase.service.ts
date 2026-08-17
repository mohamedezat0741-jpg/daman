import crypto from 'node:crypto';
import { db, withTransaction } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { PermissionService } from './permission.service.js';
import { BusinessRulesService } from './business-rules.service.js';
import { FinancialPostingService } from './financial-posting.service.js';

function normalizeOptional(value?: string | null) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

type PurchaseRow = { id: string; purchase_no: string; supplier_id: string; warehouse_id: string; status: 'draft' | 'posted' | 'cancelled'; total: number };
type PurchaseItemRow = { id: string; product_id: string; qty: number; cost: number };
type PurchasePaymentRow = { id: string; method: 'cash' | 'wallet' | 'credit' | 'card'; amount: number; cashbox_id?: string | null; wallet_id?: string | null; reference_code?: string | null };

function isTreasuryPurchaseMethod(method: 'cash' | 'wallet' | 'credit' | 'card') {
  return method !== 'credit';
}

type PurchaseServiceDeps = {
  auditService?: AuditService;
  cashboxRepo?: CashboxRepository;
  walletRepo?: WalletRepository;
  permissionService?: PermissionService;
  businessRulesService?: BusinessRulesService;
  financialPostingService?: FinancialPostingService;
};

export class PurchaseService {
  private readonly auditService: AuditService;
  private readonly cashboxRepo: CashboxRepository;
  private readonly walletRepo: WalletRepository;
  private readonly permissionService: PermissionService;
  private readonly businessRulesService: BusinessRulesService;
  private readonly financialPostingService: FinancialPostingService;

  constructor(deps: PurchaseServiceDeps = {}) {
    this.auditService = deps.auditService ?? new AuditService();
    this.cashboxRepo = deps.cashboxRepo ?? new CashboxRepository();
    this.walletRepo = deps.walletRepo ?? new WalletRepository();
    this.permissionService = deps.permissionService ?? new PermissionService();
    this.businessRulesService = deps.businessRulesService ?? new BusinessRulesService();
    this.financialPostingService = deps.financialPostingService ?? new FinancialPostingService(this.cashboxRepo, this.walletRepo);
  }

  private ensureProduct(productId: string) {
    const row = db.prepare(`SELECT id, sku, name FROM products WHERE id = ?`).get(productId) as { id: string; sku: string; name: string } | undefined;
    if (!row) throw new Error('الصنف غير موجود');
    return row;
  }

  private ensurePurchase(purchaseId: string) {
    const row = db.prepare(`SELECT * FROM purchases WHERE id = ?`).get(purchaseId) as PurchaseRow | undefined;
    if (!row) throw new Error('فاتورة الشراء غير موجودة');
    return row;
  }

  private addInventory(warehouseId: string, productId: string, qty: number, refType: string, refId: string, userId: string, createdAt: string, costSnapshot = 0) {
    db.prepare(`
      INSERT INTO inventory_balances (id, warehouse_id, product_id, qty_on_hand, qty_reserved)
      VALUES (?, ?, ?, ?, 0)
      ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_on_hand = qty_on_hand + excluded.qty_on_hand
    `).run(crypto.randomUUID(), warehouseId, productId, qty);

    db.prepare(`
      INSERT INTO inventory_movements (
        id, warehouse_id, product_id, movement_type, qty_delta, ref_type, ref_id, cost_snapshot, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), warehouseId, productId, qty >= 0 ? 'purchase_in' : 'supplier_return_out', qty, refType, refId, costSnapshot, createdAt, userId);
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

  private syncPurchasePaidTotals(purchaseId: string) {
    const totals = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN method IN ('cash', 'wallet', 'card') THEN amount ELSE 0 END), 0) as paidCash
      FROM purchase_payments
      WHERE purchase_id = ?
    `).get(purchaseId) as { paidCash: number };
    const purchase = this.ensurePurchase(purchaseId);
    const paidCash = round2(totals.paidCash);
    const paidCredit = Math.max(0, round2(Number(purchase.total) - paidCash));
    db.prepare(`UPDATE purchases SET paid_cash = ?, paid_credit = ? WHERE id = ?`).run(paidCash, paidCredit, purchaseId);
  }

  private insertPurchaseCore(input: {
    purchaseId: string;
    purchaseNo: string;
    createdAt: string;
    supplierId: string;
    warehouseId: string;
    status: 'draft' | 'posted';
    subtotal: number;
    discountTotal: number;
    taxTotal: number;
    total: number;
    notes?: string;
    userId: string;
    lines: Array<{ productId: string; qty: number; cost: number }>;
    payments: Array<{ method: 'cash' | 'wallet' | 'credit' | 'card'; amount: number; cashboxId?: string; walletId?: string; referenceCode?: string }>;
  }) {
    db.prepare(`
      INSERT INTO purchases (
        id, purchase_no, supplier_id, warehouse_id, status, subtotal, discount_total, tax_total, total, paid_cash, paid_credit, notes, posted_at, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(
      input.purchaseId,
      input.purchaseNo,
      input.supplierId,
      input.warehouseId,
      input.status,
      input.subtotal,
      input.discountTotal,
      input.taxTotal,
      input.total,
      round2(input.payments.filter((payment) => payment.method !== 'credit').reduce((sum, item) => sum + Number(item.amount), 0)),
      round2(input.payments.filter((payment) => payment.method === 'credit').reduce((sum, item) => sum + Number(item.amount), 0)),
      normalizeOptional(input.notes),
      input.createdAt,
      input.userId
    );

    const insertItem = db.prepare(`
      INSERT INTO purchase_items (id, purchase_id, product_id, sku_snapshot, name_snapshot, qty, cost, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of input.lines) {
      if (Number(line.qty) <= 0) throw new Error('كمية الشراء غير صالحة');
      if (Number(line.cost) < 0) throw new Error('تكلفة الشراء غير صالحة');
      const product = this.ensureProduct(line.productId);
      insertItem.run(crypto.randomUUID(), input.purchaseId, line.productId, product.sku, product.name, Number(line.qty), Number(line.cost), round2(Number(line.qty) * Number(line.cost)));
    }

    const insertPayment = db.prepare(`
      INSERT INTO purchase_payments (id, purchase_id, method, amount, cashbox_id, wallet_id, reference_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const payment of input.payments) {
      insertPayment.run(crypto.randomUUID(), input.purchaseId, payment.method, Number(payment.amount), normalizeOptional(payment.cashboxId), normalizeOptional(payment.walletId), normalizeOptional(payment.referenceCode), input.createdAt);
    }
  }

  private applyPurchasePosting(purchaseId: string, actorUserId: string) {
    const purchase = this.ensurePurchase(purchaseId);
    if (purchase.status === 'posted') throw new Error('الفاتورة مُرحلة بالفعل');
    if (purchase.status === 'cancelled') throw new Error('لا يمكن ترحيل فاتورة شراء ملغاة');
    const items = db.prepare(`SELECT id, product_id, qty, cost FROM purchase_items WHERE purchase_id = ? ORDER BY rowid ASC`).all(purchaseId) as PurchaseItemRow[];
    const payments = db.prepare(`SELECT id, method, amount, cashbox_id, wallet_id, reference_code FROM purchase_payments WHERE purchase_id = ? ORDER BY rowid ASC`).all(purchaseId) as PurchasePaymentRow[];
    if (!items.length) throw new Error('لا يمكن ترحيل فاتورة شراء بدون أصناف');
    const postedAt = new Date().toISOString();

    for (const item of items) {
      this.addInventory(purchase.warehouse_id, item.product_id, Number(item.qty), 'purchase', purchaseId, actorUserId, postedAt, Number(item.cost));
      db.prepare(`UPDATE products SET cost_price = ?, updated_at = ? WHERE id = ?`).run(Number(item.cost), postedAt, item.product_id);
    }

    this.addSupplierLedger({
      supplierId: purchase.supplier_id,
      entryType: 'credit',
      amount: Number(purchase.total),
      refType: 'purchase',
      refId: purchaseId,
      createdAt: postedAt,
      createdBy: actorUserId
    });

    for (const payment of payments) {
      const amount = Number(payment.amount ?? 0);
      if (amount <= 0) continue;
      if (payment.method === 'credit') continue;
      this.addSupplierLedger({
        supplierId: purchase.supplier_id,
        entryType: 'debit',
        amount,
        refType: 'purchase_payment',
        refId: payment.id,
        createdAt: postedAt,
        createdBy: actorUserId
      });

      {
        this.financialPostingService.postPurchasePayment({
          entityType: 'purchase_payment',
          entityId: payment.id,
          amount,
          method: payment.method,
          cashboxId: payment.cashbox_id || 'cashbox-main',
          walletId: payment.wallet_id ?? null,
          referenceCode: payment.reference_code ?? null,
          note: payment.method === 'card' ? 'سداد بطاقة لفاتورة شراء' : 'سداد فاتورة شراء',
          metadata: { purchaseId },
          createdAt: postedAt,
          createdBy: actorUserId
        });
      }
    }

    db.prepare(`UPDATE purchases SET status = 'posted', posted_at = ? WHERE id = ?`).run(postedAt, purchaseId);
    this.syncPurchasePaidTotals(purchaseId);
    this.auditService.record({
      actorUserId,
      actionType: 'purchase.posted',
      moduleKey: 'Purchases',
      entityType: 'purchase',
      entityId: purchaseId,
      metadata: { purchaseNo: purchase.purchase_no, total: purchase.total, items: items.length },
      createdAt: postedAt
    });

    return { purchaseId, postedAt, purchaseNo: purchase.purchase_no };
  }

  createPurchase(input: {
    supplierId: string;
    warehouseId: string;
    userId: string;
    notes?: string;
    mode?: 'draft' | 'posted';
    discountTotal?: number;
    taxTotal?: number;
    lines: Array<{ productId: string; qty: number; cost: number }>;
    payments?: Array<{ method: 'cash' | 'wallet' | 'credit' | 'card'; amount: number; cashboxId?: string; walletId?: string; referenceCode?: string }>;
  }) {
    this.permissionService.ensure(input.userId, 'Purchases', 'create', 'ليس لديك صلاحية إنشاء فاتورة شراء');
    if (!input.supplierId) throw new Error('اختر المورد أولًا');
    if (!input.lines.length) throw new Error('لا يمكن إنشاء فاتورة شراء فارغة');
    return withTransaction(() => {
      const purchaseId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const purchaseNo = `PUR-${Date.now()}`;
      const subtotal = round2(input.lines.reduce((sum, line) => sum + Number(line.qty) * Number(line.cost), 0));
      const discountTotal = round2(Number(input.discountTotal ?? 0));
      const taxTotal = round2(Number(input.taxTotal ?? 0));
      const total = round2(subtotal - discountTotal + taxTotal);
      const payments = (input.payments ?? []).filter((item) => Number(item.amount) > 0);
      const paidTotal = round2(payments.reduce((sum, item) => sum + Number(item.amount), 0));
      if (total <= 0) throw new Error('إجمالي الفاتورة يجب أن يكون أكبر من صفر');
      this.businessRulesService.assertPurchasePaymentAllowed(total, paidTotal);

      this.insertPurchaseCore({
        purchaseId,
        purchaseNo,
        createdAt,
        supplierId: input.supplierId,
        warehouseId: input.warehouseId,
        status: 'draft',
        subtotal,
        discountTotal,
        taxTotal,
        total,
        notes: input.notes,
        userId: input.userId,
        lines: input.lines,
        payments
      });

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'purchase.created',
        moduleKey: 'Purchases',
        entityType: 'purchase',
        entityId: purchaseId,
        metadata: { purchaseNo, total, lines: input.lines.length, status: input.mode === 'draft' ? 'draft' : 'posted' },
        createdAt
      });

      if (input.mode === 'draft') return { purchaseId, purchaseNo, total, status: 'draft' };
      const postResult = this.applyPurchasePosting(purchaseId, input.userId);
      return { purchaseId, purchaseNo, total, status: 'posted', postedAt: postResult.postedAt };
    });
  }

  updateDraft(input: {
    purchaseId: string;
    supplierId: string;
    warehouseId: string;
    userId: string;
    notes?: string;
    discountTotal?: number;
    taxTotal?: number;
    lines: Array<{ productId: string; qty: number; cost: number }>;
    payments?: Array<{ method: 'cash' | 'wallet' | 'credit' | 'card'; amount: number; cashboxId?: string; walletId?: string; referenceCode?: string }>;
  }) {
    this.permissionService.ensure(input.userId, 'Purchases', 'edit', 'ليس لديك صلاحية تعديل مسودة شراء');
    if (!input.lines.length) throw new Error('لا يمكن حفظ مسودة فارغة');
    return withTransaction(() => {
      const purchase = this.ensurePurchase(input.purchaseId);
      if (purchase.status !== 'draft') throw new Error('التعديل مسموح للمسودات فقط');
      const subtotal = round2(input.lines.reduce((sum, line) => sum + Number(line.qty) * Number(line.cost), 0));
      const discountTotal = round2(Number(input.discountTotal ?? 0));
      const taxTotal = round2(Number(input.taxTotal ?? 0));
      const total = round2(subtotal - discountTotal + taxTotal);
      const payments = (input.payments ?? []).filter((item) => Number(item.amount) > 0);
      const paidTotal = round2(payments.reduce((sum, item) => sum + Number(item.amount), 0));
      this.businessRulesService.assertPurchasePaymentAllowed(total, paidTotal);

      db.prepare(`
        UPDATE purchases
        SET supplier_id = ?, warehouse_id = ?, subtotal = ?, discount_total = ?, tax_total = ?, total = ?, notes = ?
        WHERE id = ?
      `).run(input.supplierId, input.warehouseId, subtotal, discountTotal, taxTotal, total, normalizeOptional(input.notes), input.purchaseId);
      db.prepare(`DELETE FROM purchase_items WHERE purchase_id = ?`).run(input.purchaseId);
      db.prepare(`DELETE FROM purchase_payments WHERE purchase_id = ?`).run(input.purchaseId);

      const createdAt = new Date().toISOString();
      const insertItem = db.prepare(`
        INSERT INTO purchase_items (id, purchase_id, product_id, sku_snapshot, name_snapshot, qty, cost, line_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const line of input.lines) {
        const product = this.ensureProduct(line.productId);
        insertItem.run(crypto.randomUUID(), input.purchaseId, line.productId, product.sku, product.name, Number(line.qty), Number(line.cost), round2(Number(line.qty) * Number(line.cost)));
      }
      const insertPayment = db.prepare(`
        INSERT INTO purchase_payments (id, purchase_id, method, amount, cashbox_id, wallet_id, reference_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const payment of payments) {
        insertPayment.run(crypto.randomUUID(), input.purchaseId, payment.method, Number(payment.amount), normalizeOptional(payment.cashboxId), normalizeOptional(payment.walletId), normalizeOptional(payment.referenceCode), createdAt);
      }
      this.syncPurchasePaidTotals(input.purchaseId);
      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'purchase.draft_updated',
        moduleKey: 'Purchases',
        entityType: 'purchase',
        entityId: input.purchaseId,
        metadata: { purchaseNo: purchase.purchase_no, total, lines: input.lines.length },
        createdAt
      });
      return { purchaseId: input.purchaseId, total };
    });
  }

  cancelDraft(input: { purchaseId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Purchases', 'delete', 'ليس لديك صلاحية إلغاء مسودة شراء');
    return withTransaction(() => {
      const purchase = this.ensurePurchase(input.purchaseId);
      if (purchase.status !== 'draft') throw new Error('الإلغاء مسموح للمسودات فقط');
      db.prepare(`UPDATE purchases SET status = 'cancelled' WHERE id = ?`).run(input.purchaseId);
      const createdAt = new Date().toISOString();
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'purchase.cancelled',
        moduleKey: 'Purchases',
        entityType: 'purchase',
        entityId: input.purchaseId,
        metadata: { purchaseNo: purchase.purchase_no },
        createdAt
      });
      return { purchaseId: input.purchaseId, status: 'cancelled' };
    });
  }

  addPayment(input: {
    purchaseId: string;
    actorUserId: string;
    method: 'cash' | 'wallet' | 'card' | 'credit';
    amount: number;
    cashboxId?: string;
    walletId?: string;
    referenceCode?: string;
  }) {
    this.permissionService.ensure(input.actorUserId, 'Purchases', 'post', 'ليس لديك صلاحية تسجيل سداد الشراء');
    if (Number(input.amount ?? 0) <= 0) throw new Error('قيمة السداد يجب أن تكون أكبر من صفر');
    if (input.method === 'credit') throw new Error('طريقة السداد الائتماني غير صالحة للسداد اللاحق');
    return withTransaction(() => {
      const purchase = this.ensurePurchase(input.purchaseId);
      if (purchase.status !== 'posted') throw new Error('السداد اللاحق متاح للفواتير المرحلة فقط');
      const existing = db.prepare(`SELECT COALESCE(SUM(amount), 0) as amount FROM purchase_payments WHERE purchase_id = ?`).get(input.purchaseId) as { amount: number };
      const remainingBeforePayment = Math.max(0, round2(Number(purchase.total) - Number(existing.amount ?? 0)));
      this.businessRulesService.assertPurchasePaymentAllowed(remainingBeforePayment, Number(input.amount));
      const paymentId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare(`
        INSERT INTO purchase_payments (id, purchase_id, method, amount, cashbox_id, wallet_id, reference_code, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(paymentId, input.purchaseId, input.method, Number(input.amount), normalizeOptional(input.cashboxId), normalizeOptional(input.walletId), normalizeOptional(input.referenceCode), createdAt);
      this.syncPurchasePaidTotals(input.purchaseId);
      this.addSupplierLedger({
        supplierId: purchase.supplier_id,
        entryType: 'debit',
        amount: Number(input.amount),
        refType: 'purchase_payment',
        refId: paymentId,
        createdAt,
        createdBy: input.actorUserId
      });
      if (input.method !== 'credit') {
        this.financialPostingService.postPurchasePayment({
          entityType: 'purchase_payment',
          entityId: paymentId,
          amount: Number(input.amount),
          method: input.method,
          cashboxId: input.cashboxId || 'cashbox-main',
          walletId: input.walletId ?? null,
          referenceCode: input.referenceCode ?? null,
          note: input.method === 'card' ? 'سداد بطاقة لفاتورة شراء' : 'سداد لاحق لفاتورة شراء',
          metadata: { purchaseId: input.purchaseId },
          createdAt,
          createdBy: input.actorUserId
        });
      }
      this.auditService.record({
        actorUserId: input.actorUserId,
        actionType: 'purchase.payment_added',
        moduleKey: 'Purchases',
        entityType: 'purchase',
        entityId: input.purchaseId,
        metadata: { paymentId, amount: input.amount, method: input.method },
        createdAt
      });
      return { paymentId, purchaseId: input.purchaseId };
    });
  }

  postPurchase(input: { purchaseId: string; actorUserId: string }) {
    this.permissionService.ensure(input.actorUserId, 'Purchases', 'post', 'ليس لديك صلاحية ترحيل فاتورة شراء');
    return withTransaction(() => this.applyPurchasePosting(input.purchaseId, input.actorUserId));
  }

  createSupplierReturn(input: {
    purchaseId: string;
    userId: string;
    refundMethod: 'cash' | 'wallet' | 'credit';
    cashboxId?: string;
    walletId?: string;
    items: Array<{ purchaseItemId: string; qty: number; refundTotal: number }>;
  }) {
    this.permissionService.ensure(input.userId, 'Purchases', 'post', 'ليس لديك صلاحية إنشاء مرتجع مورد');
    if (!input.items.length) throw new Error('المرتجع بدون عناصر غير صالح');
    return withTransaction(() => {
      const purchase = this.ensurePurchase(input.purchaseId);
      if (purchase.status !== 'posted') throw new Error('لا يمكن إنشاء مرتجع مورد لفاتورة غير مرحلة');
      const createdAt = new Date().toISOString();
      const returnId = crypto.randomUUID();
      const returnNo = `SUP-RET-${Date.now()}`;
      const total = round2(input.items.reduce((sum, item) => sum + Number(item.refundTotal), 0));
      const priorReturns = db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM supplier_returns WHERE purchase_id = ?`).get(input.purchaseId) as { total: number };
      const remainingReturnAllowance = Math.max(0, round2(Number(purchase.total) - Number(priorReturns.total ?? 0)));
      this.businessRulesService.assertPurchasePaymentAllowed(remainingReturnAllowance, total);
      db.prepare(`
        INSERT INTO supplier_returns (id, return_no, purchase_id, supplier_id, total, refund_method, created_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(returnId, returnNo, input.purchaseId, purchase.supplier_id, total, input.refundMethod, createdAt, input.userId);

      const itemLookup = db.prepare(`SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?`);
      const insertItem = db.prepare(`
        INSERT INTO supplier_return_items (id, supplier_return_id, purchase_item_id, qty, refund_total)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const row of input.items) {
        const item = itemLookup.get(row.purchaseItemId, input.purchaseId) as PurchaseItemRow | undefined;
        if (!item) throw new Error('عنصر شراء غير موجود');
        const returnedRow = db.prepare(`SELECT COALESCE(SUM(qty), 0) as qty FROM supplier_return_items WHERE purchase_item_id = ?`).get(row.purchaseItemId) as { qty: number };
        const availableQty = Math.max(0, Number(item.qty ?? 0) - Number(returnedRow.qty ?? 0));
        if (Number(row.qty) <= 0 || Number(row.qty) > availableQty) throw new Error(`كمية مرتجع المورد غير صالحة. المتاح لهذا السطر هو ${availableQty}`);
        insertItem.run(crypto.randomUUID(), returnId, row.purchaseItemId, Number(row.qty), Number(row.refundTotal));
        this.addInventory(purchase.warehouse_id, item.product_id, -Number(row.qty), 'supplier_return', returnId, input.userId, createdAt, Number(item.cost));
      }

      this.addSupplierLedger({
        supplierId: purchase.supplier_id,
        entryType: 'debit',
        amount: total,
        refType: 'supplier_return',
        refId: returnId,
        createdAt,
        createdBy: input.userId
      });

      if (input.refundMethod !== 'credit') {
        this.financialPostingService.postSupplierReturnRefund({
          entityType: 'supplier_return',
          entityId: returnId,
          amount: total,
          method: input.refundMethod,
          cashboxId: input.cashboxId || 'cashbox-main',
          walletId: input.walletId ?? null,
          note: 'تحصيل نقدي من مرتجع مورد',
          metadata: { purchaseId: input.purchaseId },
          createdAt,
          createdBy: input.userId
        });
      }

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'supplier_return.created',
        moduleKey: 'Purchases',
        entityType: 'supplier_return',
        entityId: returnId,
        metadata: { purchaseId: input.purchaseId, returnNo, total },
        createdAt
      });

      return { returnId, returnNo, total, createdAt };
    });
  }
}
