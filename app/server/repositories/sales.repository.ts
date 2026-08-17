import crypto from 'node:crypto';
import { BaseRepository } from './base.repository.js';
import { CreateSaleInput } from '../../shared/types/domain.js';

export class SalesRepository extends BaseRepository {
  insertSale(record: {
    id: string;
    invoiceNo: string;
    storeId: string;
    warehouseId: string;
    customerId?: string;
    userId: string;
    subtotal: number;
    discountTotal: number;
    taxTotal: number;
    total: number;
    notes?: string;
    staffId?: string | null;
    idempotencyKey?: string | null;
    marketingCouponId?: string | null;
    marketingCouponCode?: string | null;
    createdAt: string;
  }) {
    this.db.prepare(`
      INSERT INTO sales (
        id, invoice_no, store_id, warehouse_id, customer_id, user_id,
        subtotal, discount_total, tax_total, total, notes, staff_id, idempotency_key,
        marketing_coupon_id, marketing_coupon_code, created_at
      ) VALUES (@id, @invoiceNo, @storeId, @warehouseId, @customerId, @userId,
        @subtotal, @discountTotal, @taxTotal, @total, @notes, @staffId, @idempotencyKey,
        @marketingCouponId, @marketingCouponCode, @createdAt)
    `).run({
      ...record,
      customerId: record.customerId ?? null,
      notes: record.notes ?? null,
      staffId: record.staffId ?? null,
      idempotencyKey: record.idempotencyKey ?? null,
      marketingCouponId: record.marketingCouponId ?? null,
      marketingCouponCode: record.marketingCouponCode ?? null
    });
  }

  findByIdempotencyKey(idempotencyKey: string) {
    return this.db.prepare(`
      SELECT id, invoice_no as invoiceNo, total, created_at as createdAt
      FROM sales
      WHERE idempotency_key = ?
      LIMIT 1
    `).get(idempotencyKey) as { id: string; invoiceNo: string; total: number; createdAt: string } | undefined;
  }

  insertItems(saleId: string, lines: CreateSaleInput['lines']) {
    const stmt = this.db.prepare(`
      INSERT INTO sale_items (
        id, sale_id, product_id, sku_snapshot, name_snapshot, qty, price, discount_total, line_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of lines) {
      stmt.run(
        crypto.randomUUID(),
        saleId,
        line.productId,
        line.sku ?? null,
        line.name ?? null,
        line.qty,
        line.price,
        line.discount ?? 0,
        line.qty * line.price - (line.discount ?? 0)
      );
    }
  }

  insertPayments(saleId: string, payments: CreateSaleInput['payments']) {
    const stmt = this.db.prepare(`
      INSERT INTO sale_payments (id, sale_id, method, amount, wallet_id, terminal_id, reference_code)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    return payments.map((payment) => {
      const id = crypto.randomUUID();
      stmt.run(
        id,
        saleId,
        payment.method,
        payment.amount,
        payment.walletId ?? null,
        payment.terminalId ?? null,
        payment.reference ?? null
      );
      return {
        id,
        method: payment.method,
        amount: payment.amount,
        walletId: payment.walletId ?? null,
        terminalId: payment.terminalId ?? null,
        reference: payment.reference ?? null
      };
    });
  }
}
