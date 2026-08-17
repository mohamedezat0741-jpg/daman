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

bootstrapIsolatedEnv('daman-phase29-adjustments');
await initCore();
await openShiftForE2E();

const { FinancialAdjustmentService } = await import('../../app/server/services/financial-adjustment.service.js');
const { ReconciliationService } = await import('../../app/server/services/reconciliation.service.js');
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

function walletBalance() {
  return Number(
    (
      db.prepare(`
        SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as balance
        FROM wallet_transactions
        WHERE wallet_id = 'wallet-vodafone'
      `).get() as { balance: number }
    ).balance ?? 0,
  );
}

function customerBalance() {
  return Number((db.prepare(`SELECT balance FROM customers WHERE id = 'cust-vip'`).get() as { balance: number }).balance ?? 0);
}

function supplierBalance() {
  return Number((db.prepare(`SELECT balance FROM suppliers WHERE id = 'sup-1'`).get() as { balance: number }).balance ?? 0);
}

function countRows(sql: string, ...params: Array<string | number>) {
  return Number((db.prepare(sql).get(...params) as { count: number } | undefined)?.count ?? 0);
}

const adjustmentService = new FinancialAdjustmentService();
const reconciliationService = new ReconciliationService();

assertApprox(cashboxBalance(), 0, 'cashbox should start at zero');
assertApprox(walletBalance(), 1500, 'wallet seed balance mismatch');
assertApprox(customerBalance(), 0, 'customer should start at zero');
assertApprox(supplierBalance(), 0, 'supplier should start at zero');

const cashAdj = adjustmentService.createTreasuryAdjustment({
  accountType: 'cashbox',
  accountId: 'cashbox-main',
  direction: 'in',
  amount: 200,
  actorUserId: 'user-admin',
  note: 'Opening float correction',
  reasonCode: 'manual_adjustment',
  referenceCode: 'phase29-cash-adjust',
});
assert(!!cashAdj.adjustmentId, 'cashbox adjustment id missing');
assertApprox(cashboxBalance(), 200, 'cashbox balance mismatch after treasury adjustment');

const walletAdj = adjustmentService.createTreasuryAdjustment({
  accountType: 'wallet',
  accountId: 'wallet-vodafone',
  direction: 'out',
  amount: 100,
  actorUserId: 'user-admin',
  note: 'Wallet balancing correction',
  reasonCode: 'manual_adjustment',
  referenceCode: 'phase29-wallet-adjust',
});
assert(!!walletAdj.adjustmentId, 'wallet adjustment id missing');
assertApprox(walletBalance(), 1400, 'wallet balance mismatch after treasury adjustment');

const customerAdjA = adjustmentService.createPartnerAdjustment({
  partnerType: 'customer',
  partnerId: 'cust-vip',
  entryType: 'debit',
  amount: 90,
  actorUserId: 'user-admin',
  note: 'Customer balance increase',
  reasonCode: 'manual_adjustment',
});
assert(!!customerAdjA.adjustmentId, 'customer adjustment A missing');
assertApprox(customerBalance(), 90, 'customer balance mismatch after debit adjustment');

const customerAdjB = adjustmentService.createPartnerAdjustment({
  partnerType: 'customer',
  partnerId: 'cust-vip',
  entryType: 'credit',
  amount: 30,
  actorUserId: 'user-admin',
  note: 'Customer balance decrease',
  reasonCode: 'manual_adjustment',
});
assertApprox(customerBalance(), 60, 'customer balance mismatch after offsetting credit adjustment');

const supplierAdjA = adjustmentService.createPartnerAdjustment({
  partnerType: 'supplier',
  partnerId: 'sup-1',
  entryType: 'credit',
  amount: 60,
  actorUserId: 'user-admin',
  note: 'Supplier payable increase',
  reasonCode: 'manual_adjustment',
});
assert(!!supplierAdjA.adjustmentId, 'supplier adjustment A missing');
assertApprox(supplierBalance(), 60, 'supplier balance mismatch after credit adjustment');

const supplierAdjB = adjustmentService.createPartnerAdjustment({
  partnerType: 'supplier',
  partnerId: 'sup-1',
  entryType: 'debit',
  amount: 10,
  actorUserId: 'user-admin',
  note: 'Supplier payable decrease',
  reasonCode: 'manual_adjustment',
});
assertApprox(supplierBalance(), 50, 'supplier balance mismatch after offsetting debit adjustment');

assertEqual(countRows(`SELECT COUNT(*) as count FROM financial_adjustments`), 6, 'all manual adjustments should be persisted');
assertEqual(countRows(`SELECT COUNT(*) as count FROM customer_ledgers WHERE ref_type = 'partner_balance_adjustment' AND customer_id = 'cust-vip'`), 2, 'customer adjustment ledger rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM supplier_ledgers WHERE ref_type = 'partner_balance_adjustment' AND supplier_id = 'sup-1'`), 2, 'supplier adjustment ledger rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM cashbox_transactions WHERE ref_type = 'financial_adjustment' AND cashbox_id = 'cashbox-main'`), 1, 'cashbox adjustment rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM wallet_transactions WHERE ref_type = 'financial_adjustment' AND wallet_id = 'wallet-vodafone'`), 1, 'wallet adjustment rows mismatch');

assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = 'financial.treasury_adjustment_created'`), 2, 'treasury adjustment audit rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = 'financial.customer_balance_adjustment_created'`), 2, 'customer adjustment audit rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = 'financial.supplier_balance_adjustment_created'`), 2, 'supplier adjustment audit rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM financial_control_actions WHERE action_kind = 'adjustment' AND status = 'executed'`), 6, 'financial control adjustment rows mismatch');

// Corrupt stored balances to verify reconciliation corrects from ledger truth.
db.prepare(`UPDATE customers SET balance = ? WHERE id = 'cust-vip'`).run(999);
db.prepare(`UPDATE suppliers SET balance = ? WHERE id = 'sup-1'`).run(888);
assertApprox(customerBalance(), 999, 'customer balance corruption precondition failed');
assertApprox(supplierBalance(), 888, 'supplier balance corruption precondition failed');

const reconcileAll = reconciliationService.reconcileStoredBalances({
  scope: 'all',
  actorUserId: 'user-admin',
});
assertEqual(reconcileAll.customersUpdated, 1, 'customer reconciliation count mismatch');
assertEqual(reconcileAll.suppliersUpdated, 1, 'supplier reconciliation count mismatch');
assertApprox(customerBalance(), 60, 'customer balance should reconcile back to ledger truth');
assertApprox(supplierBalance(), 50, 'supplier balance should reconcile back to ledger truth');
const expectedTotalDrift = Math.abs(999 - 60) + Math.abs(888 - 50);
assert(
  reconcileAll.totalDifferenceAbs >= expectedTotalDrift,
  'reconciliation should report the full absolute drift repaired'
);

const secondCustomerSync = reconciliationService.executeIssueAction({
  actionType: 'sync_customer_balance',
  referenceId: 'cust-vip',
  actorUserId: 'user-admin',
});
assertEqual(secondCustomerSync.changed, false, 're-running sync on clean customer should be skipped');
assertApprox(secondCustomerSync.after, 60, 'clean customer sync should keep reconciled value');

assertEqual(countRows(`SELECT COUNT(*) as count FROM financial_control_actions WHERE action_kind = 'reconciliation'`), 2, 'reconciliation financial control rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = 'financial.safe_reconciliation_executed'`), 1, 'safe reconciliation audit row mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE action_type = 'financial.issue_reconciliation_action_executed'`), 1, 'issue reconciliation audit row mismatch');
const treasuryAdjustmentLedgerRows = Number((db.prepare(
  `SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type = 'financial_adjustment'`
).get() as { count: number }).count ?? 0);

const partnerAdjustmentLedgerRows =
  countRows(`SELECT COUNT(*) as count FROM customer_ledgers WHERE ref_type = 'partner_balance_adjustment' AND customer_id = 'cust-vip'`) +
  countRows(`SELECT COUNT(*) as count FROM supplier_ledgers WHERE ref_type = 'partner_balance_adjustment' AND supplier_id = 'sup-1'`);

assert(
  treasuryAdjustmentLedgerRows >= 2 && partnerAdjustmentLedgerRows >= 4 && treasuryAdjustmentLedgerRows + partnerAdjustmentLedgerRows >= 6,
  'adjustment ledger rows should be recorded across treasury and partner ledgers'
);

const consistency = await assertFinancialConsistency('adjustment and reconciliation flow');

printSuccess('Phase 29 Adjustment & Reconciliation Flow E2E', {
  cashAdjustmentId: cashAdj.adjustmentId,
  walletAdjustmentId: walletAdj.adjustmentId,
  customerAdjustmentIds: [customerAdjA.adjustmentId, customerAdjB.adjustmentId],
  supplierAdjustmentIds: [supplierAdjA.adjustmentId, supplierAdjB.adjustmentId],
  cashboxBalance: cashboxBalance(),
  walletBalance: walletBalance(),
  customerBalance: customerBalance(),
  supplierBalance: supplierBalance(),
  mismatchCount: Number(consistency.mismatchCount ?? 0),
});
