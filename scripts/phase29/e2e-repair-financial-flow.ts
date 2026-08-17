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

bootstrapIsolatedEnv('daman-phase29-repair');
await initCore();
await openShiftForE2E();

const { MasterDataService } = await import('../../app/server/services/master-data.service.js');
const db = await getDb();

function customerBalance() {
  return (db.prepare(`SELECT balance FROM customers WHERE id = 'cust-vip'`).get() as { balance: number }).balance;
}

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

function ledgerRows(refType?: string, refId?: string) {
  const clauses: string[] = [`customer_id = 'cust-vip'`];
  const params: Array<string> = [];
  if (refType) {
    clauses.push('ref_type = ?');
    params.push(refType);
  }
  if (refId) {
    clauses.push('ref_id = ?');
    params.push(refId);
  }
  return db.prepare(`
    SELECT entry_type as entryType, amount, balance_after as balanceAfter, ref_type as refType, ref_id as refId
    FROM customer_ledgers
    WHERE ${clauses.join(' AND ')}
    ORDER BY created_at ASC
  `).all(...params) as Array<{ entryType: 'debit' | 'credit'; amount: number; balanceAfter: number; refType: string; refId: string }>;
}

function countAudit(actionType: string, entityId?: string) {
  const clauses = ['action_type = ?'];
  const params: Array<string> = [actionType];
  if (entityId) {
    clauses.push('entity_id = ?');
    params.push(entityId);
  }
  return Number((db.prepare(`SELECT COUNT(*) as count FROM audit_logs WHERE ${clauses.join(' AND ')}`).get(...params) as { count: number }).count);
}

assertApprox(customerBalance(), 0, 'customer balance should start at zero');
assertApprox(cashboxBalance(), 0, 'cashbox should start at zero');
assertEqual(ledgerRows().length, 0, 'customer ledger should start empty for isolated env');

const masterData = new MasterDataService();

const repair = masterData.createRepair({
  customerId: 'cust-vip',
  deviceName: 'iPhone 13',
  issueDescription: 'Battery replacement',
  estimatedCost: 1000,
  depositAmount: 300,
  actorUserId: 'user-cashier',
});

assert(!!repair.repairId, 'repair should be created');

const depositRows = ledgerRows('repair_payment', repair.repairId);
assertEqual(depositRows.length, 1, 'initial deposit should create exactly one repair payment ledger row');
assertEqual(depositRows[0].entryType, 'credit', 'initial deposit must reduce customer liability as credit');
assertApprox(Number(depositRows[0].amount), 300, 'initial deposit amount mismatch');
assertApprox(Number(customerBalance()), -300, 'customer should hold a credit balance after deposit before delivery');
assertApprox(cashboxBalance(), 300, 'cashbox should increase by initial deposit');
assertEqual(ledgerRows('repair_charge', repair.repairId).length, 0, 'repair charge must not be posted on creation');

masterData.changeRepairStatus({
  repairId: repair.repairId,
  newStatus: 'ready',
  actorUserId: 'user-cashier',
});
assertEqual(ledgerRows('repair_charge', repair.repairId).length, 0, 'repair charge must not be posted on ready status');
assertApprox(Number(customerBalance()), -300, 'customer balance should stay credit-only before delivery');

masterData.changeRepairStatus({
  repairId: repair.repairId,
  newStatus: 'delivered',
  actorUserId: 'user-cashier',
});

const chargeRows = ledgerRows('repair_charge', repair.repairId);
assertEqual(chargeRows.length, 1, 'repair charge must be posted exactly once on delivery');
assertEqual(chargeRows[0].entryType, 'debit', 'repair charge must increase customer liability as debit');
assertApprox(Number(chargeRows[0].amount), 1000, 'repair charge amount mismatch');
assertApprox(Number(customerBalance()), 700, 'customer balance should equal remaining due after delivery');

masterData.changeRepairStatus({
  repairId: repair.repairId,
  newStatus: 'delivered',
  actorUserId: 'user-cashier',
});
assertEqual(ledgerRows('repair_charge', repair.repairId).length, 1, 'repair charge must not duplicate on repeated delivered status');

const secondPayment = masterData.addRepairPayment({
  repairId: repair.repairId,
  amount: 700,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-cashier',
  note: 'Settlement on delivery',
});
assert(!!secondPayment.paymentId, 'repair settlement payment should be recorded');
assertApprox(Number(customerBalance()), 0, 'customer balance should be cleared after full repair settlement');
assertApprox(cashboxBalance(), 1000, 'cashbox should equal total repair collections');
assertEqual(ledgerRows('repair_payment', repair.repairId).length, 2, 'repair should have deposit and settlement payment rows');
assertEqual(countAudit('repair.charge.posted', repair.repairId), 1, 'repair charge audit should be recorded once');
assertEqual(countAudit('repair.payment.added'), 2, 'repair payment audit should be recorded for both payments');
assert(Number((db.prepare(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type = 'repair_payment'`).get() as { count: number }).count) >= 2, 'repair payment financial postings should exist for both payments');

const consistency = await assertFinancialConsistency('repair financial flow');

printSuccess('Phase 29 Repair Financial Flow E2E', {
  repairId: repair.repairId,
  depositAmount: depositRows[0].amount,
  chargeAmount: chargeRows[0].amount,
  customerBalance: customerBalance(),
  cashboxBalance: cashboxBalance(),
  ledgerRows: ledgerRows(undefined, repair.repairId).length,
  mismatchCount: Number(consistency.mismatchCount ?? 0),
});
