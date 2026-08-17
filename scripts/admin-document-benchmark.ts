import { openScriptShiftForE2E } from './_e2e-shift-setup.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'daman-admin-document-benchmark-'));
process.env.DAMAN_DATA_DIR = path.join(tempRoot, 'data');
process.env.DAMAN_DB_PATH = path.join(tempRoot, 'data', 'daman-pos.db');

const { SystemService } = await import('../app/server/services/system.service.js');
const { SalesService } = await import('../app/server/services/sales.service.js');
const { ReturnsService } = await import('../app/server/services/returns.service.js');
const { ExpenseService } = await import('../app/server/services/expense.service.js');
const { CashManagementService } = await import('../app/server/services/cash-management.service.js');
const { MasterDataService } = await import('../app/server/services/master-data.service.js');
const { QueryService } = await import('../app/server/services/query.service.js');
const { DocumentService } = await import('../app/server/services/document.service.js');
const { db } = await import('../app/server/db/database.js');

const system = new SystemService();
const init = system.ensureInitialized();
if (!init.coreSeedReady) throw new Error('Core seed was not prepared');
await openScriptShiftForE2E();

const salesService = new SalesService();
const returnsService = new ReturnsService();
const expenseService = new ExpenseService();
const cashManagementService = new CashManagementService();
const masterDataService = new MasterDataService();

for (let i = 0; i < 10; i += 1) {
  const sale = salesService.createSale({
    storeId: 'store-main',
    warehouseId: 'wh-main',
    cashboxId: 'cashbox-main',
    customerId: i % 2 === 0 ? 'cust-vip' : undefined,
    userId: 'user-cashier',
    salesStaffId: 'staff-1',
    lines: [{ productId: 'prod-headphones', sku: 'SKU-HEAD-001', name: `سماعات DAMAN ${i + 1}`, qty: 1, price: 120 + i, discount: 0 }],
    payments: [{ method: i % 2 === 0 ? 'cash' : 'card', amount: 120 + i, terminalId: i % 2 === 0 ? undefined : 'terminal-fawry' }],
    idempotencyKey: `admin-document-benchmark-${i}`
  });
  const saleItem = db.prepare('SELECT id FROM sale_items WHERE sale_id = ? LIMIT 1').get(sale.saleId) as { id: string } | undefined;
  if (saleItem && i % 5 === 0) {
    returnsService.createReturn({
      saleId: sale.saleId,
      customerId: 'cust-vip',
      userId: 'user-cashier',
      refundMethod: 'credit',
      items: [{ saleItemId: saleItem.id, qty: 1, refundTotal: 500 }]
    });
  }
}

for (let i = 0; i < 4; i += 1) {
  expenseService.createExpense({ categoryId: 'exp-rent', cashboxId: 'cashbox-main', amount: 10 + i, note: `benchmark expense ${i}`, userId: 'user-admin' });
}

for (let i = 0; i < 10; i += 1) {
  const repair = masterDataService.createRepair({ customerId: 'cust-vip', deviceName: `Laptop ${i}`, issueDescription: 'Battery', estimatedCost: 200 + i, actorUserId: 'user-admin' });
  masterDataService.addRepairPayment({ repairId: repair.repairId, amount: 50 + i, method: 'cash', cashboxId: 'cashbox-main', actorUserId: 'user-admin' });
  masterDataService.changeRepairStatus({ repairId: repair.repairId, newStatus: i % 2 === 0 ? 'ready' : 'received', actorUserId: 'user-admin' });
}

const queryService = new QueryService();
const documentService = new DocumentService(queryService);
const saleId = (db.prepare('SELECT id FROM sales ORDER BY created_at DESC LIMIT 1').get() as { id: string }).id;

function measure<T>(name: string, fn: () => T) {
  const start = performance.now();
  const result = fn();
  return { name, elapsedMs: Number((performance.now() - start).toFixed(2)), result };
}

const auditLogs = measure('listAuditLogs', () => queryService.listAuditLogs({ page: 1, pageSize: 50, search: 'sale' }));
const invoiceArchive = measure('getInvoiceArchiveOverview', () => queryService.getInvoiceArchiveOverview({ page: 1, pageSize: 30, search: 'DAMAN' }));
const financialControl = measure('listFinancialControlActions', () => queryService.listFinancialControlActions({ page: 1, pageSize: 20 }));
const archiveDocument = measure('exportArchiveDocument(html)', () => documentService.exportArchiveDocument('sale', saleId));
const financeOverview = measure('exportFinanceOverview(html)', () => documentService.exportFinanceOverview());

console.log(JSON.stringify({
  auditLogs: auditLogs.elapsedMs,
  invoiceArchive: invoiceArchive.elapsedMs,
  financialControl: financialControl.elapsedMs,
  archiveDocumentHtml: archiveDocument.elapsedMs,
  financeOverviewHtml: financeOverview.elapsedMs,
  auditItems: (auditLogs.result as any)?.items?.length ?? 0,
  invoiceDocs: (invoiceArchive.result as any)?.documents?.length ?? 0,
  controlItems: (financialControl.result as any)?.items?.length ?? 0,
  archiveDocumentBytes: String((archiveDocument.result as any)?.html ?? '').length,
  financeOverviewBytes: String((financeOverview.result as any)?.html ?? '').length
}, null, 2));
