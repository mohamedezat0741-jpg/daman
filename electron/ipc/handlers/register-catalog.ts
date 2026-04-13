import { dialog, ipcMain } from 'electron';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers, saveGeneratedFile, saveGeneratedPdf } from '../shared.js';

export function registerCatalogHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { queryService, productMediaService, inventoryIoService, customerService, documentService, masterDataService, perfumeService, walletTransferService, serviceMachineService, financialControlService } = context;
  const { withSessionBoundary, stampActor } = helpers;

  ipcMain.handle('dashboard:summary', withSessionBoundary(() => queryService.getDashboardSummary()));
  ipcMain.handle('pos:bootstrap', withSessionBoundary(() => queryService.getPosBootstrap()));
  ipcMain.handle('products:list', withSessionBoundary((_session, search = '') => queryService.listProducts(search)));
  ipcMain.handle('products:create', withSessionBoundary((session, input) => masterDataService.createProduct(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:update', withSessionBoundary((session, input) => masterDataService.updateProduct(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:set-active', withSessionBoundary((session, input) => masterDataService.setProductActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:delete', withSessionBoundary((session, input) => masterDataService.deleteProduct(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:list-media', withSessionBoundary((_session, productId: string) => productMediaService.listProductMedia(productId)));
  ipcMain.handle('products:add-media', withSessionBoundary((session, input) => productMediaService.addProductMedia(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:update-media-meta', withSessionBoundary((session, input) => productMediaService.updateProductMediaMeta(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:set-primary-media', withSessionBoundary((session, input) => productMediaService.setPrimaryMedia(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:delete-media', withSessionBoundary((session, input) => productMediaService.deleteProductMedia(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:pick-media', withSessionBoundary(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'اختر صور المنتج أو فيديو قصير', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'mov'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return { canceled: false, files: filePaths };
  }));
  ipcMain.handle('products:analyze-import-dialog', withSessionBoundary(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'فحص ملف أو ملفات المنتجات', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return inventoryIoService.analyzeProductsImportFromFiles(filePaths);
  }));
  ipcMain.handle('products:import-dialog', withSessionBoundary(async (session, _actorUserId: string) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'استيراد ملف أو ملفات المنتجات', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return inventoryIoService.importProductsFromFiles(filePaths, session.user.id);
  }));
  ipcMain.handle('products:export-inventory', withSessionBoundary(async (session, _actorUserId: string) => {
    const defaultPath = `inventory-count-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const { canceled, filePath } = await dialog.showSaveDialog({ title: 'تصدير الجرد الاحترافي', defaultPath, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { canceled: true };
    return inventoryIoService.exportInventoryWorkbook(session.user.id, filePath);
  }));

  ipcMain.handle('customers:list', withSessionBoundary((_session, filters = '') => queryService.listCustomers(filters)));
  ipcMain.handle('categories:list', withSessionBoundary(() => queryService.listCategories()));
  ipcMain.handle('customers:details', withSessionBoundary((_session, customerId: string) => queryService.getCustomerDetails(customerId)));
  ipcMain.handle('customers:create', withSessionBoundary((session, input) => customerService.createCustomer(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:update', withSessionBoundary((session, input) => customerService.updateCustomer(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:set-active', withSessionBoundary((session, input) => customerService.setCustomerActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:add-payment', withSessionBoundary((session, input) => customerService.addCustomerPayment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:adjust-loyalty', withSessionBoundary((session, input) => customerService.adjustLoyalty(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:statement-pdf', withSessionBoundary(async (session, customerId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportCustomerStatementPdf(customerId, session.user.id))));

  ipcMain.handle('categories:create', withSessionBoundary((session, input) => masterDataService.createCategory(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('suppliers:create', withSessionBoundary((session, input) => masterDataService.createSupplier(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('terminals:create', withSessionBoundary((session, input) => masterDataService.createTerminal(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallets:transfer', withSessionBoundary((session, input) => masterDataService.transferWallet(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('repairs:create', withSessionBoundary((session, input) => masterDataService.createRepair(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('repairs:change-status', withSessionBoundary((session, input) => masterDataService.changeRepairStatus(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('repairs:add-payment', withSessionBoundary((session, input) => masterDataService.addRepairPayment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('marketing:create', withSessionBoundary((session, input) => masterDataService.createCampaign(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('marketing:update-status', withSessionBoundary((session, input) => masterDataService.updateCampaignStatus(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('marketing:execute', withSessionBoundary((session, input) => masterDataService.executeCampaign(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('settings:update', withSessionBoundary((session, input) => masterDataService.updateSetting(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('suppliers:list', withSessionBoundary(() => queryService.listSuppliers()));
  ipcMain.handle('suppliers:statement', withSessionBoundary((_session, supplierId: string) => queryService.getSupplierStatement(supplierId)));
  ipcMain.handle('suppliers:statement-pdf', withSessionBoundary(async (session, supplierId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportSupplierStatementPdf(supplierId, session.user.id))));
  ipcMain.handle('wallets:list', withSessionBoundary(() => queryService.listWallets()));
  ipcMain.handle('terminals:list', withSessionBoundary(() => queryService.listTerminals()));
  ipcMain.handle('expenses:list', withSessionBoundary((session) => queryService.listExpenses(session.user.id)));
  ipcMain.handle('cashbox:overview', withSessionBoundary(() => queryService.getCashboxOverview()));
  ipcMain.handle('main-cashbox:overview', withSessionBoundary(() => queryService.getMainCashboxOverview()));
  ipcMain.handle('drawer:overview', withSessionBoundary(() => queryService.getDrawerSettlementOverview()));
  ipcMain.handle('perfumes:overview', withSessionBoundary((session) => queryService.getPerfumeOverview(session.user.id)));
  ipcMain.handle('perfumes:create-brand', withSessionBoundary((session, input) => perfumeService.createBrand(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-brand', withSessionBoundary((session, input) => perfumeService.updateBrand(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-item', withSessionBoundary((session, input) => perfumeService.createPerfume(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-size', withSessionBoundary((session, input) => perfumeService.createPerfumeSize(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-packaging-batch', withSessionBoundary((session, input) => perfumeService.createPackagingBatch(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-supply-document', withSessionBoundary((session, input) => perfumeService.createSupplyDocument(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:add-supply-document-line', withSessionBoundary((session, input) => perfumeService.addSupplyDocumentLine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-supply-document-line', withSessionBoundary((session, input) => perfumeService.deleteSupplyDocumentLine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:post-supply-document', withSessionBoundary((session, input) => perfumeService.postSupplyDocument(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-packaging-batch', withSessionBoundary((session, input) => perfumeService.updatePackagingBatch(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-packaging-batch', withSessionBoundary((session, input) => perfumeService.deletePackagingBatch(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-raw-material', withSessionBoundary((session, input) => perfumeService.createRawMaterial(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:analyze-raw-materials-import-dialog', withSessionBoundary(async (_session, defaultMaterialType) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'فحص ملف خامات العطور', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Import files', extensions: ['xlsx', 'xlsm', 'csv'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return perfumeService.analyzeRawMaterialsImportFromFiles(filePaths, defaultMaterialType);
  }));
  ipcMain.handle('perfumes:import-raw-materials-dialog', withSessionBoundary(async (session, input: { defaultMaterialType?: 'oil' | 'alcohol' | 'fixative' | 'other'; actorUserId?: string }) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'استيراد خامات العطور', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Import files', extensions: ['xlsx', 'xlsm', 'csv'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return perfumeService.importRawMaterialsFromFiles(filePaths, input?.defaultMaterialType, session.user.id);
  }));
  ipcMain.handle('perfumes:export-raw-materials-template', withSessionBoundary(async (session, _actorUserId: string) => saveGeneratedFile(await perfumeService.exportRawMaterialsTemplate(session.user.id), [{ name: 'Excel', extensions: ['xlsx'] }])));
  ipcMain.handle('perfumes:bulk-import-raw-materials', withSessionBoundary((session, input) => perfumeService.bulkImportRawMaterials(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:save-formula', withSessionBoundary((session, input) => perfumeService.saveFormula(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-recommendation', withSessionBoundary((session, input) => perfumeService.createRecommendation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-item', withSessionBoundary((session, input) => perfumeService.updatePerfume(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:set-item-active', withSessionBoundary((session, input) => perfumeService.setPerfumeActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-item', withSessionBoundary((session, input) => perfumeService.deletePerfume(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-size', withSessionBoundary((session, input) => perfumeService.updatePerfumeSize(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-size', withSessionBoundary((session, input) => perfumeService.deletePerfumeSize(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-raw-material', withSessionBoundary((session, input) => perfumeService.updateRawMaterial(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-raw-material', withSessionBoundary((session, input) => perfumeService.deleteRawMaterial(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-recommendation', withSessionBoundary((session, input) => perfumeService.deleteRecommendation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:auto-recommendations', withSessionBoundary((session, input) => perfumeService.generateAutoRecommendations(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:reports-csv', withSessionBoundary(async (session, _actorUserId: string) => saveGeneratedFile(await documentService.exportPerfumeReportsCsv(session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('perfumes:reports-pdf', withSessionBoundary(async (session, _actorUserId: string) => saveGeneratedPdf(await documentService.exportPerfumeReportsPdf(session.user.id))));

  ipcMain.handle('repairs:list', withSessionBoundary(() => queryService.listRepairs()));
  ipcMain.handle('marketing:list', withSessionBoundary(() => queryService.listCampaigns()));
  ipcMain.handle('marketing:estimate-audience', withSessionBoundary((_session, segmentJson) => queryService.estimateCampaignAudience(String(segmentJson ?? '{}'))));
  ipcMain.handle('sales-staff:list', withSessionBoundary(() => queryService.listSalesStaff()));

  ipcMain.handle('wallet-transfers:overview', withSessionBoundary((session) => queryService.getWalletTransfersOverview(session.user.id)));
  ipcMain.handle('wallet-transfers:settlement', withSessionBoundary((session, filters = {}) => queryService.getWalletTransferSettlement(filters, session.user.id)));
  ipcMain.handle('wallet-transfers:settlement-csv', withSessionBoundary(async (session, filters = {}) => saveGeneratedFile(await documentService.exportWalletTransferSettlementCsv(filters, session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('wallet-transfers:settlement-pdf', withSessionBoundary(async (session, filters = {}) => saveGeneratedPdf(await documentService.exportWalletTransferSettlementPdf(filters, session.user.id))));
  ipcMain.handle('wallet-transfers:create-operation', withSessionBoundary((session, input) => walletTransferService.createOperation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:create-wallet', withSessionBoundary((session, input) => walletTransferService.createWallet(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:reverse', withSessionBoundary((session, input: { operationId: string; note?: string }) => financialControlService.executeReversal({ targetType: 'wallet_transfer', targetId: String(input?.operationId ?? ''), note: String(input?.note ?? '').trim() || undefined, actorUserId: session.user.id })));
  ipcMain.handle('wallet-transfers:unlock-wallet', withSessionBoundary((session, input: { walletId: string; resetUsedAmount?: boolean }) => walletTransferService.unlockWallet({ walletId: String(input?.walletId ?? ''), resetUsedAmount: Boolean(input?.resetUsedAmount), actorUserId: session.user.id })) );
  ipcMain.handle('wallet-transfers:update-wallet', withSessionBoundary((session, input) => walletTransferService.updateWallet(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:set-wallet-active', withSessionBoundary((session, input: { walletId: string; isActive: boolean }) => walletTransferService.setWalletActive({ walletId: String(input?.walletId ?? ''), isActive: Boolean(input?.isActive), actorUserId: session.user.id })));
  ipcMain.handle('wallet-transfers:delete-wallet', withSessionBoundary((session, input: { walletId: string }) => walletTransferService.deleteWallet({ walletId: String(input?.walletId ?? ''), actorUserId: session.user.id })));

  ipcMain.handle('service-machines:overview', withSessionBoundary((session) => queryService.getServiceMachinesOverview(session.user.id)));
  ipcMain.handle('service-machines:report', withSessionBoundary((session, filters = {}) => queryService.getServiceMachinesReport(filters, session.user.id)));
  ipcMain.handle('service-machines:report-csv', withSessionBoundary(async (session, filters = {}) => saveGeneratedFile(await documentService.exportServiceMachinesReportCsv(filters, session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('service-machines:report-pdf', withSessionBoundary(async (session, filters = {}) => saveGeneratedPdf(await documentService.exportServiceMachinesReportPdf(filters, session.user.id))));
  ipcMain.handle('service-machines:create', withSessionBoundary((session, input) => serviceMachineService.createMachine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:update', withSessionBoundary((session, input) => serviceMachineService.updateMachine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:set-active', withSessionBoundary((session, input: { machineId: string; isActive: boolean }) => serviceMachineService.setMachineActive({ machineId: String(input?.machineId ?? ''), isActive: Boolean(input?.isActive), actorUserId: session.user.id })));
  ipcMain.handle('service-machines:delete', withSessionBoundary((session, input: { machineId: string }) => serviceMachineService.deleteMachine({ machineId: String(input?.machineId ?? ''), actorUserId: session.user.id })));
  ipcMain.handle('service-machines:recharge', withSessionBoundary((session, input) => serviceMachineService.recharge(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:sell', withSessionBoundary((session, input) => serviceMachineService.sellService(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:settle-agent', withSessionBoundary((session, input) => serviceMachineService.settleAgent(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:reverse', withSessionBoundary((session, input: { transactionId: string; note?: string }) => financialControlService.executeReversal({ targetType: 'service_machine_transaction', targetId: String(input?.transactionId ?? ''), note: String(input?.note ?? '').trim() || undefined, actorUserId: session.user.id })));
  ipcMain.handle('service-machines:reverse-settlement', withSessionBoundary((session, input: { settlementId: string; note?: string }) => serviceMachineService.reverseSettlement({ settlementId: String(input?.settlementId ?? ''), note: String(input?.note ?? '').trim() || undefined, actorUserId: session.user.id })));

  ipcMain.handle('reports:overview', withSessionBoundary(() => queryService.getReportsOverview()));
  ipcMain.handle('reports:finance', withSessionBoundary(() => queryService.getFinanceOverview()));
  ipcMain.handle('reports:finance-pdf', withSessionBoundary(async (session, _actorUserId) => documentService.exportFinanceOverviewPdf(session.user.id)));
  ipcMain.handle('reports:consistency-review', withSessionBoundary(() => queryService.getFinancialConsistencyReview()));
  ipcMain.handle('reports:consistency-csv', withSessionBoundary(async (session, _actorUserId) => saveGeneratedFile(await documentService.exportFinancialConsistencyCsv(session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('reports:reconcile-safe-balances', withSessionBoundary((session, scope: 'customers' | 'suppliers' | 'all' = 'all') => context.reconciliationService.reconcileStoredBalances({ scope, actorUserId: session.user.id })));
  ipcMain.handle('reports:reconcile-issue-action', withSessionBoundary((session, input: { actionType: 'sync_customer_balance' | 'sync_supplier_balance'; referenceId: string }) => context.reconciliationService.executeIssueAction({ ...input, actorUserId: session.user.id })));
  ipcMain.handle('reports:reconcile-issue-actions-batch', withSessionBoundary((session, actions: Array<{ actionType: 'sync_customer_balance' | 'sync_supplier_balance'; referenceId: string }>) => context.reconciliationService.executeManyIssueActions({ actions, actorUserId: session.user.id })));
}
