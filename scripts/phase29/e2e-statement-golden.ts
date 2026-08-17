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

bootstrapIsolatedEnv('daman-phase29-statement-golden');
await initCore();
await openShiftForE2E();

const { MasterDataService } = await import('../../app/server/services/master-data.service.js');
const { PurchaseService } = await import('../../app/server/services/purchase.service.js');
const { SalesService } = await import('../../app/server/services/sales.service.js');
const { DocumentService } = await import('../../app/server/services/document.service.js');
const db = await getDb();

function assertIncludes(text: string, needle: string, message: string) {
  assert(text.includes(needle), `${message}. missing="${needle}"`);
}

function assertNotIncludes(text: string, needle: string, message: string) {
  assert(!text.includes(needle), `${message}. found="${needle}"`);
}

function customerBalance() {
  return Number((db.prepare(`SELECT balance FROM customers WHERE id = 'cust-vip'`).get() as { balance: number }).balance ?? 0);
}

function supplierBalance() {
  return Number((db.prepare(`SELECT balance FROM suppliers WHERE id = 'sup-1'`).get() as { balance: number }).balance ?? 0);
}

const salesService = new SalesService();
const masterData = new MasterDataService();
const purchaseService = new PurchaseService();
const documentService = new DocumentService();

// Seed cashbox for supplier-side payment flows.
const fundingSale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-cash',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 500 }],
  payments: [{ method: 'cash', amount: 500 }],
  idempotencyKey: 'e2e-statement-golden-funding-sale',
});
assert(!!fundingSale.saleId, 'funding sale should be created');

// Customer statement: repair deposit before delivery should show credit balance messaging.
const repair = masterData.createRepair({
  customerId: 'cust-vip',
  deviceName: 'Galaxy S24',
  issueDescription: 'Screen replacement',
  estimatedCost: 1000,
  depositAmount: 300,
  actorUserId: 'user-cashier',
});
assert(!!repair.repairId, 'repair should be created for statement golden test');
assertApprox(customerBalance(), -300, 'customer should hold deposit credit before delivery');

const customerBeforeDelivery = documentService.exportCustomerStatement('cust-vip');
assertIncludes(customerBeforeDelivery.title, 'كشف حساب عميل', 'customer statement title should stay arabic');
assertIncludes(customerBeforeDelivery.html, 'للعميل رصيد دائن أو عربون متبقٍ', 'customer statement should explain pre-delivery credit balance');
assertIncludes(customerBeforeDelivery.html, 'عربون صيانة قبل التسليم • دائن', 'customer statement should humanize repair deposit row');
assertIncludes(customerBeforeDelivery.html, 'دفعة مسجلة لحساب أمر صيانة قبل التسليم النهائي', 'customer statement should explain repair payment reference');
assertNotIncludes(customerBeforeDelivery.html, 'repair_payment', 'customer statement must not leak raw repair_payment ref type');
assertNotIncludes(customerBeforeDelivery.html, '>credit<', 'customer statement must not leak raw credit entry type');
assertNotIncludes(customerBeforeDelivery.html, 'payment_repair', 'customer statement must not leak legacy repair payment reference text');

masterData.changeRepairStatus({
  repairId: repair.repairId,
  newStatus: 'delivered',
  actorUserId: 'user-cashier',
});
assertApprox(customerBalance(), 700, 'customer should owe remaining amount after delivery');

masterData.addRepairPayment({
  repairId: repair.repairId,
  amount: 700,
  method: 'cash',
  cashboxId: 'cashbox-main',
  actorUserId: 'user-cashier',
  note: 'Final repair settlement',
});
assertApprox(customerBalance(), 0, 'customer balance should close after final settlement');

const customerAfterSettlement = documentService.exportCustomerStatement('cust-vip');
assertIncludes(customerAfterSettlement.html, 'الحساب متوازن حاليًا', 'customer statement should explain balanced account after settlement');
assertIncludes(customerAfterSettlement.html, 'تحميل تكلفة صيانة عند التسليم • مدين', 'customer statement should humanize repair charge row');
assertIncludes(customerAfterSettlement.html, 'تحميل نهائي لتكلفة أمر الصيانة عند التسليم', 'customer statement should explain repair charge reference');
assertNotIncludes(customerAfterSettlement.html, 'repair_charge', 'customer statement must not leak raw repair_charge ref type');
assertNotIncludes(customerAfterSettlement.html, '>debit<', 'customer statement must not leak raw debit entry type');

// Supplier statement: payable then settlement should use the same humanized contract.
const purchase = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 2, cost: 50 }],
  payments: [
    { method: 'cash', amount: 30, cashboxId: 'cashbox-main', referenceCode: 'statement-golden-cash' },
  ],
});
assert(!!purchase.purchaseId, 'purchase should be created for supplier statement golden test');
assertApprox(supplierBalance(), 70, 'supplier should have remaining payable before settlement');

const supplierOpen = documentService.exportSupplierStatement('sup-1');
assertIncludes(supplierOpen.title, 'كشف حساب مورد', 'supplier statement title should stay arabic');
assertIncludes(supplierOpen.html, 'فاتورة شراء', 'supplier statement should show purchase row in arabic');
assertIncludes(supplierOpen.html, 'سداد مورد', 'supplier statement should show supplier payment row in arabic');
assertNotIncludes(supplierOpen.html, 'purchase_payment', 'supplier statement must not leak raw purchase_payment ref type');
assertNotIncludes(supplierOpen.html, '>credit<', 'supplier statement must not leak raw credit entry type');
assertNotIncludes(supplierOpen.html, '>debit<', 'supplier statement must not leak raw debit entry type');

purchaseService.addPayment({
  purchaseId: purchase.purchaseId,
  actorUserId: 'user-admin',
  method: 'cash',
  amount: 70,
  cashboxId: 'cashbox-main',
  referenceCode: 'statement-golden-settlement',
});
assertApprox(supplierBalance(), 0, 'supplier balance should close after final settlement');

const supplierClosed = documentService.exportSupplierStatement('sup-1');
assertIncludes(supplierClosed.html, 'كشف حساب مورد', 'supplier statement should still render after closing');
assertIncludes(supplierClosed.html, 'الرصيد الحالي', 'supplier statement should keep balance section');
assertNotIncludes(supplierClosed.html, 'purchase_payment', 'closed supplier statement must not leak raw purchase_payment ref type');

const consistency = await assertFinancialConsistency('statement golden flow');

printSuccess('Phase 29 Statement Golden E2E', {
  repairId: repair.repairId,
  purchaseId: purchase.purchaseId,
  customerBalance: customerBalance(),
  supplierBalance: supplierBalance(),
  customerStatementSize: customerAfterSettlement.html.length,
  supplierStatementSize: supplierClosed.html.length,
  mismatchCount: Number(consistency.mismatchCount ?? 0),
});
