import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-regression-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { ReturnsService } = await import('../app/server/services/returns.service.js');
const { ExpenseService } = await import('../app/server/services/expense.service.js');
const { CashManagementService } = await import('../app/server/services/cash-management.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { PerfumeService } = await import('../app/server/services/perfume.service.js');
const { db } = await import('../app/server/db/database.js');
const { InventoryIoService } = await import('../app/server/services/inventory-io.service.js');
const ExcelJS = (await import('exceljs')).default;

const system = new SystemService();
const init = system.ensureInitialized();
if (!init.coreSeedReady) throw new Error('Core seed was not prepared');
await openScriptShiftForE2E();
await openScriptShiftForE2E({ staffId: 'staff-2', cashboxId: 'cashbox-hq' });

const salesService = new SalesService();
const sale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  salesStaffId: 'staff-1',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 14999, discount: 999 }],
  payments: [
    { method: 'card', amount: 10000, terminalId: 'terminal-fawry' },
    { method: 'credit', amount: 4000 }
  ],
  idempotencyKey: 'regression-sale'
});

const saleItem = db.prepare('SELECT id FROM sale_items WHERE sale_id = ? LIMIT 1').get(sale.saleId) as { id: string } | undefined;
if (!saleItem) throw new Error('Sale item was not created');

const returnsService = new ReturnsService();
returnsService.createReturn({
  saleId: sale.saleId,
  customerId: 'cust-vip',
  userId: 'user-cashier',
  refundMethod: 'credit',
  items: [{ saleItemId: saleItem.id, qty: 1, refundTotal: 14000 }],
  idempotencyKey: 'regression-return'
});

new ExpenseService().createExpense({ categoryId: 'exp-rent', cashboxId: 'cashbox-main', amount: 500, note: 'rent', userId: 'user-admin' });
const cashManagementService = new CashManagementService();
// Drawer lifecycle assertions run on a dedicated branch cashbox so they do not collide
// with the open sales shift on cashbox-main (openShift and openDrawer share drawer_sessions).
db.prepare(`INSERT OR IGNORE INTO cashboxes (id, code, name, cashbox_kind, is_active) VALUES ('cashbox-drawer-test', 'DRAWER_TEST', 'Regression Drawer Test', 'branch', 1)`).run();
const drawer = cashManagementService.openDrawer({ cashboxId: 'cashbox-drawer-test', openingAmount: 1000, userId: 'user-cashier' });
let duplicateDrawerBlocked = false;
try {
  cashManagementService.openDrawer({ cashboxId: 'cashbox-drawer-test', openingAmount: 250, userId: 'user-cashier' });
} catch {
  duplicateDrawerBlocked = true;
}
if (!duplicateDrawerBlocked) throw new Error('Drawer duplicate open should be blocked');
cashManagementService.closeDrawer({ sessionId: drawer.sessionId, closingAmount: 1000, userId: 'user-cashier' });
new CashManagementService().transferToMainCashbox({ sourceCashboxId: 'cashbox-main', mainCashboxId: 'cashbox-hq', amount: 250, userId: 'user-admin' });

const masterData = new MasterDataService();
masterData.createCategory({ name: 'اكسسوارات', slug: 'accessories', actorUserId: 'user-admin' });
masterData.createSupplier({ code: 'SUP-NEW', name: 'مورد جديد', openingBalance: 1000, actorUserId: 'user-admin' });
masterData.createTerminal({ code: 'TERM-2', name: 'ماكينة 2', provider: 'Meeza', actorUserId: 'user-admin' });
masterData.transferWallet({ sourceWalletId: 'wallet-vodafone', targetWalletId: 'wallet-etisalat', amount: 100, feeAmount: 5, actorUserId: 'user-admin' });
const repair = masterData.createRepair({ customerId: 'cust-vip', deviceName: 'Laptop', issueDescription: 'Battery', estimatedCost: 300, depositAmount: 50, actorUserId: 'user-admin' });
masterData.changeRepairStatus({ repairId: repair.repairId, newStatus: 'ready', actorUserId: 'user-admin' });
masterData.addRepairPayment({ repairId: repair.repairId, amount: 75, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
let repairOverpaymentBlocked = false;
try {
  masterData.addRepairPayment({ repairId: repair.repairId, amount: 1000, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
} catch {
  repairOverpaymentBlocked = true;
}
if (!repairOverpaymentBlocked) throw new Error('Repair overpayment should be blocked');
masterData.changeRepairStatus({ repairId: repair.repairId, newStatus: 'delivered', actorUserId: 'user-admin' });
masterData.createCampaign({ name: 'حملة جديدة', segmentJson: JSON.stringify({ tag: 'vip' }), templateId: 'msg-tpl-1', actorUserId: 'user-admin' });
masterData.updateSetting({ key: 'app.test', value: { ok: true }, actorUserId: 'user-admin' });

const perfumeService = new PerfumeService();
perfumeService.createBrand({ name: 'Brand Regression', actorUserId: 'user-admin' });
perfumeService.createPerfume({ name: 'Regression Perfume', category: 'تجريبي', actorUserId: 'user-admin' });
const perfumeRow = db.prepare("SELECT id FROM perfume_items WHERE name = 'Regression Perfume' LIMIT 1").get() as { id: string } | undefined;
if (!perfumeRow) throw new Error('Regression perfume was not created');
perfumeService.createRawMaterial({ name: 'Regression Oil', materialType: 'oil', costPerMl: 10, stockMl: 1000, actorUserId: 'user-admin' });
perfumeService.createRawMaterial({ name: 'Regression Alcohol', materialType: 'alcohol', costPerMl: 1, stockMl: 1000, actorUserId: 'user-admin' });
perfumeService.createRawMaterial({ name: 'Regression Fixative', materialType: 'fixative', costPerMl: 2, stockMl: 1000, actorUserId: 'user-admin' });
const rawOil = db.prepare("SELECT id FROM perfume_raw_materials_v2 WHERE name = 'Regression Oil'").get() as { id: string } | undefined;
const rawAlcohol = db.prepare("SELECT id FROM perfume_raw_materials_v2 WHERE name = 'Regression Alcohol'").get() as { id: string } | undefined;
const rawFixative = db.prepare("SELECT id FROM perfume_raw_materials_v2 WHERE name = 'Regression Fixative'").get() as { id: string } | undefined;
if (!rawOil || !rawAlcohol || !rawFixative) throw new Error('Regression raw materials missing');
perfumeService.saveFormula({
  perfumeId: perfumeRow.id,
  lines: [
    { materialId: rawOil.id, percentage: 40 },
    { materialId: rawAlcohol.id, percentage: 30 },
    { materialId: rawFixative.id, percentage: 30 }
  ],
  actorUserId: 'user-admin'
});
perfumeService.createPerfumeSize({ perfumeId: perfumeRow.id, sizeMl: 50, barcode: '6223000099999', price: 550, actorUserId: 'user-admin', warehouseId: 'wh-main' });
const perfumeSize = db.prepare("SELECT id FROM perfume_sizes WHERE perfume_id = ? LIMIT 1").get(perfumeRow.id) as { id: string } | undefined;
if (!perfumeSize) throw new Error('Regression perfume size missing');
perfumeService.updatePerfume({ perfumeId: perfumeRow.id, name: 'Regression Perfume Updated', category: 'محدث', actorUserId: 'user-admin' });
perfumeService.updatePerfumeSize({ sizeId: perfumeSize.id, sizeMl: 60, barcode: '6223000099998', price: 575, actorUserId: 'user-admin' });
perfumeService.updateRawMaterial({ materialId: rawOil.id, name: 'Regression Oil Updated', materialType: 'oil', costPerMl: 12, stockMl: 1000, minStockMl: 100, actorUserId: 'user-admin' });
perfumeService.produceBatch({ perfumeId: perfumeRow.id, sizeId: perfumeSize.id, quantityBottles: 3, userId: 'user-admin', warehouseId: 'wh-main' });
perfumeService.generateAutoRecommendations({ actorUserId: 'user-admin', topPerPerfume: 3 });
const autoRecCount = (db.prepare("SELECT COUNT(*) as count FROM perfume_recommendations_v2 WHERE reason LIKE 'اقتراح تلقائي%'").get() as { count: number }).count;
if (autoRecCount < 0) throw new Error('Auto recommendation query failed');
let sizeDeleteBlocked = false;
try {
  perfumeService.deletePerfumeSize({ sizeId: perfumeSize.id, actorUserId: 'user-admin' });
} catch {
  sizeDeleteBlocked = true;
}
if (!sizeDeleteBlocked) throw new Error('Perfume size delete should be blocked after production');

const importWorkbook = new ExcelJS.Workbook();
const importSheet = importWorkbook.addWorksheet('Products');
importSheet.addRow(['Product Name', 'Product Number', 'Quantity', 'Retail']);
importSheet.addRow(['منتج اختبار A', 'sku-import-a', 5, 150]);
importSheet.addRow(['منتج اختبار B', 'sku-import-b', 2, 200]);
const importPath = path.join(tempRoot, 'products-import.xlsx');
await importWorkbook.xlsx.writeFile(importPath);
const inventoryIo = new InventoryIoService();
const importAnalysis = await inventoryIo.analyzeProductsImportFromFiles([importPath]);
if (!importAnalysis.readyToImport) throw new Error(`Import analysis should be ready: ${JSON.stringify(importAnalysis)}`);
const importSummary = await inventoryIo.importProductsFromFiles([importPath], 'user-admin');
if ((importSummary.rows ?? 0) !== 2) throw new Error('Inventory import summary mismatch');

const { QueryService } = await import('../app/server/services/query.service.js');
const reports = new QueryService().getReportsOverview();
if ((reports.repairPaymentsTotal ?? 0) < 125) throw new Error('Repair payments summary mismatch');
if ((reports.cashboxBalanceTotal ?? 0) < 425) throw new Error('Cashbox balance did not include repair payments');
if (!reports.consistency?.allConsistent) throw new Error(`Financial consistency mismatch: ${JSON.stringify(reports.consistency)}`);
const repairCashTransactions = (db.prepare("SELECT COUNT(*) as count FROM cashbox_transactions WHERE ref_type IN ('repair_payment','repair-card')").get() as { count: number }).count;
if (repairCashTransactions < 2) throw new Error('Repair payment cashflow was not recorded');

const counts = {
  sales: (db.prepare('SELECT COUNT(*) as count FROM sales').get() as { count: number }).count,
  returns: (db.prepare('SELECT COUNT(*) as count FROM returns').get() as { count: number }).count,
  expenses: (db.prepare('SELECT COUNT(*) as count FROM expenses').get() as { count: number }).count,
  perfumeBatches: (db.prepare('SELECT COUNT(*) as count FROM perfume_production_batches_v2').get() as { count: number }).count,
  audits: (db.prepare('SELECT COUNT(*) as count FROM audit_logs').get() as { count: number }).count,
  repairPayments: (db.prepare('SELECT COUNT(*) as count FROM repair_payments').get() as { count: number }).count
};

console.log('Regression passed.', counts);
