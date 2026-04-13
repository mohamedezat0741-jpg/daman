import { dialog, ipcMain } from 'electron';
import { IpcRegisterContext } from '../context.js';
import { AuditExportRow, IpcBoundaryHelpers, countChangedFields, saveGeneratedPdf } from '../shared.js';
import { parseExpenseCategoryCreateInput, parseExpenseCreateInput, parsePurchaseCreateInput, parsePurchaseUpdateDraftInput, parsePurchaseCancelDraftInput, parsePurchaseAddPaymentInput, parsePurchasePostInput, parseSupplierReturnCreateInput, parseStockCountCreateInput, parseStockCountUpdateInput, parseStockCountApproveInput, parseStockCountRecountInput, parseStockCountPostInput, parseSaleCreateInput, parseSaleReturnCreateInput, parseTransferToMainCashboxInput, parseOpenDrawerInput, parseCloseDrawerInput, parseBarcodeConfigSaveInput, parseBarcodeGenerateMissingInput, parseBarcodeBuildLabelsInput, parseSalesStaffCreateInput } from '../validation.js';

export function registerOperationsHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const {
    queryService,
    purchaseService,
    stockCountService,
    documentService,
    barcodeService,
    salesService,
    returnsService,
    expenseService,
    perfumeService,
    cashManagementService,
    salesStaffService
  } = context;
  const { withSessionBoundary, stampActor } = helpers;

  ipcMain.handle('purchases:overview', withSessionBoundary(() => queryService.getPurchasesOverview()));
  ipcMain.handle('purchases:create', withSessionBoundary((session, input) => purchaseService.createPurchase(parsePurchaseCreateInput(stampActor(session, input, ['userId'])))));
  ipcMain.handle('purchases:update-draft', withSessionBoundary((session, input) => purchaseService.updateDraft({ ...parsePurchaseUpdateDraftInput(stampActor(session, input, ['actorUserId'])), userId: session.user.id })));
  ipcMain.handle('purchases:cancel-draft', withSessionBoundary((session, input) => purchaseService.cancelDraft(parsePurchaseCancelDraftInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('purchases:add-payment', withSessionBoundary((session, input) => purchaseService.addPayment(parsePurchaseAddPaymentInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('purchases:details', withSessionBoundary((_session, purchaseId: string) => queryService.getPurchaseDetails(purchaseId)));
  ipcMain.handle('purchases:post', withSessionBoundary((session, input) => purchaseService.postPurchase(parsePurchasePostInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('supplier-returns:create', withSessionBoundary((session, input) => purchaseService.createSupplierReturn(parseSupplierReturnCreateInput(stampActor(session, input, ['userId'])))));
  ipcMain.handle('invoice-archive:overview', withSessionBoundary((_session, search = '') => queryService.getInvoiceArchiveOverview(search)));
  ipcMain.handle('invoice-archive:document', withSessionBoundary((_session, docType: string, entityId: string) => queryService.getArchiveDocument(docType, entityId)));
  ipcMain.handle('invoice-archive:export-pdf', withSessionBoundary(async (session, docType: string, entityId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportArchiveDocumentPdf(docType, entityId, session.user.id))));
  ipcMain.handle('invoice-archive:bulk-export-pdf', withSessionBoundary(async (session, documents: Array<{ docType: string; entityId: string }>, _actorUserId: string) => saveGeneratedPdf(await documentService.exportArchiveBundlePdf(documents, session.user.id))));


  ipcMain.handle('stock-count:overview', withSessionBoundary(() => queryService.getStockCountOverview()));
  ipcMain.handle('stock-count:create', withSessionBoundary((session, input) => stockCountService.createSession(parseStockCountCreateInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('stock-count:details', withSessionBoundary((_session, sessionId: string) => queryService.getStockCountSessionDetails(sessionId)));
  ipcMain.handle('stock-count:update', withSessionBoundary((session, input) => stockCountService.updateSession(parseStockCountUpdateInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('stock-count:approve', withSessionBoundary((session, input) => stockCountService.approveSession(parseStockCountApproveInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('stock-count:recount', withSessionBoundary((session, input) => stockCountService.recountSession(parseStockCountRecountInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('stock-count:post', withSessionBoundary((session, input) => stockCountService.postSession(parseStockCountPostInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('stock-count:export-sheet', withSessionBoundary(async (session, sessionId: string, _actorUserId: string) => {
    const defaultPath = `stock-count-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const { canceled, filePath } = await dialog.showSaveDialog({ title: 'تصدير ورقة الجرد', defaultPath, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { canceled: true };
    return stockCountService.exportSessionSheet({ sessionId, actorUserId: session.user.id, filePath });
  }));
  ipcMain.handle('stock-count:export-pdf', withSessionBoundary(async (session, sessionId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportStockCountSheetPdf(sessionId, session.user.id))));
  ipcMain.handle('stock-count:import-sheet', withSessionBoundary(async (session, sessionId: string, _actorUserId: string) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'استيراد ورقة الجرد', properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return stockCountService.importSessionSheet({ sessionId, actorUserId: session.user.id, filePath: filePaths[0] });
  }));

  ipcMain.handle('barcode:overview', withSessionBoundary((_session, search = '') => queryService.getBarcodeOverview(search)));
  ipcMain.handle('barcode:config-save', withSessionBoundary((session, input) => barcodeService.saveConfig(parseBarcodeConfigSaveInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('barcode:generate-missing', withSessionBoundary((session, input) => barcodeService.generateMissingBarcodes(parseBarcodeGenerateMissingInput(stampActor(session, input, ['actorUserId'])))));
  ipcMain.handle('barcode:build-labels', withSessionBoundary((_session, input) => barcodeService.buildLabels(parseBarcodeBuildLabelsInput(input))));
  ipcMain.handle('loyalty:overview', withSessionBoundary(() => queryService.getLoyaltyOverview()));
  ipcMain.handle('summary:overview', withSessionBoundary(() => queryService.getSummaryOverview()));
  ipcMain.handle('audit:list', withSessionBoundary((_session, filters) => queryService.listAuditLogs(filters)));
  ipcMain.handle('audit:details', withSessionBoundary((_session, auditLogId: string) => queryService.getAuditLogDetails(String(auditLogId || ''))));
  ipcMain.handle('audit:export-csv', withSessionBoundary(async (_session, filters) => {
    const result = queryService.listAuditLogs({ ...(filters ?? {}), page: 1, pageSize: 5000 }) as { items?: AuditExportRow[] };
    const rows = Array.isArray(result?.items) ? result.items : [];
    const { canceled, filePath } = await dialog.showSaveDialog({ title: 'تصدير سجل التدقيق', defaultPath: `audit-${new Date().toISOString().slice(0,10)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (canceled || !filePath) return { canceled: true };
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [
      'actorName,actorUsername,moduleKey,actionType,entityType,entityId,createdAt,changedFieldsCount,metadataJson,beforeJson,afterJson',
      ...rows.map((row) => [row.actorName || '', row.actorUsername || '', row.moduleKey || '', row.actionType || '', row.entityType || '', row.entityId || '', row.createdAt || '', countChangedFields(row.beforeJson, row.afterJson), row.metadataJson || '', row.beforeJson || '', row.afterJson || ''].map(escape).join(','))
    ].join('\n');
    const fs = await import('node:fs');
    fs.writeFileSync(filePath, csv, 'utf8');
    return { canceled: false, filePath, count: rows.length };
  }));

  ipcMain.handle('sales:list', withSessionBoundary((_session, search = '') => queryService.listSales(search)));
  ipcMain.handle('sales:get-details', withSessionBoundary((_session, saleId: string) => queryService.getSaleDetails(saleId)));
  ipcMain.handle('sales:create', withSessionBoundary((session, input) => salesService.createSale(stampActor(session, parseSaleCreateInput(input), ['userId']))));
  ipcMain.handle('returns:create', withSessionBoundary((session, input) => returnsService.createReturn(stampActor(session, parseSaleReturnCreateInput(input), ['userId']))));
  ipcMain.handle('expenses:create', withSessionBoundary((session, input) => expenseService.createExpense(stampActor(session, parseExpenseCreateInput(input), ['userId']))));
  ipcMain.handle('expenses:create-category', withSessionBoundary((session, input) => expenseService.createExpenseCategory(stampActor(session, parseExpenseCategoryCreateInput(input), ['userId']))));
  ipcMain.handle('perfumes:produce', withSessionBoundary((session, input) => perfumeService.produceBatch(stampActor(session, input, ['userId']))));
  ipcMain.handle('cashbox:transfer-to-main', withSessionBoundary((session, input) => cashManagementService.transferToMainCashbox(parseTransferToMainCashboxInput(stampActor(session, input, ['userId'])))));
  ipcMain.handle('drawer:open', withSessionBoundary((session, input) => cashManagementService.openDrawer(parseOpenDrawerInput(stampActor(session, input, ['userId'])))));
  ipcMain.handle('drawer:close', withSessionBoundary((session, input) => cashManagementService.closeDrawer(parseCloseDrawerInput(stampActor(session, input, ['userId'])))));
  ipcMain.handle('sales-staff:create', withSessionBoundary((session, input) => salesStaffService.createStaff(parseSalesStaffCreateInput(stampActor(session, input, ['actorUserId'])))));
}