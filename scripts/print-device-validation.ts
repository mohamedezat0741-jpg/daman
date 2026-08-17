import type { ArchiveDocumentDetail, PurchaseDetailsPayload } from '../app/shared/types/ipc.js';
import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-print-validation-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { PrintService } = await import('../app/server/services/print.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { PurchaseService } = await import('../app/server/services/purchase.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

new SystemService().ensureInitialized();
await openScriptShiftForE2E();
const printService = new PrintService();
const salesService = new SalesService();
const purchaseService = new PurchaseService();
const queryService = new QueryService();

const sale = salesService.createSale({
  storeId: 'store-main',
  warehouseId: 'wh-main',
  cashboxId: 'cashbox-main',
  customerId: 'cust-vip',
  userId: 'user-cashier',
  lines: [{ productId: 'prod-phone', sku: 'SKU-PHONE-001', name: 'هاتف DAMAN X1', qty: 1, price: 1000, discount: 0 }],
  payments: [{ method: 'cash', amount: 1000 }],
  idempotencyKey: 'print-device-validation-sale'
});
const purchase = purchaseService.createPurchase({
  supplierId: 'sup-1',
  warehouseId: 'wh-main',
  userId: 'user-admin',
  mode: 'posted',
  lines: [{ productId: 'prod-headphones', qty: 2, cost: 40 }],
  payments: [{ method: 'cash', amount: 80, cashboxId: 'cashbox-main' }]
});

const purchasePayload = queryService.getPurchaseDetails(purchase.purchaseId) as PurchaseDetailsPayload;
const archiveDetail = queryService.getArchiveDocument('sale', sale.saleId, { includeOutputLogs: false }) as ArchiveDocumentDetail;
const archiveOverview = queryService.getInvoiceArchiveOverview({ page: 1, pageSize: 10 });

const docs = [
  await printService.buildDocument(sale.printRequest),
  await printService.buildDocument({ kind: 'purchase-invoice', payload: purchasePayload }),
  await printService.buildDocument({ kind: 'archive-document', payload: { docType: 'sale', detail: archiveDetail } }),
  await printService.buildDocument({ kind: 'archive-overview', payload: { documents: archiveOverview.documents } })
];

for (const doc of docs) {
  assert(typeof doc.title === 'string' && doc.title.trim().length > 0, 'document title missing');
  assert(typeof doc.html === 'string' && doc.html.trim().length > 400, `${doc.title} html unexpectedly short`);
  assert(/<(div|section|table|html)/i.test(doc.html), `${doc.title} html structure looks invalid`);
}

console.log('Print validation completed.', {
  checkedDocuments: docs.map((doc) => ({ title: doc.title, profile: doc.profile, htmlLength: doc.html.length })),
  recommendation: 'نفّذ testPrint داخل التطبيق على الطابعة الفعلية للتأكد من الهاردوير بعد سلامة القوالب.'
});
