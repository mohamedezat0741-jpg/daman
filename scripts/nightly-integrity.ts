import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const strictMode = process.argv.includes('--strict');
const verboseMode = process.argv.includes('--verbose');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-nightly-integrity-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { ServiceMachineService } = await import('../app/server/services/service-machine.service.js');
const { WalletTransferService } = await import('../app/server/services/wallet-transfer.service.js');
const { CashManagementService } = await import('../app/server/services/cash-management.service.js');
const { persistFinancialIntegritySnapshot } = await import('../app/server/services/financial-anomaly.service.js');
const { db } = await import('../app/server/db/database.js');

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

new SystemService().ensureInitialized();
await openScriptShiftForE2E();
await openScriptShiftForE2E({ staffId: 'staff-2', cashboxId: 'cashbox-hq' });

const salesService = new SalesService();
const purchaseService = new PurchaseService();
const masterDataService = new MasterDataService();
const serviceMachineService = new ServiceMachineService();
const walletTransferService = new WalletTransferService();
const cashManagementService = new CashManagementService();

salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000, discount: 50 }],
  payments: [{ method: 'cash', amount: 500 }, { method: 'credit', amount: 450 }],
  idempotencyKey: 'nightly-integrity-sale'
});

purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 2, cost: 40 }],
  payments: [{ method: 'cash', amount: 30, cashboxId: 'cashbox-main' }, { method: 'credit', amount: 50 }]
});

const repair = masterDataService.createRepair({
  customerId: 'cust-vip',
  deviceName: 'Router',
  issueDescription: 'Power issue',
  estimatedCost: 300,
  depositAmount: 50,
  actorUserId: 'user-cashier'
});
masterDataService.changeRepairStatus({ repairId: repair.repairId, newStatus: 'ready', actorUserId: 'user-cashier' });
masterDataService.addRepairPayment({ repairId: repair.repairId, amount: 100, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-cashier' });

const machine = serviceMachineService.createMachine({ code: 'SVC-01', name: 'Fawry Services', provider: 'Fawry', actorUserId: 'user-admin' });
serviceMachineService.recharge({ machineId: machine.id, amount: 200, cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
const serviceSale = serviceMachineService.sellService({ machineId: machine.id, serviceName: 'فاتورة كهرباء', amount: 80, cashCollected: 100, cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
serviceMachineService.reverseTransaction({ transactionId: serviceSale.id, actorUserId: 'user-admin', note: 'إلغاء العملية' });

const walletTransfer = walletTransferService.createOperation({
  walletId: 'wallet-vodafone',
  cashboxId: 'cashbox-main',
  direction: 'cash_in',
  amount: 120,
  commissionAmount: 5,
  actorUserId: 'user-admin'
});
walletTransferService.reverseOperation({ operationId: walletTransfer.id, actorUserId: 'user-admin' });

cashManagementService.transferToMainCashbox({
  sourceCashboxId: 'cashbox-main',
  mainCashboxId: 'cashbox-hq',
  amount: 75,
  note: 'توريد يومي',
  userId: 'user-admin'
});

const { snapshotId, report } = persistFinancialIntegritySnapshot('user-admin');
assert(!!snapshotId, 'snapshot id must be created');

const snapshotRow = db.prepare(`
  SELECT critical_count as criticalCount, warning_count as warningCount, report_json as reportJson
  FROM financial_integrity_snapshots
  WHERE id = ?
`).get(snapshotId) as { criticalCount: number; warningCount: number; reportJson: string } | undefined;

assert(!!snapshotRow, 'nightly integrity snapshot should be stored');
assert(typeof snapshotRow?.reportJson === 'string' && snapshotRow.reportJson.length > 0, 'stored report json should exist');

if (strictMode && report.overview.criticalCount > 0) {
  throw new Error(`nightly integrity strict mode failed: ${JSON.stringify(report.anomalies)}`);
}

console.log('Nightly integrity check completed.', {
  strictMode,
  verboseMode,
  snapshotId,
  criticalCount: report.overview.criticalCount,
  warningCount: report.overview.warningCount,
  metrics: report.metrics
});

if (verboseMode) {
  console.log('Nightly integrity report details:');
  console.log(JSON.stringify(report, null, 2));
}
