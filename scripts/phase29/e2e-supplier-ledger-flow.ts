import { assert, assertApprox, assertEqual, assertFinancialConsistency, bootstrapIsolatedEnv, getDb, initCore, openShiftForE2E, printSuccess } from './_helpers.js';

bootstrapIsolatedEnv('daman-phase29-supplier-ledger');
await initCore();
await openShiftForE2E();

const { PurchaseService } = await import('../../app/server/services/purchase.service.js');
const { SalesService } = await import('../../app/server/services/sales.service.js');
const db = await getDb();

function supplierBalance() {
  return Number((db.prepare(`SELECT balance FROM suppliers WHERE id = 'sup-1'`).get() as { balance: number }).balance ?? 0);
}
function inventoryQty() {
  return Number((db.prepare(`SELECT qty_on_hand as qty FROM inventory_balances WHERE warehouse_id = 'wh-main' AND product_id = 'prod-headphones'`).get() as { qty: number }).qty ?? 0);
}
function cashboxBalance() {
  return Number((db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance FROM cashbox_transactions WHERE cashbox_id = 'cashbox-main'`).get() as { balance: number }).balance ?? 0);
}
function countRows(sql: string, ...params: Array<string | number | null>) {
  return Number((db.prepare(sql).get(...params) as { count: number } | undefined)?.count ?? 0);
}

assertApprox(supplierBalance(), 0, 'supplier balance should start at zero');
assertApprox(cashboxBalance(), 0, 'cashbox should start at zero');
assertApprox(inventoryQty(), 14, 'seed inventory mismatch');

const fundingSale = new SalesService().createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-cash',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 500 }],
  payments: [{ method: 'cash', amount: 500 }],
  idempotencyKey: 'e2e-supplier-ledger-funding-sale'
});
assert(!!fundingSale.saleId, 'funding sale should seed cashbox');
assertApprox(cashboxBalance(), 500, 'cashbox funding mismatch');

const purchaseService = new PurchaseService();
const created = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 4, cost: 50 }],
  // Pay 80 cash up front; the remaining 120 stays as residual supplier payable
  // (paid_credit = total - paid_cash), which the later addPayment settlement draws down.
  payments: [
    { method: 'cash', amount: 80, cashboxId: 'cashbox-main', referenceCode: 'phase29-supplier-cash' }
  ]
});
assert(!!created.purchaseId, 'purchase should be created');
assertApprox(supplierBalance(), 120, 'supplier balance should equal remaining purchase payable');
assertApprox(cashboxBalance(), 420, 'cashbox should drop by upfront purchase payment');
assertApprox(inventoryQty(), 18, 'inventory should increase after posted purchase');
assertEqual(countRows(`SELECT COUNT(*) as count FROM supplier_ledgers WHERE ref_type = 'purchase' AND ref_id = ?`, created.purchaseId), 1, 'purchase ledger row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM supplier_ledgers WHERE ref_type = 'purchase_payment'`), 1, 'initial purchase payment ledger row missing');

let rejectedOverpayment = false;
try {
  purchaseService.addPayment({
    purchaseId: created.purchaseId,
    actorUserId: 'user-admin',
    method: 'cash',
    amount: 121,
    cashboxId: 'cashbox-main',
    referenceCode: 'phase29-overpay-should-fail'
  });
} catch (error) {
  rejectedOverpayment = /يتجاوز/.test(String((error as Error).message));
}
assert(rejectedOverpayment, 'supplier overpayment must be rejected');
assertApprox(supplierBalance(), 120, 'supplier balance must remain unchanged after rejected overpayment');
assertApprox(cashboxBalance(), 420, 'cashbox must remain unchanged after rejected overpayment');

const returnResult = purchaseService.createSupplierReturn({
  purchaseId: created.purchaseId,
  userId: 'user-admin',
  refundMethod: 'cash',
  cashboxId: 'cashbox-main',
  items: [{ purchaseItemId: (db.prepare(`SELECT id FROM purchase_items WHERE purchase_id = ? LIMIT 1`).get(created.purchaseId) as { id: string }).id, qty: 1, refundTotal: 50 }]
});
assert(!!returnResult.returnId, 'supplier return should be created');
assertApprox(supplierBalance(), 70, 'supplier balance should shrink after supplier return');
assertApprox(cashboxBalance(), 470, 'cashbox should increase after supplier return cash refund');
assertApprox(inventoryQty(), 17, 'inventory should decrease after supplier return');
assertEqual(countRows(`SELECT COUNT(*) as count FROM supplier_ledgers WHERE ref_type = 'supplier_return' AND ref_id = ?`, returnResult.returnId), 1, 'supplier return ledger row missing');

const settlement = purchaseService.addPayment({
  purchaseId: created.purchaseId,
  actorUserId: 'user-admin',
  method: 'cash',
  amount: 70,
  cashboxId: 'cashbox-main',
  referenceCode: 'phase29-supplier-final-payment'
});
assert(!!settlement.paymentId, 'final settlement payment should be recorded');
assertApprox(supplierBalance(), 0, 'supplier balance should close to zero after final settlement');
assertApprox(cashboxBalance(), 400, 'cashbox should reflect upfront payment, return refund, and settlement');
assertApprox(inventoryQty(), 17, 'inventory should stay stable after supplier settlement');

const supplierLedgerNet = Number((db.prepare(`SELECT COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE -amount END), 0) as net FROM supplier_ledgers WHERE supplier_id = 'sup-1'`).get() as { net: number }).net ?? 0);
assertApprox(supplierLedgerNet, 0, 'supplier ledger net should close to zero');
assert(countRows(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type IN ('purchase_payment', 'supplier_return')`) >= 3, 'supplier financial postings should exist');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'supplier_return' AND entity_id = ? AND action_type = 'supplier_return.created'`, returnResult.returnId), 1, 'supplier return audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'purchase' AND entity_id = ? AND action_type = 'purchase.payment_added'`, created.purchaseId), 1, 'follow-up purchase payment audit row missing');

const consistency = await assertFinancialConsistency('supplier ledger flow');

printSuccess('Phase 29 Supplier Ledger Flow E2E', {
  purchaseId: created.purchaseId,
  returnId: returnResult.returnId,
  settlementPaymentId: settlement.paymentId,
  supplierBalance: supplierBalance(),
  supplierLedgerNet,
  inventoryQty: inventoryQty(),
  cashboxBalance: cashboxBalance(),
  mismatchCount: Number(consistency.mismatchCount ?? 0)
});
