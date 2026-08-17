import { assert, assertApprox, assertEqual, assertFinancialConsistency, bootstrapIsolatedEnv, getDb, initCore, openShiftForE2E, printSuccess } from './_helpers.js';

bootstrapIsolatedEnv('daman-phase29-wallet');
await initCore();
await openShiftForE2E();

const { WalletTransferService } = await import('../../app/server/services/wallet-transfer.service.js');
const db = await getDb();

function walletBalance() {
  return (db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as balance FROM wallet_transactions WHERE wallet_id = 'wallet-vodafone'`).get() as { balance: number }).balance;
}
function cashboxBalance() {
  return (db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance FROM cashbox_transactions WHERE cashbox_id = 'cashbox-main'`).get() as { balance: number }).balance;
}
function countRows(sql: string, ...params: Array<string | number | null>) {
  return Number((db.prepare(sql).get(...params) as { count: number } | undefined)?.count ?? 0);
}

const before = { wallet: walletBalance(), cashbox: cashboxBalance(), walletTx: countRows(`SELECT COUNT(*) as count FROM wallet_transactions WHERE wallet_id = 'wallet-vodafone'`) };
assertApprox(before.wallet, 1500, 'wallet seed balance mismatch');
assertApprox(before.cashbox, 0, 'cashbox should start at zero');

const walletTransferService = new WalletTransferService();
const op = walletTransferService.createOperation({
  walletId: 'wallet-vodafone',
  cashboxId: 'cashbox-main',
  direction: 'cash_out',
  amount: 120,
  commissionAmount: 5,
  commissionMode: 'deducted',
  actorUserId: 'user-admin',
  referenceCode: 'phase29-wallet-op'
});

const originalOp = db.prepare(`SELECT direction, amount, commission_amount as commissionAmount, net_amount as netAmount, status, reference_code as referenceCode, commission_mode as commissionMode FROM wallet_transfer_operations WHERE id = ?`).get(op.id) as { direction: string; amount: number; commissionAmount: number; netAmount: number; status: string; referenceCode: string | null; commissionMode: string };
assertEqual(originalOp.direction, 'cash_out', 'wallet direction mismatch');
assertApprox(originalOp.amount, 120, 'wallet amount mismatch');
assertApprox(originalOp.commissionAmount, 5, 'wallet commission mismatch');
assertApprox(originalOp.netAmount, 120, 'wallet net amount definition changed unexpectedly');
assertEqual(originalOp.status, 'posted', 'wallet operation should post immediately');
assertEqual(originalOp.commissionMode, 'deducted', 'wallet commission mode mismatch');
assertEqual(originalOp.referenceCode, 'phase29-wallet-op', 'wallet reference code mismatch');
assertApprox(walletBalance(), 1380, 'wallet balance mismatch after transfer');
assertApprox(cashboxBalance(), 120, 'cashbox balance mismatch after transfer');

const reverse = walletTransferService.reverseOperation({
  operationId: op.id,
  actorUserId: 'user-admin',
  note: 'Phase 29 reverse wallet transfer'
});
assert(!!reverse.reverseId, 'wallet reversal id is missing');

assertApprox(walletBalance(), 1500, 'wallet balance mismatch after reversal');
assertApprox(cashboxBalance(), 0, 'cashbox balance mismatch after reversal');

const opRows = db.prepare(`SELECT id, status, direction, reversed_from_id as reversedFromId, amount, net_amount as netAmount FROM wallet_transfer_operations ORDER BY created_at ASC`).all() as Array<{ id: string; status: string; direction: string; reversedFromId: string | null; amount: number; netAmount: number }>;
assertEqual(opRows.length, 2, 'wallet flow should create original operation plus reversal');
assertEqual(opRows[0]?.status, 'reversed', 'original wallet operation should be marked reversed');
assertEqual(opRows[1]?.direction, 'cash_in', 'reversal direction should be cash_in');
assertEqual(opRows[1]?.reversedFromId, op.id, 'reversal row must reference original operation');
assertApprox(opRows[1]?.amount ?? 0, 120, 'reversal amount mismatch');
assertApprox(opRows[1]?.netAmount ?? 0, 120, 'reversal net amount mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM wallet_transactions WHERE wallet_id = 'wallet-vodafone'`), before.walletTx + 2, 'wallet transaction rows mismatch');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'wallet_transfer' AND entity_id = ? AND action_type = 'wallet_transfer.posted'`, op.id), 1, 'wallet post audit row missing');
assertEqual(countRows(`SELECT COUNT(*) as count FROM audit_logs WHERE entity_type = 'wallet_transfer' AND entity_id = ? AND action_type = 'wallet_transfer.reversed'`, op.id), 1, 'wallet reverse audit row missing');
assert(countRows(`SELECT COUNT(*) as count FROM financial_ledger_entries WHERE entity_type IN ('wallet_transfer', 'wallet_transfer_reversal')`) >= 2, 'wallet ledger entries missing');

const consistency = await assertFinancialConsistency('wallet flow');

printSuccess('Phase 29 Wallet Flow E2E', {
  operationId: op.id,
  reverseId: reverse.reverseId,
  walletBalance: walletBalance(),
  cashboxBalance: cashboxBalance(),
  walletTransactionsAdded: countRows(`SELECT COUNT(*) as count FROM wallet_transactions WHERE wallet_id = 'wallet-vodafone'`) - before.walletTx,
  mismatchCount: Number(consistency.mismatchCount ?? 0)
});
