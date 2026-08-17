import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-runtime-profile-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const loops = clampArg('--loops', 15);

const { SystemService } = await import('../app/server/services/system.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { DocumentService } = await import('../app/server/services/document.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');

function clampArg(flag: string, fallback: number) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1] ?? fallback);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function heapMb() {
  return Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2));
}

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

new SystemService().ensureInitialized();
await openScriptShiftForE2E();
const queryService = new QueryService();
const documentService = new DocumentService();
const salesService = new SalesService();
const purchaseService = new PurchaseService();

const seededSale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000, discount: 0 }],
  payments: [{ method: 'cash', amount: 1000 }],
  idempotencyKey: 'runtime-memory-profile-sale'
});

const seededPurchase = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 2, cost: 40 }],
  payments: [{ method: 'cash', amount: 80, cashboxId: 'cashbox-main' }]
});

const snapshots: Array<{ loop: number; heapMb: number }> = [];
const startHeap = heapMb();

for (let i = 1; i <= loops; i += 1) {
  queryService.getDashboardSummary();
  queryService.getReportsOverview();
  queryService.getInvoiceArchiveOverview({ page: 1, pageSize: 25 });
  documentService.exportArchiveDocument('sale', seededSale.saleId);
  documentService.exportArchiveDocument('purchase', seededPurchase.purchaseId);
  documentService.exportFinanceOverview();
  snapshots.push({ loop: i, heapMb: heapMb() });
}

const endHeap = heapMb();
const growthMb = Number((endHeap - startHeap).toFixed(2));
assert(growthMb < 80, `runtime heap growth looks suspicious: ${growthMb} MB`);

console.log('Runtime profile completed.', {
  loops,
  startHeapMb: startHeap,
  endHeapMb: endHeap,
  growthMb,
  samples: snapshots.slice(0, 5).concat(snapshots.slice(-3))
});
