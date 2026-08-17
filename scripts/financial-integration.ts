import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-financial-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { ServiceMachineService } = await import('../app/server/services/service-machine.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { CashManagementService } = await import('../app/server/services/cash-management.service.js');
const { WalletTransferService } = await import('../app/server/services/wallet-transfer.service.js');
const { getAccountingMapSnapshot } = await import('../app/server/services/query/ledger-overview.js');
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
const cashManagementService = new CashManagementService();
const walletTransferService = new WalletTransferService();

const sale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000, discount: 50 }],
  payments: [
    { method: 'cash', amount: 500 },
    { method: 'credit', amount: 450 }
  ],
  idempotencyKey: 'financial-integration-sale'
});
assert(!!sale.saleId, 'sale should be created');

let unsupportedSaleBlocked = false;
try {
  salesService.createSale({
    storeId: 'store-main',
    warehouseId: 'wh-main',
    cashboxId: 'cashbox-main',
    userId: 'user-cashier',
    lines: [{ productId: 'prod-headphones', sku: 'SKU-HEAD-001', name: 'سماعات', qty: 1, price: 100 }],
    payments: [{ method: 'transfer', amount: 100, reference: 'bank-ref' }],
    idempotencyKey: 'financial-integration-unsupported'
  });
} catch (error) {
  unsupportedSaleBlocked = String((error as Error).message ?? '').includes('غير مدعومة');
}
assert(unsupportedSaleBlocked, 'unsupported sale payment should be blocked');

const purchase = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 2, cost: 40 }],
  payments: [
    { method: 'cash', amount: 30, cashboxId: 'cashbox-main' },
    { method: 'credit', amount: 50 }
  ]
});
assert(purchase.status === 'posted', 'purchase should be posted');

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

const machine = serviceMachineService.createMachine({ code: 'SVC-01', name: 'Fawry Services', provider: 'Fawry', allowNegativeBalance: true, actorUserId: 'user-admin' });
const topup = serviceMachineService.recharge({ machineId: machine.id, amount: 200, cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
const serviceSale = serviceMachineService.sellService({ machineId: machine.id, serviceName: 'فاتورة كهرباء', amount: 80, cashCollected: 100, cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
const shortfallSale = serviceMachineService.sellService({ machineId: machine.id, serviceName: 'فاتورة مياه', amount: 160, cashCollected: 120, cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
const settlement = serviceMachineService.settleAgent({ machineId: machine.id, amount: 40, cashboxId: 'cashbox-main', paymentMethod: 'cash', actorUserId: 'user-admin' });
const settlementReversal = serviceMachineService.reverseSettlement({ settlementId: settlement.id, actorUserId: 'user-admin', note: 'إلغاء السداد' });
const shortfallReversal = serviceMachineService.reverseTransaction({ transactionId: shortfallSale.id, actorUserId: 'user-admin', note: 'إلغاء عملية العجز' });
const reversed = serviceMachineService.reverseTransaction({ transactionId: serviceSale.id, actorUserId: 'user-admin', note: 'إلغاء العملية' });
assert(!!topup.id && !!reversed.reverseId && !!shortfallReversal.reverseId && !!settlement.id && !!settlementReversal.reverseId, 'service machine flows should be recorded');

const walletTransfer = walletTransferService.createOperation({
  walletId: 'wallet-vodafone',
  cashboxId: 'cashbox-main',
  direction: 'cash_in',
  amount: 120,
  commissionAmount: 5,
  actorUserId: 'user-admin'
});
const walletTransferReversal = walletTransferService.reverseOperation({
  operationId: walletTransfer.id,
  actorUserId: 'user-admin'
});
assert(!!walletTransfer.id && !!walletTransferReversal.reverseId, 'wallet transfer and reversal should be recorded');

const mainCashboxTransfer = cashManagementService.transferToMainCashbox({
  sourceCashboxId: 'cashbox-main',
  mainCashboxId: 'cashbox-hq',
  amount: 75,
  note: 'توريد يومي',
  userId: 'user-admin'
});
assert(!!mainCashboxTransfer.transferId, 'main cashbox transfer should be recorded');

const serviceMachineLedgerRows = db.prepare(`
  SELECT entity_type as entityType, ref_type as refType, direction, COUNT(*) as count
  FROM financial_ledger_entries
  WHERE entity_type IN ('service_machine_transaction', 'service_machine_settlement')
  GROUP BY entity_type, ref_type, direction
  ORDER BY ref_type, direction
`).all() as Array<{ entityType: string; refType: string; direction: string; count: number }>;
assert(serviceMachineLedgerRows.some((row) => row.refType === 'service_machine_topup' && row.direction === 'out'), 'service machine topup ledger entry missing');
assert(serviceMachineLedgerRows.some((row) => row.refType === 'service_machine_sale' && row.direction === 'in'), 'service machine sale ledger entry missing');
assert(serviceMachineLedgerRows.some((row) => row.refType === 'service_machine_sale' && row.direction === 'out'), 'service machine sale reversal ledger entry missing');
assert(serviceMachineLedgerRows.some((row) => row.refType === 'service_machine_settlement' && row.direction === 'out'), 'service machine settlement ledger entry missing');
assert(serviceMachineLedgerRows.some((row) => row.refType === 'service_machine_settlement' && row.direction === 'in'), 'service machine settlement reversal ledger entry missing');

const accountingMapSnapshot = getAccountingMapSnapshot();
assert(accountingMapSnapshot.unmappedEntryCount === 0, `unmapped accounting entries found: ${JSON.stringify(accountingMapSnapshot.unmappedEntries)}`);

const criticalCorrelationRows = db.prepare(`
  SELECT entity_type as entityType, ref_type as refType, COUNT(*) as count
  FROM financial_ledger_entries
  WHERE entity_type IN (
    'sale_payment',
    'purchase_payment',
    'repair_payment',
    'service_machine_transaction',
    'service_machine_settlement',
    'wallet_transfer',
    'wallet_transfer_reversal',
    'main_cashbox_transfer'
  )
    AND COALESCE(TRIM(correlation_id), '') = ''
  GROUP BY entity_type, ref_type
`).all() as Array<{ entityType: string; refType: string; count: number }>;
assert(criticalCorrelationRows.length === 0, `financial entries missing correlation ids: ${JSON.stringify(criticalCorrelationRows)}`);

const violationCount = (db.prepare(`SELECT COUNT(*) as count FROM financial_integrity_violations`).get() as { count: number }).count;
assert(violationCount === 0, `financial guard violations detected: ${violationCount}`);

const reportsOverview = new QueryService().getReportsOverview();
assert(reportsOverview.consistency.allConsistent, `financial consistency should remain green: ${JSON.stringify(reportsOverview.consistency)}`);

console.log('Financial integration passed.', {
  saleId: sale.saleId,
  purchaseId: purchase.purchaseId,
  repairId: repair.repairId,
  machineId: machine.id,
  topupId: topup.id,
  serviceSaleId: serviceSale.id,
  reverseId: reversed.reverseId,
  settlementId: settlement.id,
  settlementReverseId: settlementReversal.reverseId,
  walletTransferId: walletTransfer.id,
  walletTransferReverseId: walletTransferReversal.reverseId,
  mainCashboxTransferId: mainCashboxTransfer.transferId,
  ledgerEntries: (db.prepare('SELECT COUNT(*) as count FROM financial_ledger_entries').get() as { count: number }).count
});
