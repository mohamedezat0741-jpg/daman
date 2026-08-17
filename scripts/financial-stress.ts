import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-financial-stress-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const salesCount = clampArg('--sales', 150);
const purchasesCount = clampArg('--purchases', 70);
const repairsCount = clampArg('--repairs', 60);
const returnsCount = clampArg('--returns', 25);
const walletTransfersCount = clampArg('--wallet-transfers', 40);
const mainTransfersCount = clampArg('--main-transfers', 20);
const strictMode = process.argv.includes('--strict');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');
const { ReturnsService } = await import('../app/server/services/returns.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { WalletTransferService } = await import('../app/server/services/wallet-transfer.service.js');
const { CashManagementService } = await import('../app/server/services/cash-management.service.js');
const { persistFinancialIntegritySnapshot } = await import('../app/server/services/financial-anomaly.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { db } = await import('../app/server/db/database.js');

function clampArg(flag: string, fallback: number) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1] ?? fallback);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.floor(value);
}

function measure<T>(bucket: Record<string, number>, key: string, fn: () => T): T {
  const start = performance.now();
  const result = fn();
  bucket[key] = Number((bucket[key] ?? 0) + (performance.now() - start));
  return result;
}

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

new SystemService().ensureInitialized();
await openScriptShiftForE2E();
await openScriptShiftForE2E({ staffId: 'staff-2', cashboxId: 'cashbox-hq' });

const salesService = new SalesService();
const purchaseService = new PurchaseService();
const returnsService = new ReturnsService();
const masterDataService = new MasterDataService();
const walletTransferService = new WalletTransferService();
const cashManagementService = new CashManagementService();
const queryService = new QueryService();
const timings: Record<string, number> = {};

const seededProducts = db.prepare(`
  SELECT p.id, p.sku, p.name, p.price_retail as priceRetail, p.cost_price as costPrice,
         COALESCE(ib.qty_on_hand, 0) as qtyOnHand
  FROM products p
  JOIN inventory_balances ib ON ib.product_id = p.id AND ib.warehouse_id = 'wh-main'
  WHERE COALESCE(ib.qty_on_hand, 0) >= 12
  ORDER BY ib.qty_on_hand DESC, p.name ASC
  LIMIT 12
`).all() as Array<{ id: string; sku: string; name: string; priceRetail: number; costPrice: number; qtyOnHand: number }>;
assert(seededProducts.length >= 2, 'stress dataset requires at least two seeded products with stock');
const productIds = seededProducts.map((item) => item.id);
const productMeta = Object.fromEntries(seededProducts.map((item) => [item.id, {
  sku: item.sku,
  name: item.name,
  price: Number(item.priceRetail || 0),
  cost: Number(item.costPrice || 0)
}]));
const customers = ['cust-vip', 'cust-cash'];
const suppliers = ['sup-1'];
const createdSaleIds: string[] = [];
const createdPurchaseIds: string[] = [];
const createdRepairIds: string[] = [];
const createdWalletTransfers: string[] = [];

for (const [index, productId] of productIds.entries()) {
  const meta = productMeta[productId]!;
  const replenishment = measure(timings, 'stockReplenishmentMs', () => purchaseService.createPurchase({
    supplierId: suppliers[index % suppliers.length],
    warehouseId: 'wh-main',
    userId: 'user-admin',
    mode: 'posted',
    lines: [{ productId, qty: 150, cost: meta.cost }],
    payments: [{ method: 'credit', amount: meta.cost * 150 }]
  }));
  createdPurchaseIds.push(replenishment.purchaseId);
}

for (let i = 0; i < salesCount; i += 1) {
  const productId = productIds[i % productIds.length]!;
  const meta = productMeta[productId]!;
  const qty = 1 + (i % 3);
  const gross = meta.price * qty;
  const discount = i % 5 === 0 ? 10 : 0;
  const total = gross - discount;
  const cashPortion = i % 4 === 0 ? total : Math.max(0, total - 80);
  const creditPortion = total - cashPortion;
  const sale = measure(timings, 'salesCreateMs', () => salesService.createSale({
    storeId: 'store-main',
    warehouseId: 'wh-main',
    cashboxId: 'cashbox-main',
    customerId: creditPortion > 0 ? 'cust-vip' : customers[i % customers.length],
    userId: 'user-cashier',
    lines: [{ productId, sku: meta.sku, name: meta.name, qty, price: meta.price, discount }],
    payments: creditPortion > 0
      ? [{ method: 'cash', amount: cashPortion }, { method: 'credit', amount: creditPortion }]
      : [{ method: 'cash', amount: total }],
    idempotencyKey: `financial-stress-${i}`
  }));
  createdSaleIds.push(sale.saleId);
}

for (let i = 0; i < purchasesCount; i += 1) {
  const productId = productIds[(i + 1) % productIds.length]!;
  const meta = productMeta[productId]!;
  const qty = 2 + (i % 4);
  const total = meta.cost * qty;
  const cashPaid = i % 3 === 0 ? total : Math.min(total, meta.cost);
  const creditPaid = total - cashPaid;
  const purchase = measure(timings, 'purchasesCreateMs', () => purchaseService.createPurchase({
    supplierId: suppliers[i % suppliers.length],
    warehouseId: 'wh-main',
    userId: 'user-admin',
    mode: 'posted',
    lines: [{ productId, qty, cost: meta.cost }],
    payments: creditPaid > 0
      ? [{ method: 'cash', amount: cashPaid, cashboxId: 'cashbox-main' }, { method: 'credit', amount: creditPaid }]
      : [{ method: 'cash', amount: total, cashboxId: 'cashbox-main' }]
  }));
  createdPurchaseIds.push(purchase.purchaseId);
}

for (let i = 0; i < repairsCount; i += 1) {
  const repair = measure(timings, 'repairsCreateMs', () => masterDataService.createRepair({
    customerId: customers[i % customers.length],
    deviceName: `Device-${i + 1}`,
    issueDescription: 'Stress repair scenario',
    estimatedCost: 120 + (i % 5) * 20,
    depositAmount: 20,
    actorUserId: 'user-cashier'
  }));
  createdRepairIds.push(repair.repairId);
  measure(timings, 'repairsStatusMs', () => masterDataService.changeRepairStatus({ repairId: repair.repairId, newStatus: 'ready', actorUserId: 'user-cashier' }));
  measure(timings, 'repairsPaymentMs', () => masterDataService.addRepairPayment({ repairId: repair.repairId, amount: 50, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-cashier' }));
}

for (let i = 0; i < Math.min(returnsCount, createdSaleIds.length); i += 1) {
  const saleId = createdSaleIds[i]!;
  const saleItem = db.prepare(`SELECT id, qty FROM sale_items WHERE sale_id = ? ORDER BY rowid ASC LIMIT 1`).get(saleId) as { id: string; qty: number } | undefined;
  if (!saleItem?.id) continue;
  const refundQty = Math.max(1, Math.min(1, Number(saleItem.qty || 1)));
  const line = db.prepare(`SELECT line_total as lineTotal, qty FROM sale_items WHERE id = ?`).get(saleItem.id) as { lineTotal: number; qty: number } | undefined;
  const unitValue = line && Number(line.qty) > 0 ? Number(line.lineTotal) / Number(line.qty) : 0;
  measure(timings, 'returnsCreateMs', () => returnsService.createReturn({
    saleId,
    userId: 'user-admin',
    refundMethod: 'cash',
    cashboxId: 'cashbox-main',
    items: [{ saleItemId: saleItem.id, qty: refundQty, refundTotal: Number(unitValue.toFixed(2)) * refundQty }]
  }));
}

for (let i = 0; i < walletTransfersCount; i += 1) {
  const op = measure(timings, 'walletTransfersCreateMs', () => walletTransferService.createOperation({
    walletId: i % 2 === 0 ? 'wallet-vodafone' : 'wallet-etisalat',
    cashboxId: 'cashbox-main',
    direction: i % 3 === 0 ? 'cash_out' : 'cash_in',
    amount: 40 + (i % 6) * 10,
    commissionAmount: i % 4,
    actorUserId: 'user-admin'
  }));
  createdWalletTransfers.push(op.id);
}

for (let i = 0; i < Math.floor(walletTransfersCount / 4); i += 1) {
  const operationId = createdWalletTransfers[i]!;
  measure(timings, 'walletTransfersReverseMs', () => walletTransferService.reverseOperation({ operationId, actorUserId: 'user-admin' }));
}

for (let i = 0; i < mainTransfersCount; i += 1) {
  measure(timings, 'mainTransfersMs', () => cashManagementService.transferToMainCashbox({
    sourceCashboxId: 'cashbox-main',
    mainCashboxId: 'cashbox-hq',
    amount: 25 + i,
    note: `توريد ضغط ${i + 1}`,
    userId: 'user-admin'
  }));
}

const reportsOverview = measure(timings, 'reportsOverviewMs', () => queryService.getReportsOverview());
const archiveOverview = measure(timings, 'invoiceArchiveOverviewMs', () => queryService.getInvoiceArchiveOverview({ page: 1, pageSize: 50 }));
const dashboardSummary = measure(timings, 'dashboardSummaryMs', () => queryService.getDashboardSummary());
const financialConsistency = measure(timings, 'financialConsistencyReviewMs', () => queryService.getFinancialConsistencyReview());
const { snapshotId, report } = measure(timings, 'integritySnapshotMs', () => persistFinancialIntegritySnapshot('user-admin'));

if (strictMode && report.overview.criticalCount > 0) {
  throw new Error(`financial stress strict mode failed: ${JSON.stringify(report.anomalies)}`);
}

assert(report.overview.criticalCount === 0, `financial stress produced critical anomalies: ${JSON.stringify(report.anomalies)}`);
assert(reportsOverview.consistency.allConsistent, `reports overview consistency must remain green: ${JSON.stringify(reportsOverview.consistency)}`);
assert(Array.isArray((archiveOverview as { documents?: unknown[] }).documents), 'invoice archive overview must return documents');
assert(!!dashboardSummary, 'dashboard summary must resolve');
assert(!!financialConsistency, 'financial consistency review must resolve');

console.log('Financial stress run passed.', {
  strictMode,
  snapshotId,
  generated: {
    sales: createdSaleIds.length,
    purchases: createdPurchaseIds.length,
    repairs: createdRepairIds.length,
    walletTransfers: createdWalletTransfers.length,
    returns: Math.min(returnsCount, createdSaleIds.length),
    mainTransfers: mainTransfersCount
  },
  metrics: report.metrics,
  timingsMs: Object.fromEntries(Object.entries(timings).map(([key, value]) => [key, Number(value.toFixed(2))])),
  ledgerEntries: (db.prepare('SELECT COUNT(*) as count FROM financial_ledger_entries').get() as { count: number }).count
});
