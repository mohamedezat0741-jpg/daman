import { assert, assertApprox, assertEqual, assertFinancialConsistency, bootstrapIsolatedEnv, getDb, initCore, openShiftForE2E, printSuccess } from './_helpers.js';

bootstrapIsolatedEnv('daman-phase29-service-machine');
await initCore();
await openShiftForE2E();

const { ServiceMachineService } = await import('../../app/server/services/service-machine.service.js');
const { SalesService } = await import('../../app/server/services/sales.service.js');
const db = await getDb();

function cashboxBalance() {
  return (db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance FROM cashbox_transactions WHERE cashbox_id = 'cashbox-main'`).get() as { balance: number }).balance;
}
function machineRow(machineId: string) {
  return db.prepare(`SELECT balance, agent_name as agentName FROM service_machines WHERE id = ?`).get(machineId) as { balance: number; agentName: string | null };
}
function agentLedgerBalance(machineId: string) {
  const txRow = db.prepare(`SELECT COALESCE(SUM(agent_ledger_delta), 0) as balance FROM service_machine_transactions WHERE machine_id = ? AND status = 'posted'`).get(machineId) as { balance: number };
  const settlementRow = db.prepare(`SELECT COALESCE(SUM(agent_ledger_delta), 0) as balance FROM service_machine_settlements WHERE machine_id = ? AND status = 'posted'`).get(machineId) as { balance: number };
  return Number(txRow.balance ?? 0) + Number(settlementRow.balance ?? 0);
}
function countRows(sql: string, ...params: Array<string | number | null>) {
  return Number((db.prepare(sql).get(...params) as { count: number } | undefined)?.count ?? 0);
}

assertApprox(cashboxBalance(), 0, 'cashbox should start at zero');
const fundingSale = new SalesService().createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-cash',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 250 }],
  payments: [{ method: 'cash', amount: 250 }],
  idempotencyKey: 'e2e-service-machine-sale'
});
assert(!!fundingSale.saleId, 'funding sale should seed cashbox');
assertApprox(cashboxBalance(), 250, 'cashbox funding sale mismatch');

const serviceMachineService = new ServiceMachineService();
const machine = serviceMachineService.createMachine({
  code: 'SVC-P29',
  name: 'Phase 29 Machine',
  provider: 'Fawry',
  agentName: 'مندوب المرحلة 29',
  allowNegativeBalance: true,
  actorUserId: 'user-admin'
});

assertApprox(machineRow(machine.id).balance, 0, 'new machine should start at zero balance');
assertApprox(agentLedgerBalance(machine.id), 0, 'new machine agent ledger should start at zero');

const recharge = serviceMachineService.recharge({
  machineId: machine.id,
  amount: 200,
  cashboxId: 'cashbox-main',
  actorUserId: 'user-admin'
});
assert(!!recharge.id, 'recharge id missing');
assertApprox(machineRow(machine.id).balance, 200, 'machine balance mismatch after recharge');
assertApprox(cashboxBalance(), 50, 'cashbox mismatch after recharge');

const sale = serviceMachineService.sellService({
  machineId: machine.id,
  serviceName: 'فاتورة كهرباء',
  amount: 80,
  cashCollected: 100,
  cashboxId: 'cashbox-main',
  actorUserId: 'user-admin'
});
assert(!!sale.id, 'service sale id missing');
assertApprox(machineRow(machine.id).balance, 120, 'machine balance mismatch after sale');
assertApprox(cashboxBalance(), 150, 'cashbox mismatch after sale');
assertApprox(agentLedgerBalance(machine.id), 0, 'agent ledger should stay zero when no shortfall exists');

const settlement = serviceMachineService.settleAgent({
  machineId: machine.id,
  amount: 40,
  cashboxId: 'cashbox-main',
  paymentMethod: 'cash',
  settlementKind: 'return_to_cashbox',
  actorUserId: 'user-admin'
});
assert(!!settlement.id, 'settlement id missing');
assertApprox(machineRow(machine.id).balance, 80, 'machine balance mismatch after settlement');
assertApprox(cashboxBalance(), 190, 'cashbox mismatch after settlement');
assertApprox(agentLedgerBalance(machine.id), 0, 'agent ledger should remain zero after return_to_cashbox settlement');

const settlementReverse = serviceMachineService.reverseSettlement({
  settlementId: settlement.id,
  actorUserId: 'user-admin',
  note: 'Phase 29 reverse settlement'
});
assert(!!settlementReverse.reverseId, 'settlement reverse id missing');
assertApprox(machineRow(machine.id).balance, 120, 'machine balance mismatch after settlement reversal');
assertApprox(cashboxBalance(), 150, 'cashbox mismatch after settlement reversal');

const saleReverse = serviceMachineService.reverseTransaction({
  transactionId: sale.id,
  actorUserId: 'user-admin',
  note: 'Phase 29 reverse service sale'
});
assert(!!saleReverse.reverseId, 'sale reverse id missing');
assertApprox(machineRow(machine.id).balance, 200, 'machine balance mismatch after sale reversal');
assertApprox(cashboxBalance(), 50, 'cashbox mismatch after sale reversal');

const rechargeReverse = serviceMachineService.reverseTransaction({
  transactionId: recharge.id,
  actorUserId: 'user-admin',
  note: 'Phase 29 reverse recharge'
});
assert(!!rechargeReverse.reverseId, 'recharge reverse id missing');
assertApprox(machineRow(machine.id).balance, 0, 'machine balance mismatch after recharge reversal');
assertApprox(cashboxBalance(), 250, 'cashbox mismatch after recharge reversal');
assertApprox(agentLedgerBalance(machine.id), 0, 'agent ledger must finish at zero');

const txRows = db.prepare(`SELECT id, tx_type as txType, status, reversed_from_id as reversedFromId FROM service_machine_transactions WHERE machine_id = ? ORDER BY created_at ASC`).all(machine.id) as Array<{ id: string; txType: string; status: string; reversedFromId: string | null }>;
assertEqual(txRows.length, 4, 'service machine flow should create original and reverse transactions only');
assertEqual(txRows[0]?.status, 'reversed', 'original recharge should be marked reversed');
assertEqual(txRows[1]?.status, 'reversed', 'original sale should be marked reversed');
assertEqual(txRows[2]?.reversedFromId, sale.id, 'sale reversal should reference original sale');
assertEqual(txRows[3]?.reversedFromId, recharge.id, 'recharge reversal should reference original recharge');

const settlementRows = db.prepare(`SELECT id, status, settlement_kind as settlementKind, reversed_from_id as reversedFromId FROM service_machine_settlements WHERE machine_id = ? ORDER BY created_at ASC`).all(machine.id) as Array<{ id: string; status: string; settlementKind: string; reversedFromId: string | null }>;
assertEqual(settlementRows.length, 2, 'service machine settlement row count mismatch');
assertEqual(settlementRows[0]?.status, 'reversed', 'original settlement should be marked reversed');
assertEqual(settlementRows[0]?.settlementKind, 'return_to_cashbox', 'settlement kind mismatch');
assertEqual(settlementRows[1]?.reversedFromId, settlement.id, 'settlement reversal should reference original settlement');

assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'service_machine_transaction' AND action_type = 'service_machine.recharge' AND entity_id = ?`, recharge.id), 1, 'service machine recharge audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'service_machine_transaction' AND action_type = 'service_machine.sale' AND entity_id = ?`, sale.id), 1, 'service machine sale audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'service_machine_settlement' AND action_type = 'service_machine.settlement' AND entity_id = ?`, settlement.id), 1, 'service machine settlement audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'service_machine_transaction' AND action_type = 'service_machine.reversed' AND entity_id IN (?, ?)`, sale.id, recharge.id), 2, 'service machine transaction reversal audit rows missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'service_machine_settlement' AND action_type = 'service_machine.settlement_reversed' AND entity_id = ?`, settlement.id), 1, 'service machine settlement reversal audit row missing');
assert(countRows(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type IN ('service_machine_transaction', 'service_machine_settlement')`) >= 5, 'service machine ledger entries missing');

const consistency = await assertFinancialConsistency('service machine flow');

printSuccess('Phase 29 Service Machine Flow E2E', {
  fundingSaleId: fundingSale.saleId,
  machineId: machine.id,
  cashboxBalance: cashboxBalance(),
  machineBalance: machineRow(machine.id).balance,
  agentLedgerBalance: agentLedgerBalance(machine.id),
  transactionRows: txRows.length,
  settlementRows: settlementRows.length,
  mismatchCount: Number(consistency.mismatchCount ?? 0)
});
