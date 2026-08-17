import { db } from '../../db/database.js';

export function getSaleMessagePayload(saleId: string) {
  const sale = db.prepare(`
    SELECT s.id, s.invoice_no as invoiceNo, s.created_at as createdAt, s.total,
           COALESCE(c.name, 'عميل نقدي') as customerName,
           COALESCE(c.whatsapp, c.phone, '') as customerPhone
    FROM sales s
    LEFT JOIN customers c ON c.id = s.customer_id
    WHERE s.id = ?
  `).get(saleId) as { id: string; invoiceNo: string; createdAt: string; total: number; customerName: string; customerPhone: string } | undefined;

  if (!sale) throw new Error('الفاتورة غير موجودة');
  if (!sale.customerPhone) throw new Error('لا يوجد رقم واتساب أو هاتف لهذا العميل');

  const items = db.prepare(`
    SELECT name_snapshot as name, qty, price, line_total as lineTotal
    FROM sale_items
    WHERE sale_id = ?
    ORDER BY rowid ASC
  `).all(saleId) as Array<{ name: string; qty: number; price: number; lineTotal: number }>;

  const lines = [
    `فاتورة رقم: ${sale.invoiceNo}`,
    `العميل: ${sale.customerName}`,
    `التاريخ: ${new Date(sale.createdAt).toLocaleString('ar-EG')}`,
    '',
    'الأصناف:'
  ];

  for (const item of items) {
    lines.push(`- ${item.name} | ${item.qty} × ${item.price.toFixed(2)} = ${item.lineTotal.toFixed(2)} ج.م`);
  }

  lines.push('', `الإجمالي: ${sale.total.toFixed(2)} ج.م`, 'شكرًا لتعاملكم معنا.');

  return {
    phone: sale.customerPhone,
    message: lines.join('\n'),
    entityId: sale.id,
    recipientName: sale.customerName
  };
}

export function getCustomerStatementPayload(customerId: string) {
  const customer = db.prepare(`
    SELECT id, name, COALESCE(whatsapp, phone, '') as phone, balance
    FROM customers WHERE id = ?
  `).get(customerId) as { id: string; name: string; phone: string; balance: number } | undefined;

  if (!customer) throw new Error('العميل غير موجود');
  if (!customer.phone) throw new Error('لا يوجد رقم واتساب أو هاتف لهذا العميل');

  const ledger = db.prepare(`
    SELECT entry_type as entryType, amount, balance_after as balanceAfter, ref_type as refType, created_at as createdAt
    FROM customer_ledgers
    WHERE customer_id = ?
    ORDER BY created_at DESC
    LIMIT 10
  `).all(customerId) as Array<{ entryType: string; amount: number; balanceAfter: number; refType: string; createdAt: string }>;

  const lines = [
    `كشف حساب العميل: ${customer.name}`,
    `الرصيد الحالي: ${customer.balance.toFixed(2)} ج.م`,
    '',
    'آخر الحركات:'
  ];

  if (!ledger.length) {
    lines.push('- لا توجد حركات مسجلة');
  } else {
    for (const row of ledger) {
      lines.push(`- ${new Date(row.createdAt).toLocaleDateString('ar-EG')} | ${row.refType} | ${row.entryType} | ${row.amount.toFixed(2)} | الرصيد ${row.balanceAfter.toFixed(2)}`);
    }
  }

  return {
    phone: customer.phone,
    message: lines.join('\n'),
    entityId: customer.id,
    recipientName: customer.name
  };
}

export function getSupplierStatementPayload(supplierId: string) {
  const supplier = db.prepare(`
    SELECT id, name, COALESCE(whatsapp, phone, '') as phone, balance
    FROM suppliers WHERE id = ?
  `).get(supplierId) as { id: string; name: string; phone: string; balance: number } | undefined;

  if (!supplier) throw new Error('المورد غير موجود');
  if (!supplier.phone) throw new Error('لا يوجد واتساب أو هاتف لهذا المورد');

  const ledger = db.prepare(`
    SELECT entry_type as entryType, amount, balance_after as balanceAfter, ref_type as refType, created_at as createdAt
    FROM supplier_ledgers
    WHERE supplier_id = ?
    ORDER BY created_at DESC
    LIMIT 10
  `).all(supplierId) as Array<{ entryType: string; amount: number; balanceAfter: number; refType: string; createdAt: string }>;

  const lines = [
    `كشف حساب المورد: ${supplier.name}`,
    `الرصيد الحالي: ${Number(supplier.balance || 0).toFixed(2)} ج.م`,
    '',
    'آخر الحركات:'
  ];

  if (!ledger.length) {
    lines.push('- لا توجد حركات مسجلة');
  } else {
    for (const row of ledger) {
      lines.push(`- ${new Date(row.createdAt).toLocaleDateString('ar-EG')} | ${row.refType} | ${row.entryType} | ${Number(row.amount || 0).toFixed(2)} | الرصيد ${Number(row.balanceAfter || 0).toFixed(2)}`);
    }
  }

  return {
    phone: supplier.phone,
    message: lines.join('\n'),
    entityId: supplier.id,
    recipientName: supplier.name
  };
}

export function getSupplierMessagePayload(supplierId: string, message: string) {
  const supplier = db.prepare(`
    SELECT id, name, COALESCE(whatsapp, phone, '') as phone
    FROM suppliers WHERE id = ?
  `).get(supplierId) as { id: string; name: string; phone: string } | undefined;

  if (!supplier) throw new Error('المورد غير موجود');
  if (!supplier.phone) throw new Error('لا يوجد واتساب أو هاتف لهذا المورد');

  return { phone: supplier.phone, message, entityId: supplier.id, recipientName: supplier.name };
}

export function getCustomerMessagePayload(customerId: string, message: string) {
  const customer = db.prepare(`
    SELECT id, name, COALESCE(whatsapp, phone, '') as phone
    FROM customers WHERE id = ?
  `).get(customerId) as { id: string; name: string; phone: string } | undefined;

  if (!customer) throw new Error('العميل غير موجود');
  if (!customer.phone) throw new Error('لا يوجد رقم واتساب أو هاتف لهذا العميل');

  return { phone: customer.phone, message, entityId: customer.id, recipientName: customer.name };
}
