import { assert, assertApprox, assertEqual, assertFinancialConsistency, bootstrapIsolatedEnv, getDb, initCore, openShiftForE2E, printSuccess } from './_helpers.js';

bootstrapIsolatedEnv('daman-phase29-sales');
await initCore();
await openShiftForE2E();

const { SalesService } = await import('../../app/server/services/sales.service.js');
const { ReturnsService } = await import('../../app/server/services/returns.service.js');
const { CustomerService } = await import('../../app/server/services/customer.service.js');
const db = await getDb();

function cashboxBalance() {
  return (db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance FROM cashbox_transactions WHERE cashbox_id = 'cashbox-main'`).get() as { balance: number }).balance;
}
function customerBalance() {
  return (db.prepare(`SELECT balance FROM customers WHERE id = 'cust-vip'`).get() as { balance: number }).balance;
}
function productQty() {
  return (db.prepare(`SELECT qty_on_hand as qty FROM inventory_balances WHERE warehouse_id = 'wh-main' AND product_id = 'prod-phone'`).get() as { qty: number }).qty;
}
function countRows(sql: string, ...params: Array<string | number | null>) {
  return Number((db.prepare(sql).get(...params) as { count: number } | undefined)?.count ?? 0);
}

const before = {
  cashbox: cashboxBalance(),
  customer: customerBalance(),
  inventory: productQty(),
  salePayments: countRows(`SELECT COUNT(*) as count FROM sale_payments`),
  customerLedgerPayments: countRows(`SELECT COUNT(*) as count FROM customer_ledgers WHERE ref_type = 'customer_payment'`),
  returns: countRows(`SELECT COUNT(*) as count FROM returns`),
  returnItems: countRows(`SELECT COUNT(*) as count FROM return_items`),
  saleAudit: countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'sale' AND action_type = 'sale.created'`),
  returnAudit: countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'return' AND action_type = 'return.created'`),
  customerPaymentAudit: countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = 'customer.payment_added'`)
};
assertApprox(before.cashbox, 0, 'cashbox should start at zero');
assertApprox(before.customer, 0, 'customer balance should start at zero');
assertApprox(before.inventory, 8, 'phone stock seed mismatch');

const salesService = new SalesService();
const sale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  salesStaffId: 'staff-1',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000 }],
  payments: [
    { method: 'cash', amount: 400 },
    { method: 'credit', amount: 600 }
  ],
  idempotencyKey: 'e2e-sales-flow-sale'
});

const saleItem = db.prepare(`SELECT id FROM sale_items WHERE sale_id = ? LIMIT 1`).get(sale.saleId) as { id: string } | undefined;
assert(saleItem, 'sale item was not created');
assertApprox(cashboxBalance(), 400, 'cashbox mismatch after sale');
assertApprox(customerBalance(), 600, 'customer balance mismatch after sale');
assertApprox(productQty(), 7, 'inventory mismatch after sale');
assertEqual(countRows(`SELECT COUNT(*) as count FROM sale_payments WHERE sale_id = ?`, sale.saleId), 2, 'sale payment rows mismatch');
assertApprox(Number((db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM sale_payments WHERE sale_id = ?`).get(sale.saleId) as { total: number }).total), 1000, 'sale payment total mismatch');

const settlement = new CustomerService().addCustomerPayment({
  customerId: 'cust-vip',
  amount: 600,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-cashier',
  note: 'Phase 29 settlement'
});
assert(!!settlement.paymentId, 'customer settlement id missing');
assertApprox(cashboxBalance(), 1000, 'cashbox mismatch after customer settlement');
assertApprox(customerBalance(), 0, 'customer balance should be cleared after settlement');
assertEqual(countRows(`SELECT COUNT(*) as count FROM customer_ledgers WHERE ref_type = 'customer_payment' AND ref_id = ?`, settlement.paymentId), 1, 'customer payment ledger row missing');

const createdReturn = new ReturnsService().createReturn({
  saleId: sale.saleId,
  customerId: 'cust-vip',
  userId: 'user-cashier',
  refundMethod: 'cash',
  cashboxId: 'cashbox-main',
  items: [{ saleItemId: saleItem.id, qty: 1, refundTotal: 1000 }],
  idempotencyKey: 'e2e-sales-flow-return'
});
assert(!!createdReturn.returnId, 'return id missing');

assertApprox(cashboxBalance(), 0, 'cashbox mismatch after return');
assertApprox(customerBalance(), 0, 'customer balance mismatch after return');
assertApprox(productQty(), 8, 'inventory mismatch after return');
assertEqual(countRows(`SELECT COUNT(*) as count FROM returns WHERE id = ?`, createdReturn.returnId), 1, 'sales return row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM return_items WHERE return_id = ?`, createdReturn.returnId), 1, 'sales return item row missing');

assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'sale' AND entity_id = ? AND action_type = 'sale.created'`, sale.saleId), 1, 'sale audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'return' AND entity_id = ? AND action_type = 'return.created'`, createdReturn.returnId), 1, 'return audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'customer' AND entity_id = 'cust-vip' AND action_type = 'customer.payment_added'`), before.customerPaymentAudit + 1, 'customer payment audit row mismatch');
assert(countRows(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type IN ('sale_payment', 'customer_payment', 'return')`) >= 3, 'sales flow ledger coverage is missing');

const consistency = await assertFinancialConsistency('sales flow');

printSuccess('Phase 29 Sales Flow E2E', {
  saleId: sale.saleId,
  returnId: createdReturn.returnId,
  customerPaymentId: settlement.paymentId,
  cashbox: cashboxBalance(),
  customerBalance: customerBalance(),
  inventoryQty: productQty(),
  salePaymentsAdded: countRows(`SELECT COUNT(*) as count FROM sale_payments`) - before.salePayments,
  customerPaymentLedgersAdded: countRows(`SELECT COUNT(*) as count FROM customer_ledgers WHERE ref_type = 'customer_payment'`) - before.customerLedgerPayments,
  returnsAdded: countRows(`SELECT COUNT(*) as count FROM returns`) - before.returns,
  mismatchCount: Number(consistency.mismatchCount ?? 0)
});
