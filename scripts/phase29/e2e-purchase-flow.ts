import { assert, assertApprox, assertEqual, assertFinancialConsistency, bootstrapIsolatedEnv, getDb, initCore, openShiftForE2E, printSuccess } from './_helpers.js';

bootstrapIsolatedEnv('daman-phase29-purchase');
await initCore();
await openShiftForE2E();

const { PurchaseService } = await import('../../app/server/services/purchase.service.js');
const { SalesService } = await import('../../app/server/services/sales.service.js');
const db = await getDb();

function supplierBalance() {
  return (db.prepare(`SELECT balance FROM suppliers WHERE id = 'sup-1'`).get() as { balance: number }).balance;
}
function inventoryQty() {
  return (db.prepare(`SELECT qty_on_hand as qty FROM inventory_balances WHERE warehouse_id = 'wh-main' AND product_id = 'prod-headphones'`).get() as { qty: number }).qty;
}
function cashboxBalance() {
  return (db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance FROM cashbox_transactions WHERE cashbox_id = 'cashbox-main'`).get() as { balance: number }).balance;
}
function countRows(sql: string, ...params: Array<string | number | null>) {
  return Number((db.prepare(sql).get(...params) as { count: number } | undefined)?.count ?? 0);
}

const before = {
  supplier: supplierBalance(),
  inventory: inventoryQty(),
  cashbox: cashboxBalance(),
  purchaseAudit: countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'purchase'`),
  purchasePayments: countRows(`SELECT COUNT(*) as count FROM purchase_payments`),
  supplierLedger: countRows(`SELECT COUNT(*) as count FROM supplier_ledgers`)
};
assertApprox(before.supplier, 0, 'supplier balance should start at zero');
assertApprox(before.inventory, 14, 'headphones stock seed mismatch');
assertApprox(before.cashbox, 0, 'cashbox should start at zero');

const fundingSale = new SalesService().createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-cash',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 300 }],
  payments: [{ method: 'cash', amount: 300 }],
  idempotencyKey: 'e2e-purchase-funding-sale'
});
assert(!!fundingSale.saleId, 'funding sale should seed cashbox');
assertApprox(cashboxBalance(), 300, 'cashbox funding sale mismatch');

const purchaseService = new PurchaseService();
const draft = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'draft',
  lines: [{ productId: 'prod-headphones', qty: 2, cost: 50 }],
  payments: [{ method: 'credit', amount: 100 }]
});
assertEqual(draft.status, 'draft', 'purchase should start as draft');
assertEqual(countRows(`SELECT COUNT(*) as count FROM purchase_items WHERE purchase_id = ?`, draft.purchaseId), 1, 'draft purchase items mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM purchase_payments WHERE purchase_id = ?`, draft.purchaseId), 1, 'draft purchase payments mismatch');

purchaseService.updateDraft({
  purchaseId: draft.purchaseId,
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  lines: [{ productId: 'prod-headphones', qty: 3, cost: 60 }],
  payments: [{ method: 'cash', amount: 80, cashboxId: 'cashbox-main' }]
});

const draftRow = db.prepare(`SELECT total, status, paid_cash as paidCash, paid_credit as paidCredit FROM purchases WHERE id = ?`).get(draft.purchaseId) as { total: number; status: string; paidCash: number; paidCredit: number };
assertApprox(draftRow.total, 180, 'updated draft total mismatch');
assertEqual(draftRow.status, 'draft', 'updated purchase must remain draft');
assertApprox(draftRow.paidCash, 80, 'updated draft paid_cash mismatch');
// paid_credit tracks the unpaid residual (total - paid_cash), not only explicit credit payment lines.
assertApprox(draftRow.paidCredit, 100, 'updated draft paid_credit mismatch');
assertApprox(supplierBalance(), 0, 'supplier balance must not move before post');
assertApprox(inventoryQty(), 14, 'inventory must not move before post');
assertEqual(countRows(`SELECT COUNT(*) as count FROM purchase_items WHERE purchase_id = ?`, draft.purchaseId), 1, 'updated draft should keep one item row');
assertEqual(countRows(`SELECT COUNT(*) as count FROM purchase_payments WHERE purchase_id = ?`, draft.purchaseId), 1, 'updated draft should keep one payment row');

const posted = purchaseService.postPurchase({ purchaseId: draft.purchaseId, actorUserId: 'user-admin' });
assert(!!posted.postedAt, 'posted purchase must include postedAt');
assertApprox(supplierBalance(), 100, 'supplier balance mismatch after post');
assertApprox(inventoryQty(), 17, 'inventory mismatch after post');
assertApprox(cashboxBalance(), 220, 'cashbox mismatch after posting purchase');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'purchase' AND entity_id = ? AND action_type = 'purchase.posted'`, draft.purchaseId), 1, 'purchase post audit row missing');

const payment = purchaseService.addPayment({
  purchaseId: draft.purchaseId,
  actorUserId: 'user-admin',
  method: 'cash',
  amount: 100,
  cashboxId: 'cashbox-main',
  referenceCode: 'phase29-purchase-payment'
});
assert(!!payment.paymentId, 'follow-up payment should be recorded');

const finalPurchase = db.prepare(`SELECT status, total, paid_cash as paidCash, paid_credit as paidCredit FROM purchases WHERE id = ?`).get(draft.purchaseId) as { status: string; total: number; paidCash: number; paidCredit: number };
assertEqual(finalPurchase.status, 'posted', 'purchase must remain posted');
assertApprox(finalPurchase.total, 180, 'posted purchase total mismatch');
assertApprox(finalPurchase.paidCash, 180, 'posted purchase cash total mismatch');
assertApprox(finalPurchase.paidCredit, 0, 'posted purchase credit total mismatch');
assertApprox(supplierBalance(), 0, 'supplier balance should be fully settled');
assertApprox(inventoryQty(), 17, 'inventory changed unexpectedly after payment');
assertApprox(cashboxBalance(), 120, 'cashbox mismatch after full purchase settlement');
assertEqual(countRows(`SELECT COUNT(*) as count FROM purchase_payments WHERE purchase_id = ?`, draft.purchaseId), 2, 'purchase payment rows mismatch after follow-up payment');
assertApprox(Number((db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM purchase_payments WHERE purchase_id = ?`).get(draft.purchaseId) as { total: number }).total), 180, 'purchase payments total mismatch');

const supplierLedgerNet = Number((db.prepare(`SELECT COALESCE(SUM(CASE entry_type WHEN 'credit' THEN amount ELSE -amount END), 0) as net FROM supplier_ledgers WHERE supplier_id = 'sup-1'`).get() as { net: number }).net);
assertApprox(supplierLedgerNet, 0, 'supplier ledger should close to zero');
assert(countRows(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type = 'purchase_payment'`) >= 2, 'purchase payment ledger entries should exist for posting and follow-up payment');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'purchase' AND entity_id = ? AND action_type = 'purchase.created'`, draft.purchaseId), 1, 'purchase create audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'purchase' AND entity_id = ? AND action_type = 'purchase.draft_updated'`, draft.purchaseId), 1, 'purchase update audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'purchase' AND entity_id = ? AND action_type = 'purchase.payment_added'`, draft.purchaseId), 1, 'purchase payment audit row missing');

const consistency = await assertFinancialConsistency('purchase flow');

printSuccess('Phase 29 Purchase Flow E2E', {
  fundingSaleId: fundingSale.saleId,
  purchaseId: draft.purchaseId,
  status: finalPurchase.status,
  supplierBalance: supplierBalance(),
  supplierLedgerNet,
  inventoryQty: inventoryQty(),
  cashboxBalance: cashboxBalance(),
  purchasePaymentsAdded: countRows(`SELECT COUNT(*) as count FROM purchase_payments`) - before.purchasePayments,
  mismatchCount: Number(consistency.mismatchCount ?? 0)
});
