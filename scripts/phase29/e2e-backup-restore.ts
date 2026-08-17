import fs from 'node:fs';
import path from 'node:path';
import {
  assert,
  assertApprox,
  assertEqual,
  assertFinancialConsistency,
  bootstrapIsolatedEnv,
  getDb,
  initCore,
  openShiftForE2E,
  printSuccess
} from './_helpers.js';

const { tempRoot } = bootstrapIsolatedEnv('daman-phase29-backup-restore');
await initCore();
await openShiftForE2E();

const { SalesService } = await import('../../app/server/services/sales.service.js');
const { ProductMediaService } = await import('../../app/server/services/product-media.service.js');
const { SystemService } = await import('../../app/server/services/system.service.js');
const db = await getDb();
const systemService = new SystemService();

function cashboxBalance() {
  return (db.prepare(`SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as balance FROM cashbox_transactions WHERE cashbox_id = 'cashbox-main'`).get() as { balance: number }).balance;
}
function inventoryQty() {
  return (db.prepare(`SELECT qty_on_hand as qty FROM inventory_balances WHERE warehouse_id = 'wh-main' AND product_id = 'prod-phone'`).get() as { qty: number }).qty;
}
function countRows(table: string) {
  return Number((db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get() as { count: number } | undefined)?.count ?? 0);
}
function productMediaRoot() {
  return path.join(process.env.DAMAN_DATA_DIR!, 'product-media');
}
function snapshot(label: string) {
  return {
    label,
    sales: countRows('sales'),
    saleItems: countRows('sale_items'),
    cashboxTransactions: countRows('cashbox_transactions'),
    customerLedger: countRows('customer_ledgers'),
    financialLedgerEntries: countRows('financial_ledger_entries'),
    backups: countRows('backups'),
    productMedia: countRows('product_marketing_assets'),
    productImages: countRows('product_images'),
    cashboxBalance: cashboxBalance(),
    inventoryQty: inventoryQty(),
    mediaFiles: fs.existsSync(productMediaRoot()) ? fs.readdirSync(path.join(productMediaRoot(), 'prod-phone')).length : 0
  };
}

const mediaFixture = path.join(tempRoot, 'fixture-phone.png');
fs.writeFileSync(mediaFixture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9sM2s0sAAAAASUVORK5CYII=', 'base64'));
const mediaAddResult = new ProductMediaService().addProductMedia({
  productId: 'prod-phone',
  assetPaths: [mediaFixture],
  actorUserId: 'user-admin',
  caption: 'Phase 29 backup fixture'
});
assertEqual(mediaAddResult.insertedCount, 1, 'product media fixture should be added');

const fundingSale = new SalesService().createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-cash',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 250 }],
  payments: [{ method: 'cash', amount: 250 }],
  idempotencyKey: 'e2e-backup-before'
});
assert(!!fundingSale.saleId, 'funding sale should exist before backup');

const beforeBackup = snapshot('before-backup');
assertApprox(beforeBackup.cashboxBalance, 250, 'backup fixture cashbox mismatch');
assertApprox(beforeBackup.inventoryQty, 7, 'backup fixture inventory mismatch');
assertApprox(beforeBackup.mediaFiles, 1, 'backup fixture media file count mismatch');
await assertFinancialConsistency('backup fixture before backup');

const createdBackup = systemService.createBackup('user-admin', 'manual');
assert(!!createdBackup.fileName, 'backup should be created');
const builtBundle = await systemService.buildBackupExportBundle(
  (db.prepare(`SELECT id FROM backups WHERE file_name = ?`).get(createdBackup.fileName) as { id: string }).id
);
assert(fs.existsSync(builtBundle.filePath), 'backup bundle should exist');
assert(fs.statSync(builtBundle.filePath).size > 0, 'backup bundle should not be empty');

const imported = await systemService.importBackupFile(builtBundle.filePath, 'user-admin');
assertEqual(imported.sourceKind, 'bundle', 'import should detect bundle source');
assertEqual(imported.mediaIncluded, true, 'imported backup should include media');

const destructiveSale = new SalesService().createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-cash',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 100 }],
  payments: [{ method: 'cash', amount: 100 }],
  idempotencyKey: 'e2e-backup-after-restore'
});
assert(!!destructiveSale.saleId, 'destructive sale should alter live data before restore');
fs.rmSync(productMediaRoot(), { recursive: true, force: true });

const damaged = snapshot('damaged-live-state');
assert(damaged.sales > beforeBackup.sales, 'damaged state must differ in sales count');
assert(damaged.cashboxBalance > beforeBackup.cashboxBalance, 'damaged state must differ in cashbox balance');
assertEqual(damaged.mediaFiles, 0, 'damaged state should have no media files');

const restored = systemService.restoreBackup(imported.importedBackupId, 'user-admin');

// Media restoration is verified below against the pre-backup snapshot (mediaFiles / productMedia)
// and the on-disk media directory, rather than a return flag restoreBackup does not expose.
const afterRestore = snapshot('after-restore');
assertEqual(afterRestore.sales, beforeBackup.sales, 'sales count must match snapshot after restore');
assertEqual(afterRestore.saleItems, beforeBackup.saleItems, 'sale items count must match snapshot after restore');
assertEqual(afterRestore.cashboxTransactions, beforeBackup.cashboxTransactions, 'cashbox transactions count must match snapshot after restore');
assertEqual(afterRestore.customerLedger, beforeBackup.customerLedger, 'customer ledger count must match snapshot after restore');
assertEqual(afterRestore.financialLedgerEntries, beforeBackup.financialLedgerEntries, 'financial ledger count must match snapshot after restore');
assertEqual(afterRestore.productMedia, beforeBackup.productMedia, 'product media rows must match snapshot after restore');
assertEqual(afterRestore.productImages, beforeBackup.productImages, 'product images rows must match snapshot after restore');
assertApprox(afterRestore.cashboxBalance, beforeBackup.cashboxBalance, 'cashbox balance must match snapshot after restore');
assertApprox(afterRestore.inventoryQty, beforeBackup.inventoryQty, 'inventory qty must match snapshot after restore');
assertEqual(afterRestore.mediaFiles, beforeBackup.mediaFiles, 'media file count must match snapshot after restore');
assert(fs.existsSync(path.join(productMediaRoot(), 'prod-phone')), 'product media directory must exist after restore');

const consistency = await assertFinancialConsistency('backup restore flow');
builtBundle.cleanup();

printSuccess('Phase 29 Backup/Restore E2E', {
  backupFileName: createdBackup.fileName,
  importedBackupId: imported.importedBackupId,
  restoredFileName: restored.restoredFileName,
  guardBackupFileName: restored.guardBackup.fileName,
  bundleSize: fs.statSync(path.join(process.env.DAMAN_DATA_DIR!, 'backups', createdBackup.fileName)).size,
  mediaFiles: afterRestore.mediaFiles,
  mismatchCount: Number(consistency.mismatchCount ?? 0)
});
