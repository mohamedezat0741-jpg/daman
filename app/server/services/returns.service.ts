import { withTransaction, db } from '../db/database.js';
import { CashboxRepository } from '../repositories/cashbox.repository.js';
import { WalletRepository } from '../repositories/wallet.repository.js';
import { InventoryRepository } from '../repositories/inventory.repository.js';
import { AuditService } from './audit.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { PermissionService } from './permission.service.js';
import { BusinessRulesService } from './business-rules.service.js';
import { FinancialPostingService } from './financial-posting.service.js';

export class ReturnsService {
  constructor(
    private readonly auditService = new AuditService(),
    private readonly cashboxRepo = new CashboxRepository(),
    private readonly walletRepo = new WalletRepository(),
    private readonly inventoryRepo = new InventoryRepository(),
    private readonly customerAccountService = new CustomerAccountService(),
    private readonly permissionService = new PermissionService(),
    private readonly businessRulesService = new BusinessRulesService(),
    private readonly financialPostingService = new FinancialPostingService(cashboxRepo, walletRepo)
  ) {}

  createReturn(input: {
    saleId: string;
    customerId?: string;
    userId: string;
    refundMethod: 'cash' | 'wallet' | 'credit';
    walletId?: string;
    cashboxId?: string;
    warehouseId?: string;
    idempotencyKey?: string;
    items: Array<{ saleItemId: string; qty: number; refundTotal: number }>;
  }) {
    this.permissionService.ensure(input.userId, 'Returns', 'create_return', 'ليس لديك صلاحية إنشاء مرتجع');
    if (!input.items.length) throw new Error('المرتجع بدون عناصر خطأ تنفيذي');
    this.businessRulesService.assertCustomerAllowedForReturn(input.customerId);
    return withTransaction(() => {
      // Idempotency (mirrors sales.service.createSale): a missing key is rejected before any mutation, and a
      // replay of an already-used key returns the existing return instead of creating a duplicate refund/restock.
      const idempotencyKey = String(input.idempotencyKey ?? '').trim();
      if (!idempotencyKey) throw new Error('مفتاح أمان المرتجع مفقود. أعد فتح شاشة المرتجعات وحاول مرة أخرى.');
      const existingReturn = db.prepare(
        `SELECT id, return_no as returnNo, total, created_at as createdAt FROM returns WHERE idempotency_key = ? LIMIT 1`
      ).get(idempotencyKey) as { id: string; returnNo: string; total: number; createdAt: string } | undefined;
      if (existingReturn) {
        return {
          returnId: existingReturn.id,
          returnNo: existingReturn.returnNo,
          total: Number(existingReturn.total ?? 0),
          createdAt: existingReturn.createdAt,
          replayed: true as const
        };
      }

      const sale = db.prepare(`SELECT warehouse_id as warehouseId FROM sales WHERE id = ?`).get(input.saleId) as { warehouseId: string } | undefined;
      if (!sale) throw new Error('الفاتورة الأصلية غير موجودة');

      const returnId = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const total = input.items.reduce((sum, item) => sum + item.refundTotal, 0);
      const returnNo = `RET-${Date.now()}`;
      const warehouseId = input.warehouseId ?? sale.warehouseId;

      db.prepare(`
        INSERT INTO returns (id, sale_id, return_no, user_id, customer_id, total, refund_method, created_at, idempotency_key)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(returnId, input.saleId, returnNo, input.userId, input.customerId ?? null, total, input.refundMethod, createdAt, idempotencyKey);

      const itemInsert = db.prepare(`
        INSERT INTO return_items (id, return_id, sale_item_id, qty, refund_total)
        VALUES (?, ?, ?, ?, ?)
      `);

      const saleItemLookup = db.prepare(`SELECT product_id as productId, qty FROM sale_items WHERE id = ?`);
      for (const item of input.items) {
        const saleItem = saleItemLookup.get(item.saleItemId) as { productId: string; qty: number } | undefined;
        if (!saleItem) throw new Error('عنصر الفاتورة غير موجود');
        const alreadyReturned = db.prepare(`SELECT COALESCE(SUM(ri.qty), 0) as qty FROM return_items ri JOIN returns r ON r.id = ri.return_id WHERE ri.sale_item_id = ?`).get(item.saleItemId) as { qty: number };
        const remainingQty = Number(saleItem.qty ?? 0) - Number(alreadyReturned?.qty ?? 0);
        if (item.qty <= 0 || item.qty > remainingQty) throw new Error(`كمية المرتجع غير صالحة. المتبقي القابل للاسترجاع لهذا السطر هو ${remainingQty}`);
        itemInsert.run(crypto.randomUUID(), returnId, item.saleItemId, item.qty, item.refundTotal);
        this.inventoryRepo.moveIn({
          warehouseId,
          productId: saleItem.productId,
          qty: item.qty,
          refType: 'return',
          refId: returnId,
          userId: input.userId,
          createdAt
        });
      }

      if (input.refundMethod !== 'credit') {
        this.financialPostingService.postReturnRefund({
          entityType: 'return',
          entityId: returnId,
          amount: total,
          method: input.refundMethod,
          cashboxId: input.cashboxId ?? 'cashbox-main',
          walletId: input.walletId ?? null,
          note: 'صرف نقدي لمرتجع',
          metadata: { saleId: input.saleId },
          createdAt,
          createdBy: input.userId
        });
      }

      if (input.refundMethod === 'credit') {
        if (!input.customerId) throw new Error('رد الرصيد يحتاج عميلًا محددًا');
        this.customerAccountService.addEntry({
          customerId: input.customerId,
          entryType: 'credit',
          amount: total,
          refType: 'return',
          refId: returnId,
          createdAt,
          createdBy: input.userId
        });
      }

      this.auditService.record({
        actorUserId: input.userId,
        actionType: 'return.created',
        moduleKey: 'Returns',
        entityType: 'return',
        entityId: returnId,
        metadata: { ...input, total, returnNo },
        createdAt
      });
      return { returnId, returnNo, total, createdAt };
    });
  }
}
