import {
  assert,
  assertApprox,
  assertEqual,
  assertFinancialConsistency,
  bootstrapIsolatedEnv,
  getDb,
  initCore,
  openShiftForE2E,
  printSuccess,
} from './_helpers.js';

bootstrapIsolatedEnv('daman-phase29-customer-ledger');
await initCore();
await openShiftForE2E();

const { SalesService } = await import('../../app/server/services/sales.service.js');
const { CustomerService } = await import('../../app/server/services/customer.service.js');
const { ReturnsService } = await import('../../app/server/services/returns.service.js');
const db = await getDb();

function cashboxBalance() {
  return Number(
    (
      db.prepare(`
        SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance
        FROM cashbox_transactions
        WHERE cashbox_id = 'cashbox-main'
      `).get() as { balance: number }
    ).balance ?? 0,
  );
}

function customerBalance() {
  return Number((db.prepare(`SELECT balance FROM customers WHERE id = 'cust-vip'`).get() as { balance: number }).balance ?? 0);
}

function ledgerRows(refType?: string) {
  const params: Array<string> = ['cust-vip'];
  let where = 'customer_id = ?';
  if (refType) {
    where += ' AND ref_type = ?';
    params.push(refType);
  }
  return db.prepare(`
    SELECT id, entry_type as entryType, amount, balance_after as balanceAfter, ref_type as refType, ref_id as refId
    FROM customer_ledgers
    WHERE ${where}
    ORDER BY created_at ASC, rowid ASC
  `).all(...params) as Array<{ id: string; entryType: 'debit' | 'credit'; amount: number; balanceAfter: number; refType: string; refId: string }>;
}

function countAudit(actionType: string) {
  return Number((db.prepare(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = ?`).get(actionType) as { count: number }).count ?? 0);
}

function assertThrows(fn: () => unknown, expectedMessagePart: string, message: string) {
  let threw = false;
  try {
    fn();
  } catch (error) {
    threw = true;
    const text = error instanceof Error ? error.message : String(error);
    assert(text.includes(expectedMessagePart), `${message}. expected error to include "${expectedMessagePart}" but got "${text}"`);
  }
  assert(threw, `${message}. expected function to throw`);
}

assertApprox(customerBalance(), 0, 'customer balance should start at zero');
assertApprox(cashboxBalance(), 0, 'cashbox should start at zero');
assertEqual(ledgerRows().length, 0, 'customer ledger should start empty');

const salesService = new SalesService();
const customerService = new CustomerService();
const returnsService = new ReturnsService();

const sale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  salesStaffId: 'staff-1',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000 }],
  payments: [{ method: 'credit', amount: 1000 }],
  idempotencyKey: 'e2e-customer-ledger-sale',
});
assert(!!sale.saleId, 'credit sale should be created');

const saleRows = ledgerRows('sale');
assertEqual(saleRows.length, 1, 'credit sale should add one customer ledger sale row');
assertEqual(saleRows[0].entryType, 'debit', 'credit sale must increase customer liability as debit');
assertApprox(Number(saleRows[0].amount), 1000, 'credit sale ledger amount mismatch');
assertApprox(Number(saleRows[0].balanceAfter), 1000, 'customer balance after credit sale mismatch');
assertApprox(customerBalance(), 1000, 'customer balance should equal full credit sale amount');
assertApprox(cashboxBalance(), 0, 'cashbox must stay zero for full credit sale');

const paymentA = customerService.addCustomerPayment({
  customerId: 'cust-vip',
  amount: 400,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-cashier',
  note: 'Partial settlement A',
});
assert(!!paymentA.paymentId, 'customer payment A should be created');

const paymentRows = ledgerRows('customer_payment');
assertEqual(paymentRows.length, 1, 'partial settlement should add one payment ledger row');
assertEqual(paymentRows[0].entryType, 'credit', 'customer payment must reduce customer liability as credit');
assertApprox(Number(paymentRows[0].amount), 400, 'partial settlement amount mismatch');
assertApprox(Number(paymentRows[0].balanceAfter), 600, 'customer balance after partial settlement mismatch');
assertApprox(customerBalance(), 600, 'customer balance should drop to remaining due after partial settlement');
assertApprox(cashboxBalance(), 400, 'cashbox should increase by collected customer payment');

assertThrows(
  () => customerService.addCustomerPayment({
    customerId: 'cust-vip',
    amount: 700,
    method: 'cash',
    cashboxId: 'cashbox-main',
    actorUserId: 'user-cashier',
    note: 'Invalid overpayment',
  }),
  'يتجاوز',
  'customer overpayment must be blocked',
);
assertApprox(customerBalance(), 600, 'blocked overpayment must not change customer balance');
assertApprox(cashboxBalance(), 400, 'blocked overpayment must not change cashbox');

const saleItem = db.prepare(`SELECT id FROM sale_items WHERE sale_id = ? LIMIT 1`).get(sale.saleId) as { id: string } | undefined;
assert(!!saleItem?.id, 'sale item should exist for customer credit return');

const creditReturn = returnsService.createReturn({
  saleId: sale.saleId,
  customerId: 'cust-vip',
  userId: 'user-cashier',
  refundMethod: 'credit',
  items: [{ saleItemId: saleItem!.id, qty: 1, refundTotal: 200 }],
  idempotencyKey: 'e2e-customer-ledger-return',
});
assert(!!creditReturn.returnId, 'credit return should be created');

const returnRows = ledgerRows('return');
assertEqual(returnRows.length, 1, 'customer credit return should add one return ledger row');
assertEqual(returnRows[0].entryType, 'credit', 'customer credit return must reduce customer liability as credit');
assertApprox(Number(returnRows[0].amount), 200, 'credit return amount mismatch');
assertApprox(Number(returnRows[0].balanceAfter), 400, 'customer balance after credit return mismatch');
assertApprox(customerBalance(), 400, 'customer balance should drop after credit return');
assertApprox(cashboxBalance(), 400, 'cashbox should stay unchanged after customer-credit return');

const paymentB = customerService.addCustomerPayment({
  customerId: 'cust-vip',
  amount: 400,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-cashier',
  note: 'Final settlement',
});
assert(!!paymentB.paymentId, 'customer payment B should be created');
assertApprox(customerBalance(), 0, 'customer balance should return to zero after final settlement');
assertApprox(cashboxBalance(), 800, 'cashbox should equal all collected customer payments');
assertEqual(ledgerRows('customer_payment').length, 2, 'there should be exactly two customer payment rows');

assertEqual(countAudit('customer.payment_added'), 2, 'customer payment audit rows mismatch');
assertEqual(countAudit('return.created'), 1, 'return audit rows mismatch');
assert(Number((db.prepare(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type = 'customer_payment'`).get() as { count: number }).count) >= 2, 'financial ledger should include customer payments only; customer-credit returns must stay out of cash financial ledger');

const consistency = await assertFinancialConsistency('customer ledger flow');

printSuccess('Phase 29 Customer Ledger Flow E2E', {
  saleId: sale.saleId,
  paymentIds: [paymentA.paymentId, paymentB.paymentId],
  returnId: creditReturn.returnId,
  customerBalance: customerBalance(),
  cashboxBalance: cashboxBalance(),
  saleLedgerRows: saleRows.length,
  paymentLedgerRows: ledgerRows('customer_payment').length,
  returnLedgerRows: returnRows.length,
  mismatchCount: Number(consistency.mismatchCount ?? 0),
});
