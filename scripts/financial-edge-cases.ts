import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-financial-edge-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { ReturnsService } = await import('../app/server/services/returns.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { CustomerService } = await import('../app/server/services/customer.service.js');
const { WalletTransferService } = await import('../app/server/services/wallet-transfer.service.js');
const { ServiceMachineService } = await import('../app/server/services/service-machine.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { DocumentService } = await import('../app/server/services/document.service.js');
const { db } = await import('../app/server/db/database.js');

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function expectThrows(fn: () => unknown, expectedMessage: string, label: string) {
  let thrown = false;
  try {
    fn();
  } catch (error) {
    thrown = String((error as Error).message ?? '').includes(expectedMessage);
  }
  assert(thrown, label);
}

async function expectThrowsAsync(fn: () => Promise<unknown>, expectedMessage: string, label: string) {
  let thrown = false;
  try {
    await fn();
  } catch (error) {
    thrown = String((error as Error).message ?? '').includes(expectedMessage);
  }
  assert(thrown, label);
}

new SystemService().ensureInitialized();
await openScriptShiftForE2E();

const salesService = new SalesService();
const returnsService = new ReturnsService();
const purchaseService = new PurchaseService();
const masterDataService = new MasterDataService();
const customerService = new CustomerService();
const walletTransferService = new WalletTransferService();
const serviceMachineService = new ServiceMachineService();
const queryService = new QueryService();
const documentService = new DocumentService(queryService);

const edgeCustomer = customerService.createCustomer({
  code: 'CUST-EDGE-001',
  name: 'عميل اختبارات الحواف',
  creditLimit: 5000,
  actorUserId: 'user-admin'
});

const creditSale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: edgeCustomer.customerId,
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 300 }],
  payments: [{ method: 'credit', amount: 300 }],
  idempotencyKey: 'financial-edge-credit-sale'
});
assert(!!creditSale.saleId, 'credit sale should be created');

expectThrows(
  () => customerService.addCustomerPayment({ customerId: edgeCustomer.customerId, amount: 350, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-admin' }),
  'يتجاوز المديونية الحالية',
  'customer overpayment must be blocked'
);

const customerPaymentA = customerService.addCustomerPayment({
  customerId: edgeCustomer.customerId,
  amount: 200,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-admin'
});
assert(customerPaymentA.nextBalance === 100, `customer balance should drop to 100, got ${customerPaymentA.nextBalance}`);

const customerPaymentB = customerService.addCustomerPayment({
  customerId: edgeCustomer.customerId,
  amount: 100,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-admin'
});
assert(customerPaymentB.nextBalance === 0, `customer balance should be settled, got ${customerPaymentB.nextBalance}`);

expectThrows(
  () => customerService.addCustomerPayment({ customerId: edgeCustomer.customerId, amount: 1, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-admin' }),
  'ليس عليه رصيد مستحق',
  'customer payment on settled balance must be blocked'
);

const returnSale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-headphones', sku: 'SKU-HEAD-001', name: 'سماعات', qty: 3, price: 100 }],
  payments: [{ method: 'cash', amount: 300 }],
  idempotencyKey: 'financial-edge-return-sale'
});
const returnSaleItem = db.prepare(`SELECT id FROM sale_items WHERE sale_id = ? LIMIT 1`).get(returnSale.saleId) as { id: string } | undefined;
assert(!!returnSaleItem?.id, 'sale item for return test must exist');

const partialReturnA = returnsService.createReturn({
  saleId: returnSale.saleId,
  userId: 'user-admin',
  refundMethod: 'cash',
  cashboxId: 'cashbox-main',
  items: [{ saleItemId: returnSaleItem!.id, qty: 1, refundTotal: 100 }],
  idempotencyKey: 'financial-edge-partial-return-a'
});
const partialReturnB = returnsService.createReturn({
  saleId: returnSale.saleId,
  userId: 'user-admin',
  refundMethod: 'cash',
  cashboxId: 'cashbox-main',
  items: [{ saleItemId: returnSaleItem!.id, qty: 2, refundTotal: 200 }],
  idempotencyKey: 'financial-edge-partial-return-b'
});
assert(partialReturnA.total === 100 && partialReturnB.total === 200, 'partial sale returns totals should be recorded');

expectThrows(
  () => returnsService.createReturn({
    saleId: returnSale.saleId,
    userId: 'user-admin',
    refundMethod: 'cash',
    cashboxId: 'cashbox-main',
    items: [{ saleItemId: returnSaleItem!.id, qty: 1, refundTotal: 100 }],
    idempotencyKey: 'financial-edge-partial-return-over'
  }),
  'كمية المرتجع غير صالحة',
  'sale return must block quantities beyond remaining amount'
);

const saleReturnLedger = db.prepare(`
  SELECT COALESCE(SUM(amount), 0) as total
  FROM financial_ledger_entries
  WHERE entity_type = 'return' AND ref_type = 'return' AND direction = 'out'
`).get() as { total: number };
assert(Number(saleReturnLedger.total) === 300, `sale return ledger should total 300, got ${saleReturnLedger.total}`);

const postedPurchase = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 4, cost: 50 }],
  payments: [{ method: 'cash', amount: 200, cashboxId: 'cashbox-main' }]
});
const purchaseItem = db.prepare(`SELECT id FROM purchase_items WHERE purchase_id = ? LIMIT 1`).get(postedPurchase.purchaseId) as { id: string } | undefined;
assert(!!purchaseItem?.id, 'purchase item for supplier return test must exist');

const supplierReturnA = purchaseService.createSupplierReturn({
  purchaseId: postedPurchase.purchaseId,
  userId: 'user-admin',
  refundMethod: 'cash',
  cashboxId: 'cashbox-main',
  items: [{ purchaseItemId: purchaseItem!.id, qty: 1, refundTotal: 50 }]
});
const supplierReturnB = purchaseService.createSupplierReturn({
  purchaseId: postedPurchase.purchaseId,
  userId: 'user-admin',
  refundMethod: 'cash',
  cashboxId: 'cashbox-main',
  items: [{ purchaseItemId: purchaseItem!.id, qty: 3, refundTotal: 150 }]
});
assert(supplierReturnA.total === 50 && supplierReturnB.total === 150, 'supplier partial returns should be recorded');

expectThrows(
  () => purchaseService.createSupplierReturn({
    purchaseId: postedPurchase.purchaseId,
    userId: 'user-admin',
    refundMethod: 'cash',
    cashboxId: 'cashbox-main',
    items: [{ purchaseItemId: purchaseItem!.id, qty: 1, refundTotal: 50 }]
  }),
  'يتجاوز المتبقي على فاتورة الشراء',
  'supplier return must block value beyond remaining purchase allowance'
);

const supplierReturnLedger = db.prepare(`
  SELECT COALESCE(SUM(amount), 0) as total
  FROM financial_ledger_entries
  WHERE entity_type = 'supplier_return' AND ref_type = 'supplier_return' AND direction = 'in'
`).get() as { total: number };
assert(Number(supplierReturnLedger.total) === 200, `supplier return ledger should total 200, got ${supplierReturnLedger.total}`);

const repair = masterDataService.createRepair({
  customerId: edgeCustomer.customerId,
  deviceName: 'Laptop',
  issueDescription: 'Battery issue',
  estimatedCost: 150,
  depositAmount: 20,
  actorUserId: 'user-cashier'
});
const repairPayment = masterDataService.addRepairPayment({
  repairId: repair.repairId,
  amount: 50,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-cashier'
});
assert(repairPayment.remainingAmount === 80, `repair remaining should be 80, got ${repairPayment.remainingAmount}`);

expectThrows(
  () => masterDataService.addRepairPayment({
    repairId: repair.repairId,
    amount: 90,
    method: 'cash',
    cashboxId: 'cashbox-main',
    actorUserId: 'user-cashier'
  }),
  'أكبر من المتبقي',
  'repair overpayment must be blocked'
);


const lockedWalletId = 'wallet-etisalat';
db.prepare(`UPDATE wallets SET max_transfer_limit = 50, transfer_limit_used = 45, transfer_limit_is_locked = 0 WHERE id = ?`).run(lockedWalletId);
expectThrows(
  () => walletTransferService.createOperation({
    walletId: lockedWalletId,
    cashboxId: 'cashbox-main',
    direction: 'cash_out',
    amount: 10,
    commissionAmount: 1,
    commissionMode: 'added',
    referenceCode: 'EDGE-LIMIT-01',
    actorUserId: 'user-admin'
  }),
  'تم قفلها تلقائيًا',
  'wallet must auto-lock when exceeding limit'
);
const lockedWalletRow = db.prepare(`SELECT transfer_limit_is_locked as isLocked FROM wallets WHERE id = ?`).get(lockedWalletId) as { isLocked: number } | undefined;
assert(Number(lockedWalletRow?.isLocked ?? 0) === 1, 'wallet should be marked locked after limit overflow');
expectThrows(
  () => walletTransferService.unlockWallet({ walletId: lockedWalletId, actorUserId: 'user-cashier', resetUsedAmount: true }),
  'ليس لديك صلاحية',
  'cashier must not unlock locked wallets'
);
const unlockedWallet = walletTransferService.unlockWallet({ walletId: lockedWalletId, actorUserId: 'user-admin', resetUsedAmount: true });
assert(unlockedWallet.transferLimitIsLocked === 0 && unlockedWallet.transferLimitUsed === 0, 'wallet unlock should reset lock and optionally reset used limit');

expectThrows(
  () => walletTransferService.createOperation({
    walletId: 'wallet-vodafone',
    cashboxId: 'cashbox-main',
    direction: 'cash_out',
    amount: 999999,
    commissionAmount: 0,
    commissionMode: 'deducted',
    referenceCode: 'EDGE-WALLET-NO-BALANCE',
    actorUserId: 'user-admin'
  }),
  'لا يكفي',
  'wallet cash-out must fail when wallet balance is insufficient'
);

expectThrows(
  () => walletTransferService.createOperation({
    walletId: 'wallet-vodafone',
    cashboxId: 'cashbox-main',
    direction: 'cash_in',
    amount: 999999,
    commissionAmount: 0,
    commissionMode: 'deducted',
    referenceCode: 'EDGE-WALLET-NO-CASHBOX',
    actorUserId: 'user-admin'
  }),
  'رصيد الخزنة',
  'wallet cash-in must fail when cashbox balance is insufficient'
);

const walletTransfer = walletTransferService.createOperation({
  walletId: 'wallet-vodafone',
  cashboxId: 'cashbox-main',
  direction: 'cash_in',
  amount: 40,
  commissionAmount: 2,
  commissionMode: 'deducted',
  referenceCode: 'EDGE-WALLET-01',
  actorUserId: 'user-admin'
});
const walletOperationRow = db.prepare(`SELECT reference_code as referenceCode, commission_mode as commissionMode FROM wallet_transfer_operations WHERE id = ?`).get(walletTransfer.id) as { referenceCode?: string | null; commissionMode?: string | null } | undefined;
assert(walletOperationRow?.referenceCode === 'EDGE-WALLET-01' && walletOperationRow?.commissionMode === 'deducted', 'wallet operation should store reference code and commission mode');
expectThrows(
  () => walletTransferService.reverseOperation({ operationId: walletTransfer.id, actorUserId: 'user-cashier' }),
  'ليس لديك صلاحية',
  'cashier must not reverse wallet transfers'
);
const walletReversal = walletTransferService.reverseOperation({ operationId: walletTransfer.id, actorUserId: 'user-admin' });
assert(!!walletReversal.reverseId, 'wallet reversal should succeed once');
expectThrows(
  () => walletTransferService.reverseOperation({ operationId: walletTransfer.id, actorUserId: 'user-admin' }),
  'تم عكس العملية بالفعل',
  'wallet reversal must not run twice'
);

const walletOverviewForCashier = queryService.getWalletTransfersOverview('user-cashier');
assert(Array.isArray(walletOverviewForCashier.wallets) && walletOverviewForCashier.wallets.length >= 1, 'cashier should be able to view wallet transfer overview');
await expectThrowsAsync(
  () => documentService.exportWalletTransferSettlementCsv({ from: '2000-01-01', to: '2100-01-01' }, 'user-cashier'),
  'ليس لديك صلاحية',
  'cashier must not export wallet transfer settlement reports'
);
const settlementAll = queryService.getWalletTransferSettlement({ from: '2000-01-01', to: '2100-01-01', walletId: 'wallet-vodafone' }, 'user-admin');
assert(settlementAll.summary.operationCount >= 2, `wallet settlement should include both original and reversal rows, got ${settlementAll.summary.operationCount}`);
assert(settlementAll.summary.effectiveOperationCount >= 1, `wallet settlement should keep effective posted rows, got ${settlementAll.summary.effectiveOperationCount}`);
assert(settlementAll.summary.reversedSourceCount >= 1, `wallet settlement should count reversed source rows, got ${settlementAll.summary.reversedSourceCount}`);
assert(settlementAll.summary.reversalOperationCount >= 1, `wallet settlement should count reversal entries, got ${settlementAll.summary.reversalOperationCount}`);
assert(Number(settlementAll.summary.effectiveNetWalletIn ?? 0) - Number(settlementAll.summary.effectiveNetWalletOut ?? 0) === 0, `wallet settlement net movement should be zero after reversal, got ${JSON.stringify(settlementAll.summary)}`);
assert((settlementAll.effectiveOperations ?? []).every((row) => row.status === 'posted'), 'wallet settlement effective operations should exclude reversed source rows');


expectThrows(
  () => serviceMachineService.createMachine({
    code: 'EDGE-SM-BLOCKED',
    name: 'ماكينة ممنوعة',
    provider: 'Fawry',
    actorUserId: 'user-cashier'
  }),
  'ليس لديك صلاحية',
  'cashier must not define service machines'
);

const serviceMachine = serviceMachineService.createMachine({
  code: 'EDGE-SM-01',
  name: 'ماكينة حواف مالية',
  provider: 'Fawry',
  agentName: 'مندوب الحواف',
  actorUserId: 'user-admin'
});

expectThrows(
  () => serviceMachineService.recharge({
    machineId: serviceMachine.id,
    amount: 999999,
    cashboxId: 'cashbox-main',
    actorUserId: 'user-admin'
  }),
  'رصيد الخزنة',
  'service machine recharge must fail when cashbox balance is insufficient'
);

const loyaltyBefore = (db.prepare(`SELECT COUNT(*) as count FROM loyalty_ledgers`).get() as { count: number }).count;
expectThrows(
  () => serviceMachineService.recharge({
    machineId: serviceMachine.id,
    amount: 20,
    cashboxId: 'cashbox-main',
    actorUserId: 'user-cashier'
  }),
  'ليس لديك صلاحية',
  'cashier must not recharge service machines'
);
serviceMachineService.recharge({
  machineId: serviceMachine.id,
  amount: 120,
  cashboxId: 'cashbox-main',
  referenceCode: 'EDGE-SM-TOPUP',
  actorUserId: 'user-admin'
});
serviceMachineService.sellService({
  machineId: serviceMachine.id,
  serviceName: 'دفع فاتورة مياه',
  amount: 70,
  cashCollected: 82,
  commissionAmount: 12,
  cashboxId: 'cashbox-main',
  customerId: edgeCustomer.customerId,
  referenceCode: 'EDGE-SM-SALE',
  actorUserId: 'user-admin'
});
const cashierServiceSale = serviceMachineService.sellService({
  machineId: serviceMachine.id,
  serviceName: 'شحن موبايل سريع',
  amount: 10,
  cashCollected: 12,
  commissionAmount: 2,
  cashboxId: 'cashbox-main',
  referenceCode: 'EDGE-SM-SALE-CASHIER',
  actorUserId: 'user-cashier'
});
assert(!!cashierServiceSale.id, 'cashier should be able to sell permitted service-machine services');
const loyaltyAfter = (db.prepare(`SELECT COUNT(*) as count FROM loyalty_ledgers`).get() as { count: number }).count;
assert(loyaltyAfter === loyaltyBefore, 'service machine sale must not create loyalty side effects');

expectThrows(
  () => serviceMachineService.settleAgent({
    machineId: serviceMachine.id,
    amount: 10,
    cashboxId: 'cashbox-main',
    paymentMethod: 'wallet',
    actorUserId: 'user-admin'
  }),
  'نقدًا فقط',
  'service machine settlement must reject non-cash payment methods'
);

expectThrows(
  () => serviceMachineService.settleAgent({
    machineId: serviceMachine.id,
    amount: 5,
    cashboxId: 'cashbox-main',
    paymentMethod: 'cash',
    actorUserId: 'user-cashier'
  }),
  'ليس لديك صلاحية',
  'cashier must not settle service machine agents'
);

expectThrows(
  () => serviceMachineService.settleAgent({
    machineId: serviceMachine.id,
    amount: 999999,
    cashboxId: 'cashbox-main',
    paymentMethod: 'cash',
    actorUserId: 'user-admin'
  }),
  'رصيد المندوب الحالي',
  'service machine settlement must reject amounts above agent ledger balance'
);

const agentFundedMachine = serviceMachineService.createMachine({
  code: 'EDGE-SM-AGENT-01',
  name: 'ماكينة عهدة مندوب',
  provider: 'Fawry',
  agentName: 'مندوب العهدة',
  allowNegativeBalance: true,
  actorUserId: 'user-admin'
});
serviceMachineService.recharge({
  machineId: agentFundedMachine.id,
  amount: 100,
  fundingSource: 'agent',
  referenceCode: 'EDGE-SM-AGENT-FUND',
  actorUserId: 'user-admin'
});
let agentMachineRow = db.prepare(`SELECT balance, allow_negative_balance as allowNegativeBalance FROM service_machines WHERE id = ?`).get(agentFundedMachine.id) as { balance: number; allowNegativeBalance: number };
assert(Number(agentMachineRow.balance) === 100 && Number(agentMachineRow.allowNegativeBalance) === 1, 'agent-funded machine should keep positive balance and negative flag');
serviceMachineService.sellService({
  machineId: agentFundedMachine.id,
  serviceName: 'خدمة بسالب',
  amount: 130,
  cashCollected: 130,
  commissionAmount: 0,
  cashboxId: 'cashbox-main',
  referenceCode: 'EDGE-SM-NEGATIVE',
  actorUserId: 'user-admin'
});
agentMachineRow = db.prepare(`SELECT balance, allow_negative_balance as allowNegativeBalance FROM service_machines WHERE id = ?`).get(agentFundedMachine.id) as { balance: number; allowNegativeBalance: number };
assert(Number(agentMachineRow.balance) === -30, `negative-enabled machine should reach -30, got ${agentMachineRow.balance}`);
let agentOverview = queryService.getServiceMachinesOverview('user-admin').machines.find((row) => row.id === agentFundedMachine.id);
assert(Number(agentOverview?.agentLedgerBalance ?? 0) === 130, `agent ledger should be 130 after funding 100 plus negative coverage 30, got ${agentOverview?.agentLedgerBalance}`);
serviceMachineService.settleAgent({
  machineId: agentFundedMachine.id,
  amount: 50,
  cashboxId: 'cashbox-main',
  settlementKind: 'cashbox_payment',
  paymentMethod: 'cash',
  actorUserId: 'user-admin'
});
agentOverview = queryService.getServiceMachinesOverview('user-admin').machines.find((row) => row.id === agentFundedMachine.id);
assert(Number(agentOverview?.agentLedgerBalance ?? 0) === 80, `agent ledger should drop to 80 after cashbox settlement, got ${agentOverview?.agentLedgerBalance}`);
serviceMachineService.recharge({
  machineId: agentFundedMachine.id,
  amount: 40,
  fundingSource: 'agent',
  referenceCode: 'EDGE-SM-AGENT-REFILL',
  actorUserId: 'user-admin'
});
serviceMachineService.settleAgent({
  machineId: agentFundedMachine.id,
  amount: 10,
  settlementKind: 'return_to_agent',
  paymentMethod: 'cash',
  actorUserId: 'user-admin'
});
agentOverview = queryService.getServiceMachinesOverview('user-admin').machines.find((row) => row.id === agentFundedMachine.id);
assert(Number(agentOverview?.balance ?? 0) === 0, `return-to-agent should bring machine balance back to zero, got ${agentOverview?.balance}`);
assert(Number(agentOverview?.agentLedgerBalance ?? 0) === 110, `return-to-agent should reduce agent ledger from 120 to 110, got ${agentOverview?.agentLedgerBalance}`);
serviceMachineService.settleAgent({
  machineId: serviceMachine.id,
  amount: 5,
  cashboxId: 'cashbox-main',
  settlementKind: 'return_to_cashbox',
  paymentMethod: 'cash',
  actorUserId: 'user-admin'
});
const legacyMachineOverview = queryService.getServiceMachinesOverview('user-admin').machines.find((row) => row.id === serviceMachine.id);
assert(Number(legacyMachineOverview?.balance ?? 0) === 35, `return-to-cashbox should reduce legacy machine balance to 35, got ${legacyMachineOverview?.balance}`);

const serviceMachinesOverviewForCashier = queryService.getServiceMachinesOverview('user-cashier');
assert(Array.isArray(serviceMachinesOverviewForCashier.machines) && serviceMachinesOverviewForCashier.machines.length >= 1, 'cashier should be able to view service machines overview');
await expectThrowsAsync(
  () => documentService.exportServiceMachinesReportCsv({ status: 'all' }, 'user-cashier'),
  'ليس لديك صلاحية',
  'cashier must not export service machine reports'
);

const criticalCorrelationRows = db.prepare(`
  SELECT entity_type as entityType, ref_type as refType, COUNT(*) as count
  FROM financial_ledger_entries
  WHERE entity_type IN ('return', 'supplier_return', 'repair_payment', 'customer_payment', 'wallet_transfer', 'wallet_transfer_reversal')
    AND COALESCE(TRIM(correlation_id), '') = ''
  GROUP BY entity_type, ref_type
`).all() as Array<{ entityType: string; refType: string; count: number }>;
assert(criticalCorrelationRows.length === 0, `edge-case ledger rows missing correlation ids: ${JSON.stringify(criticalCorrelationRows)}`);

const violationCount = (db.prepare(`SELECT COUNT(*) as count FROM financial_integrity_violations`).get() as { count: number }).count;
assert(violationCount === 0, `financial guard violations detected in edge cases: ${violationCount}`);

const overview = queryService.getReportsOverview();
assert(overview.consistency.allConsistent, `financial consistency must remain green after edge cases: ${JSON.stringify(overview.consistency)}`);

console.log('Financial edge-case matrix passed.', {
  creditSaleId: creditSale.saleId,
  returnSaleId: returnSale.saleId,
  partialReturnIds: [partialReturnA.returnId, partialReturnB.returnId],
  purchaseId: postedPurchase.purchaseId,
  supplierReturnIds: [supplierReturnA.returnId, supplierReturnB.returnId],
  repairId: repair.repairId,
  walletTransferId: walletTransfer.id,
  walletReverseId: walletReversal.reverseId,
  ledgerEntries: (db.prepare('SELECT COUNT(*) as count FROM financial_ledger_entries').get() as { count: number }).count
});
