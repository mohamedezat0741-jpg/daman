import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-reporting-benchmark-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { ReturnsService } = await import('../app/server/services/returns.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { db } = await import('../app/server/db/database.js');

new SystemService().ensureInitialized();
await openScriptShiftForE2E();

const salesService = new SalesService();
const masterDataService = new MasterDataService();
const returnsService = new ReturnsService();
const queryService = new QueryService();

for (let i = 0; i < 12; i += 1) {
  const sale = salesService.createSale({
    storeId: 'store-main',
    warehouseId: 'wh-main',
    cashboxId: 'cashbox-main',
    customerId: i % 2 === 0 ? 'cust-vip' : undefined,
    userId: 'user-cashier',
    lines: [{ productId: 'prod-headphones', sku: 'SKU-HEAD-001', name: 'سماعات DAMAN', qty: 1, price: 120, discount: i % 5 }],
    payments: [{ method: 'cash', amount: 120 - (i % 5) }],
    idempotencyKey: `reporting-benchmark-${i}`
  });

  if (i < 8) {
    const repair = masterDataService.createRepair({
      customerId: 'cust-vip',
      deviceName: `Device ${i + 1}`,
      issueDescription: 'Battery issue',
      estimatedCost: 200 + i,
      depositAmount: 20,
      actorUserId: 'user-cashier'
    });
    masterDataService.addRepairPayment({
      repairId: repair.repairId,
      amount: 30 + i,
      method: 'cash',
      cashboxId: 'cashbox-main',
      actorUserId: 'user-cashier'
    });
  }

  if (i < 10) {
    const saleItem = db.prepare(`SELECT id, line_total as lineTotal FROM sale_items WHERE sale_id = ? ORDER BY rowid ASC LIMIT 1`).get(sale.saleId) as { id: string; lineTotal: number } | undefined;
    if (saleItem) {
      returnsService.createReturn({
        saleId: sale.saleId,
        refundMethod: 'cash',
        userId: 'user-cashier',
        items: [{ saleItemId: saleItem.id, qty: 1, refundTotal: Number(saleItem.lineTotal ?? 0) }]
      });
    }
  }
}

function measure<T>(label: string, work: () => T) {
  const started = performance.now();
  const result = work();
  const elapsedMs = Number((performance.now() - started).toFixed(2));
  return { label, elapsedMs, result };
}

const reports = measure('getReportsOverview', () => queryService.getReportsOverview());
const repairs = measure('listRepairs', () => queryService.listRepairs());
const sales = measure('listSales', () => queryService.listSales(''));
const firstSaleId = String((sales.result[0]?.id) ?? '');
const saleDetails = measure('getSaleDetails', () => firstSaleId ? queryService.getSaleDetails(firstSaleId) : { sale: null, items: [] });

console.log('Reporting benchmark snapshot', {
  reports: reports.elapsedMs,
  repairs: repairs.elapsedMs,
  sales: sales.elapsedMs,
  saleDetails: saleDetails.elapsedMs,
  counts: {
    reportsBuckets: Number((reports.result as any)?.consistency?.buckets?.length ?? 0),
    repairs: Array.isArray(repairs.result.items) ? repairs.result.items.length : 0,
    sales: Array.isArray(sales.result) ? sales.result.length : 0,
    saleItems: Array.isArray(saleDetails.result.items) ? saleDetails.result.items.length : 0
  }
});
