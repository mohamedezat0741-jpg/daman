import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-perf-gate-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const loops = clampArg('--loops', 6);
const warmup = clampArg('--warmup', 2);

const { SystemService } = await import('../app/server/services/system.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { DocumentService } = await import('../app/server/services/document.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');
const { WalletTransferService } = await import('../app/server/services/wallet-transfer.service.js');

function clampArg(flag: string, fallback: number) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1] ?? fallback);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

function measure<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = fn();
  return { value, ms: Number((performance.now() - start).toFixed(2)) };
}

function summarize(samples: number[]) {
  const ordered = [...samples].sort((a, b) => a - b);
  const average = Number((samples.reduce((sum, value) => sum + value, 0) / samples.length).toFixed(2));
  const p95Index = Math.min(ordered.length - 1, Math.max(0, Math.ceil(ordered.length * 0.95) - 1));
  return {
    avgMs: average,
    p95Ms: Number(ordered[p95Index].toFixed(2)),
    maxMs: Number(ordered[ordered.length - 1].toFixed(2))
  };
}

new SystemService().ensureInitialized();
await openScriptShiftForE2E();
const queryService = new QueryService();
const documentService = new DocumentService();
const salesService = new SalesService();
const purchaseService = new PurchaseService();
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const masterDataService = new MasterDataService();
const walletTransferService = new WalletTransferService();

purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-phone', qty: 60, cost: 450 }],
  payments: []
});

for (let i = 0; i < 18; i += 1) {
  salesService.createSale({
    storeId: 'store-main',
    warehouseId: 'wh-main',
    cashboxId: 'cashbox-main',
    customerId: i % 2 === 0 ? 'cust-vip' : 'cust-cash',
    userId: 'user-cashier',
    lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000 + i, discount: 0 }],
    payments: [{ method: 'cash', amount: 1000 + i }],
    idempotencyKey: `performance-regression-${i}`
  });
}

for (let i = 0; i < 12; i += 1) {
  purchaseService.createPurchase({
    supplierId: 'sup-1',
    warehouseId: 'wh-main',
    userId: 'user-admin',
    mode: 'posted',
    lines: [{ productId: 'prod-headphones', qty: 2 + (i % 2), cost: 40 + i }],
    payments: []
  });
}

for (let i = 0; i < 8; i += 1) {
  const created = masterDataService.createRepair({
    customerId: 'cust-vip',
    deviceName: `جهاز ${i + 1}`,
    issueDescription: 'فحص دوري',
    estimatedCost: 120 + i,
    depositAmount: 20,
    actorUserId: 'user-admin'
  });
  masterDataService.addRepairPayment({ repairId: created.repairId, amount: 15, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
}

for (let i = 0; i < 6; i += 1) {
  walletTransferService.createOperation({
    walletId: 'wallet-vodafone',
    cashboxId: 'cashbox-main',
    amount: 50 + i,
    commissionAmount: 2,
    direction: 'cash_out',
    note: 'بوابة قياس الأداء',
    actorUserId: 'user-admin'
  });
}

const operations = {
  dashboard: () => queryService.getDashboardSummary(),
  reportsOverview: () => queryService.getReportsOverview(),
  archiveOverview: () => queryService.getInvoiceArchiveOverview({ page: 1, pageSize: 20 }),
  consistency: () => queryService.getFinancialConsistencyReview(),
  financeOverviewHtml: () => documentService.exportFinanceOverview(),
  archiveDocumentHtml: () => {
    const firstSaleId = (queryService.listSales('')[0] as { id?: string } | undefined)?.id;
    if (!firstSaleId) throw new Error('missing seeded sale for archive document gate');
    return documentService.exportArchiveDocument('sale', firstSaleId);
  }
};

const timings: Record<string, number[]> = Object.fromEntries(Object.keys(operations).map((key) => [key, []]));

for (let i = 0; i < warmup + loops; i += 1) {
  for (const [key, fn] of Object.entries(operations)) {
    const { value, ms } = measure(fn as () => unknown);
    if (key === 'consistency') {
      const review = value as { mismatches?: unknown[]; issues?: unknown[] };
      assert((review.mismatches?.length ?? 0) === 0, 'financial consistency mismatch detected during performance gate');
      assert((review.issues?.length ?? 0) === 0, 'financial consistency issue detected during performance gate');
    }
    if (i >= warmup) timings[key].push(ms);
  }
}

const summary = Object.fromEntries(Object.entries(timings).map(([key, samples]) => [key, summarize(samples)]));

assert(summary.dashboard.p95Ms < 80, `dashboard summary p95 too high: ${summary.dashboard.p95Ms}ms`);
assert(summary.reportsOverview.p95Ms < 80, `reports overview p95 too high: ${summary.reportsOverview.p95Ms}ms`);
assert(summary.archiveOverview.p95Ms < 35, `archive overview p95 too high: ${summary.archiveOverview.p95Ms}ms`);
assert(summary.consistency.p95Ms < 40, `consistency review p95 too high: ${summary.consistency.p95Ms}ms`);
assert(summary.financeOverviewHtml.p95Ms < 80, `finance overview export p95 too high: ${summary.financeOverviewHtml.p95Ms}ms`);
assert(summary.archiveDocumentHtml.p95Ms < 80, `archive document export p95 too high: ${summary.archiveDocumentHtml.p95Ms}ms`);

console.log('Performance regression gate passed.', {
  loops,
  warmup,
  summary
});
