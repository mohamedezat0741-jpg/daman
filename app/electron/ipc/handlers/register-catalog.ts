import { PosSessionService } from '../../../server/services/pos-session.service.js';
import { dialog, ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers, saveGeneratedFile, saveGeneratedPdf } from '../shared.js';
import { repairTrackingService } from '../../../server/services/tracking/repair-tracking.service.js';

type BestPickRequest = string | { productId?: string | null; qty?: number | null };
type CompatibilitySuggestionsRequest = string | { productId?: string | null; threshold?: number | null; includeWarnings?: boolean | null };
type CompatibilityValidateRequest = { sourceProductId?: string | null; targetProductId?: string | null };

export function registerCatalogHandlers(context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { queryService, customerMemoryService, behavioralScoringService, customerInsightsService, couponEngineService, marketingCouponService, marketingOpportunityService, messageIntelligenceService, compatibilityService, locationService, productLocationService, retailIntelligenceHealthService, productMediaService, inventoryIoService, customerService, documentService, masterDataService, perfumeService, walletTransferService, serviceMachineService, financialControlService } = context;
  const posSessionService = new PosSessionService();
  const { withPermission, stampActor } = helpers;

  ipcMain.handle('dashboard:summary', withPermission('dashboard.view', () => queryService.getDashboardSummary()));
  ipcMain.handle('pos:context', withPermission('pos.view', (session) => posSessionService.getContext({ userId: session.user.id })));
  ipcMain.handle('pos:bootstrap', withPermission('pos.view', () => queryService.getPosBootstrap()));
  ipcMain.handle('products:list', withPermission('products.view', (_session, search = '') => queryService.listProducts(search)));
  ipcMain.handle('products:create', withPermission('products.create', (session, input) => masterDataService.createProduct(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:update', withPermission('products.edit', (session, input) => masterDataService.updateProduct(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:set-active', withPermission('products.edit', (session, input) => masterDataService.setProductActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:delete', withPermission('products.delete', (session, input) => masterDataService.deleteProduct(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:list-media', withPermission('products.view', (_session, productId: string) => productMediaService.listProductMedia(productId)));
  ipcMain.handle('products:add-media', withPermission('products.edit', (session, input) => productMediaService.addProductMedia(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:update-media-meta', withPermission('products.edit', (session, input) => productMediaService.updateProductMediaMeta(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:set-primary-media', withPermission('products.edit', (session, input) => productMediaService.setPrimaryMedia(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('products:delete-media', withPermission('products.edit', (session, input) => productMediaService.deleteProductMedia(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('compatibility.createProfile', withPermission('products.edit', (_session, input: Parameters<IpcRegisterContext['compatibilityService']['createCompatibilityProfile']>[0]) => compatibilityService.createCompatibilityProfile(input)));
  ipcMain.handle('compatibility.linkDevice', withPermission('products.edit', (_session, input: Parameters<IpcRegisterContext['compatibilityService']['linkDeviceToProfile']>[0]) => compatibilityService.linkDeviceToProfile(input)));
  ipcMain.handle('compatibility.linkProduct', withPermission('products.edit', (_session, input: Parameters<IpcRegisterContext['compatibilityService']['linkProductToProfile']>[0]) => compatibilityService.linkProductToProfile(input)));
  ipcMain.handle('compatibility.studio.overview', withPermission('compatibility.view', () => compatibilityService.getStudioOverview()));
  ipcMain.handle('compatibility.studio.devices', withPermission('compatibility.view', (_session, input = {}) => compatibilityService.listDeviceRegistry(input as any)));
  ipcMain.handle('compatibility.studio.upsertDevice', withPermission('compatibility.manage', (session, input) => compatibilityService.upsertDeviceRegistry({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.profiles', withPermission('compatibility.view', (_session, input = {}) => compatibilityService.listCompatibilityProfiles(input as any)));
  ipcMain.handle('compatibility.studio.rules', withPermission('compatibility.view', (_session, input = {}) => compatibilityService.listCompatibilityRules(input as any)));
  ipcMain.handle('compatibility.studio.createRule', withPermission('compatibility.manage', (session, input) => compatibilityService.createCompatibilityRule({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.updateRule', withPermission('compatibility.manage', (session, input) => compatibilityService.updateCompatibilityRule({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.approveRule', withPermission('compatibility.approve', (session, input) => compatibilityService.approveCompatibilityRule({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.conflicts', withPermission('compatibility.view', (_session, input = {}) => compatibilityService.listCompatibilityConflicts(input as any)));
  ipcMain.handle('compatibility.studio.scanConflicts', withPermission('compatibility.manage', (session, input = {}) => compatibilityService.scanCompatibilityConflicts({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.resolveConflict', withPermission('compatibility.approve', (session, input) => compatibilityService.resolveCompatibilityConflict({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.rebuildGraph', withPermission('compatibility.manage', (session) => compatibilityService.rebuildProductGraph({ actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.graphRuntime', withPermission('compatibility.view', (_session, input: { productId?: string; depth?: number; includeBlocked?: boolean }) => compatibilityService.getProductGraphRuntime(String(input?.productId ?? ''), input)));
  ipcMain.handle('compatibility.studio.shortestPath', withPermission('compatibility.view', (_session, input: { sourceProductId?: string; targetProductId?: string }) => compatibilityService.shortestProductPath(String(input?.sourceProductId ?? ''), String(input?.targetProductId ?? ''))));
  ipcMain.handle('compatibility.studio.saleCheck', withPermission('compatibility.view', (_session, input: { productIds?: string[] }) => compatibilityService.validateSaleRuntime(Array.isArray(input?.productIds) ? input.productIds : [])));
  ipcMain.handle('compatibility.studio.importPreview', withPermission('compatibility.manage', (session, input) => compatibilityService.analyzeCompatibilityImport({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.importApply', withPermission('compatibility.manage', (session, input) => compatibilityService.applyCompatibilityImport({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.rollback', withPermission('compatibility.approve', (session, input) => compatibilityService.rollbackCompatibilityChange({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('compatibility.studio.maintenance', withPermission('compatibility.manage', (session) => compatibilityService.runGovernanceMaintenance({ actorUserId: session.user.id })));
  ipcMain.handle('compatibility.getProductSuggestions', withPermission('products.view', (_session, input: string | { productId?: string | null }) => {
    const productId = typeof input === 'string' ? input : String(input?.productId ?? '');
    return compatibilityService.getCompatibleProducts(productId);
  }));
  ipcMain.handle('compatibility.getSuggestions', withPermission('products.view', (_session, input: CompatibilitySuggestionsRequest) => {
    const productId = typeof input === 'string' ? input : String(input?.productId ?? '');
    const threshold = typeof input === 'string' ? null : input?.threshold ?? null;
    const includeWarnings = typeof input === 'string' ? false : Boolean(input?.includeWarnings);
    return compatibilityService.getCompatibleProducts(productId, { threshold, includeWarnings });
  }));
  ipcMain.handle('compatibility.resolveGraph', withPermission('products.view', (_session, productId: string) => compatibilityService.resolveCompatibilityGraph(String(productId))));
  ipcMain.handle('compatibility.getHealth', withPermission('products.view', () => retailIntelligenceHealthService.getSummary()));
  ipcMain.handle('compatibility.validatePair', withPermission('products.view', (_session, sourceProductId: string, targetProductId: string) => compatibilityService.validatePair(sourceProductId, targetProductId)));
  ipcMain.handle('compatibility.validate', withPermission('products.view', (_session, input: CompatibilityValidateRequest) => {
    return compatibilityService.validatePair(String(input?.sourceProductId ?? ''), String(input?.targetProductId ?? ''));
  }));
  ipcMain.handle('retail.health.getSummary', withPermission('inventory.view', () => retailIntelligenceHealthService.getSummary()));
  ipcMain.handle('locations.getTree', withPermission('inventory.view', () => locationService.getLocationTree()));
  ipcMain.handle('locations.create', withPermission('inventory.adjust', (_session, input: Parameters<IpcRegisterContext['locationService']['createLocation']>[0]) => locationService.createLocation(input)));
  ipcMain.handle('locations.assignProduct', withPermission('inventory.adjust', (session, input: Parameters<IpcRegisterContext['productLocationService']['assignProductLocation']>[0]) => productLocationService.assignProductLocation({ ...input, actorUserId: session.user.id })));
  ipcMain.handle('locations.transferProduct', withPermission('inventory.adjust', (session, input: Parameters<IpcRegisterContext['productLocationService']['transferProductLocation']>[0]) => productLocationService.transferProductLocation({ ...input, actorUserId: session.user.id })));
  ipcMain.handle('locations.getProductLocations', withPermission('inventory.view', (_session, productId: string) => productLocationService.getProductLocations(productId)));
  ipcMain.handle('locations.getBestPick', withPermission('inventory.view', (_session, input: BestPickRequest) => {
    const productId = typeof input === 'string' ? input : String(input?.productId ?? '');
    const qty = typeof input === 'string' ? 1 : Number(input?.qty ?? 1);
    return productLocationService.getBestPickLocation(productId, qty);
  }));
  ipcMain.handle('products:pick-media', withPermission('products.edit', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'اختر صور المنتج أو فيديو قصير', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'mov'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return { canceled: false, files: filePaths };
  }));
  ipcMain.handle('products:analyze-import-dialog', withPermission('products.edit', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'فحص ملف أو ملفات المنتجات', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return inventoryIoService.analyzeProductsImportFromFiles(filePaths);
  }));
  ipcMain.handle('products:import-dialog', withPermission('products.edit', async (session, _actorUserId: string) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'استيراد ملف أو ملفات المنتجات', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return inventoryIoService.importProductsFromFiles(filePaths, session.user.id);
  }));
  // Phase 115I-1: shared import session — analyze picks files ONCE and caches them under an importSessionId;
  // execute runs ONLY that cached session (no new picker), so the executed files == the reviewed files.
  ipcMain.handle('products:analyze-import-session', withPermission('products.edit', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'فحص ملف أو ملفات المنتجات (جلسة معاينة)', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm', 'xls'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return inventoryIoService.analyzeImportSession(filePaths);
  }));
  ipcMain.handle('products:import-session', withPermission('products.edit', (session, importSessionId: string) => inventoryIoService.executeImportSession(importSessionId, session.user.id)));
  // Phase 116B: image-attach session — pick once (server caches paths), match to products by SKU/barcode,
  // then attach ONLY the cached files after approval. File paths never cross to the renderer; execute opens
  // no picker and accepts only a session id + approved mapping ids.
  ipcMain.handle('products:analyze-image-attach-session', withPermission('products.edit', async (session) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'اختر صور المنتجات للربط (جلسة)', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return productMediaService.analyzeImageAttachSession(filePaths, session.user.id);
  }));
  ipcMain.handle('products:execute-image-attach-session', withPermission('products.edit', (session, input: { imageAttachSessionId: string; approvedMappingIds: string[] }) => productMediaService.executeImageAttachSession(input.imageAttachSessionId, input.approvedMappingIds, session.user.id)));
  ipcMain.handle('products:export-inventory', withPermission('inventory.view', async (session, _actorUserId: string) => {
    const defaultPath = `inventory-count-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const { canceled, filePath } = await dialog.showSaveDialog({ title: 'تصدير الجرد الاحترافي', defaultPath, filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (canceled || !filePath) return { canceled: true };
    return inventoryIoService.exportInventoryWorkbook(session.user.id, filePath);
  }));

  ipcMain.handle('customers:list', withPermission('customers.view', (_session, filters = '') => queryService.listCustomers(filters)));
  ipcMain.handle('categories:list', withPermission('categories.view', () => queryService.listCategories()));
  ipcMain.handle('customers:details', withPermission('customers.view', (_session, customerId: string) => queryService.getCustomerDetails(customerId)));
  ipcMain.handle('customers:create', withPermission('customers.create', (session, input) => customerService.createCustomer(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:update', withPermission('customers.edit', (session, input) => customerService.updateCustomer(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:set-active', withPermission('customers.edit', (session, input) => customerService.setCustomerActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:add-payment', withPermission('customers.add_payment', (session, input) => customerService.addCustomerPayment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:adjust-loyalty', withPermission('customers.adjust_loyalty', (session, input) => customerService.adjustLoyalty(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('customers:statement-pdf', withPermission('customers.view', async (session, customerId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportCustomerStatementPdf(customerId, session.user.id))));

  ipcMain.handle('categories:create', withPermission('categories.create', (session, input) => masterDataService.createCategory(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('suppliers:create', withPermission('suppliers.create', (session, input) => masterDataService.createSupplier(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('terminals:create', withPermission('terminals.create', (session, input) => masterDataService.createTerminal(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallets:transfer', withPermission('wallet_transfers.create', (session, input) => masterDataService.transferWallet(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('repairs:create', withPermission('repairs.create', (session, input) => {
    const result = masterDataService.createRepair(stampActor(session, input, ['actorUserId']));
    // Phase 103B: post-create, non-financial. Attach a public tracking code so the repair receipt QR
    // renders. ensureTrackingCode writes ONLY repairs.public_tracking_code; failure is non-fatal and
    // never blocks the (already-created) repair.
    try {
      if (result?.repairId) {
        return { ...result, publicTrackingCode: repairTrackingService.ensureTrackingCode(result.repairId) };
      }
    } catch (error) {
      console.warn('[tracking] failed to attach repair public tracking code', error);
    }
    return result;
  }));
  ipcMain.handle('repairs:change-status', withPermission('repairs.edit_status', (session, input) => masterDataService.changeRepairStatus(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('repairs:add-payment', withPermission('repairs.collect_payment', (session, input) => masterDataService.addRepairPayment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('marketing:create', withPermission('marketing.manage', (session, input) => masterDataService.createCampaign(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('marketing:update-status', withPermission('marketing.manage', (session, input) => masterDataService.updateCampaignStatus(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('marketing:execute', withPermission('marketing.manage', (session, input) => masterDataService.executeCampaign(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('settings:update', withPermission('settings.manage', (session, input) => masterDataService.updateSetting(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('suppliers:list', withPermission('suppliers.view', () => queryService.listSuppliers()));
  ipcMain.handle('suppliers:statement', withPermission('suppliers.view', (_session, supplierId: string) => queryService.getSupplierStatement(supplierId)));
  ipcMain.handle('suppliers:statement-pdf', withPermission('suppliers.view', async (session, supplierId: string, _actorUserId: string) => saveGeneratedPdf(await documentService.exportSupplierStatementPdf(supplierId, session.user.id))));
  ipcMain.handle('wallets:list', withPermission('wallet_transfers.view', () => queryService.listWallets()));
  ipcMain.handle('terminals:list', withPermission('terminals.view', () => queryService.listTerminals()));
  ipcMain.handle('expenses:list', withPermission('expenses.view', (session) => queryService.listExpenses(session.user.id)));
  ipcMain.handle('cashbox:overview', withPermission('cashbox.view', () => queryService.getCashboxOverview()));
  ipcMain.handle('main-cashbox:overview', withPermission('cashbox.view', () => queryService.getMainCashboxOverview()));
  ipcMain.handle('drawer:overview', withPermission('cashbox.view', () => queryService.getDrawerSettlementOverview()));
  ipcMain.handle('perfumes:overview', withPermission('perfumes.view', (session) => queryService.getPerfumeOverview(session.user.id)));
  ipcMain.handle('perfumes:create-brand', withPermission('perfumes.manage_catalog', (session, input) => perfumeService.createBrand(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-brand', withPermission('perfumes.manage_catalog', (session, input) => perfumeService.updateBrand(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-item', withPermission('perfumes.create', (session, input) => perfumeService.createPerfume(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-size', withPermission('perfumes.manage_catalog', (session, input) => perfumeService.createPerfumeSize(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-packaging-batch', withPermission('perfumes.manage_packaging', (session, input) => perfumeService.createPackagingBatch(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-supply-document', withPermission('perfumes.manage_purchases', (session, input) => perfumeService.createSupplyDocument(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:add-supply-document-line', withPermission('perfumes.manage_purchases', (session, input) => perfumeService.addSupplyDocumentLine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-supply-document-line', withPermission('perfumes.manage_purchases', (session, input) => perfumeService.deleteSupplyDocumentLine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:post-supply-document', withPermission('perfumes.manage_purchases', (session, input) => perfumeService.postSupplyDocument(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-packaging-batch', withPermission('perfumes.manage_packaging', (session, input) => perfumeService.updatePackagingBatch(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-packaging-batch', withPermission('perfumes.manage_packaging', (session, input) => perfumeService.deletePackagingBatch(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-raw-material', withPermission('perfumes.manage_raw_materials', (session, input) => perfumeService.createRawMaterial(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:analyze-raw-materials-import-dialog', withPermission('perfumes.manage_raw_materials', async (_session, defaultMaterialType) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'فحص ملف خامات العطور', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Import files', extensions: ['xlsx', 'xlsm', 'csv'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return perfumeService.analyzeRawMaterialsImportFromFiles(filePaths, defaultMaterialType);
  }));
  ipcMain.handle('perfumes:import-raw-materials-dialog', withPermission('perfumes.manage_raw_materials', async (session, input: { defaultMaterialType?: 'oil' | 'alcohol' | 'fixative' | 'other'; actorUserId?: string }) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title: 'استيراد خامات العطور', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Import files', extensions: ['xlsx', 'xlsm', 'csv'] }] });
    if (canceled || !filePaths.length) return { canceled: true };
    return perfumeService.importRawMaterialsFromFiles(filePaths, input?.defaultMaterialType, session.user.id);
  }));
  ipcMain.handle('perfumes:export-raw-materials-template', withPermission('perfumes.manage_raw_materials', async (session, _actorUserId: string) => saveGeneratedFile(await perfumeService.exportRawMaterialsTemplate(session.user.id), [{ name: 'Excel', extensions: ['xlsx'] }])));
  ipcMain.handle('perfumes:bulk-import-raw-materials', withPermission('perfumes.manage_raw_materials', (session, input) => perfumeService.bulkImportRawMaterials(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:save-formula', withPermission('perfumes.manage_formula', (session, input) => perfumeService.saveFormula(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:create-recommendation', withPermission('perfumes.manage_recommendations', (session, input) => perfumeService.createRecommendation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-item', withPermission('perfumes.edit', (session, input) => perfumeService.updatePerfume(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:set-item-active', withPermission('perfumes.edit', (session, input) => perfumeService.setPerfumeActive(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-item', withPermission('perfumes.edit', (session, input) => perfumeService.deletePerfume(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-size', withPermission('perfumes.manage_catalog', (session, input) => perfumeService.updatePerfumeSize(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-size', withPermission('perfumes.manage_catalog', (session, input) => perfumeService.deletePerfumeSize(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:update-raw-material', withPermission('perfumes.manage_raw_materials', (session, input) => perfumeService.updateRawMaterial(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-raw-material', withPermission('perfumes.manage_raw_materials', (session, input) => perfumeService.deleteRawMaterial(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:delete-recommendation', withPermission('perfumes.manage_recommendations', (session, input) => perfumeService.deleteRecommendation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:auto-recommendations', withPermission('perfumes.manage_recommendations', (session, input) => perfumeService.generateAutoRecommendations(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('perfumes:reports-csv', withPermission('perfumes.export_reports', async (session, _actorUserId: string) => saveGeneratedFile(await documentService.exportPerfumeReportsCsv(session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('perfumes:reports-pdf', withPermission('perfumes.export_reports', async (session, _actorUserId: string) => saveGeneratedPdf(await documentService.exportPerfumeReportsPdf(session.user.id))));

  ipcMain.handle('repairs:list', withPermission('repairs.view', () => queryService.listRepairs()));
  ipcMain.handle('marketing:list', withPermission('marketing.view', () => queryService.listCampaigns()));
  ipcMain.handle('marketing:estimate-audience', withPermission('marketing.view', (_session, segmentJson) => queryService.estimateCampaignAudience(String(segmentJson ?? '{}'))));
  ipcMain.handle('marketing.getCustomerMemoryList', withPermission('marketing.view', (_session, filters = {}) => customerMemoryService.getCustomerMemoryList(filters ?? {})));
  ipcMain.handle('marketing.getCustomerMemory', withPermission('marketing.view', (_session, customerId: string) => customerMemoryService.getCustomerMemory(customerId)));
  ipcMain.handle('marketing.refreshCustomerMemory', withPermission('marketing.manage', () => customerMemoryService.refreshCustomerMemory()));
  ipcMain.handle('marketing.getBehavioralScore', withPermission('marketing.view', (_session, customerId: string) => behavioralScoringService.calculateBehavioralScore(customerId)));
  ipcMain.handle('marketing.getAllBehavioralScores', withPermission('marketing.view', () => behavioralScoringService.calculateAllBehavioralScores()));
  ipcMain.handle('marketing.getCustomerIntelligenceProfile', withPermission('marketing.view', (_session, customerId: string) => customerInsightsService.getCustomerIntelligenceProfile(customerId)));
  ipcMain.handle('marketing.getAllCustomerIntelligenceProfiles', withPermission('marketing.view', (_session, filters = {}) => customerInsightsService.getAllCustomerIntelligenceProfiles(filters ?? {})));
  ipcMain.handle('marketing.generateCoupon', withPermission('marketing.view', (session, input) => marketingCouponService.autoGenerateCouponForCustomer({
    customerId: String((input as any).customerId),
    goal: String((input as any).goal) as any,
    campaignId: input?.campaignId ? String((input as any).campaignId) : null,
    actorUserId: session.user.id
  })));
  ipcMain.handle('marketing.getCouponRecommendations', withPermission('marketing.view', (_session, filters = {}) => couponEngineService.getCouponRecommendations(filters as any)));
  ipcMain.handle('marketing.getCustomerCoupons', withPermission('marketing.view', (_session, customerId: string) => marketingCouponService.getCustomerCoupons(customerId)));
  ipcMain.handle('marketing.activateCoupon', withPermission('marketing.manage', (session, input: { couponId: string }) => marketingCouponService.activateCoupon({ couponId: input.couponId, actorUserId: session.user.id })));
  ipcMain.handle('marketing.getGrowthOverview', withPermission('marketing.view', (_session, input: {
    customerIds?: string[];
    audienceSampleIds?: string[];
    audienceCount?: number;
    audienceReason?: string;
    couponCustomerId?: string | null;
    couponGoal?: any;
  } = {}) => {
    const customerIds = Array.isArray(input.customerIds) ? input.customerIds.map(String).filter(Boolean) : [];
    const audienceSampleIds = Array.isArray(input.audienceSampleIds) ? input.audienceSampleIds.map(String).filter(Boolean) : [];
    const baseProfiles = customerIds.length
      ? customerIds
          .map((customerId) => customerInsightsService.getCustomerIntelligenceProfile(customerId))
          .filter((item): item is NonNullable<typeof item> => Boolean(item))
      : customerInsightsService.getAllCustomerIntelligenceProfiles({ page: 1, pageSize: 40 });
    const audienceProfiles = audienceSampleIds.length
      ? baseProfiles.filter((item) => audienceSampleIds.includes(item.customerId))
      : baseProfiles;
    const couponCustomerId = input.couponCustomerId ? String(input.couponCustomerId) : null;
    const safeCouponCustomerId = couponCustomerId && baseProfiles.some((item) => item.customerId === couponCustomerId)
      ? couponCustomerId
      : null;
    return marketingOpportunityService.buildGrowthOverview({
      profiles: baseProfiles,
      audienceProfiles,
      audienceCount: Number(input.audienceCount ?? audienceProfiles.length ?? 0),
      audienceReason: String(input.audienceReason ?? ''),
      couponCustomerId: safeCouponCustomerId,
      couponGoal: input.couponGoal
    });
  }));
  ipcMain.handle('marketing.generateSmartMessage', withPermission('marketing.view', (session, input) => messageIntelligenceService.generateMessageForCustomer({ ...(input as any), actorUserId: session.user.id })));
  ipcMain.handle('marketing.queueSmartMessage', withPermission('marketing.manage', (session, input) => messageIntelligenceService.queueSmartWhatsAppMessage(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:overview', withPermission('wallet_transfers.view', (session) => queryService.getWalletTransfersOverview(session.user.id)));
  ipcMain.handle('wallet-transfers:settlement', withPermission('wallet_transfers.view', (session, filters = {}) => queryService.getWalletTransferSettlement(filters, session.user.id)));
  ipcMain.handle('wallet-transfers:settlement-csv', withPermission('wallet_transfers.export', async (session, filters = {}) => saveGeneratedFile(await documentService.exportWalletTransferSettlementCsv(filters, session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('wallet-transfers:settlement-pdf', withPermission('wallet_transfers.export', async (session, filters = {}) => saveGeneratedPdf(await documentService.exportWalletTransferSettlementPdf(filters, session.user.id))));
  ipcMain.handle('wallet-transfers:create-operation', withPermission('wallet_transfers.create', (session, input) => walletTransferService.createOperation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:create-wallet', withPermission('wallet_transfers.create', (session, input) => walletTransferService.createWallet(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:reverse', withPermission('wallet_transfers.reverse', (session, input: { operationId: string; note?: string }) => financialControlService.executeReversal({ targetType: 'wallet_transfer', targetId: String(input?.operationId ?? ''), note: String(input?.note ?? '').trim() || undefined, actorUserId: session.user.id })));
  ipcMain.handle('wallet-transfers:unlock-wallet', withPermission('wallet_transfers.unlock_wallet', (session, input: { walletId: string; resetUsedAmount?: boolean }) => walletTransferService.unlockWallet({ walletId: String(input?.walletId ?? ''), resetUsedAmount: Boolean(input?.resetUsedAmount), actorUserId: session.user.id })) );
  ipcMain.handle('wallet-transfers:update-wallet', withPermission('wallet_transfers.edit', (session, input) => walletTransferService.updateWallet(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('wallet-transfers:set-wallet-active', withPermission('wallet_transfers.edit', (session, input: { walletId: string; isActive: boolean }) => walletTransferService.setWalletActive({ walletId: String(input?.walletId ?? ''), isActive: Boolean(input?.isActive), actorUserId: session.user.id })));
  ipcMain.handle('wallet-transfers:delete-wallet', withPermission('wallet_transfers.delete', (session, input: { walletId: string }) => walletTransferService.deleteWallet({ walletId: String(input?.walletId ?? ''), actorUserId: session.user.id })));

  ipcMain.handle('service-machines:overview', withPermission('service_machines.view', (session) => queryService.getServiceMachinesOverview(session.user.id)));
  ipcMain.handle('service-machines:report', withPermission('service_machines.view', (session, filters = {}) => queryService.getServiceMachinesReport(filters, session.user.id)));
  ipcMain.handle('service-machines:report-csv', withPermission('service_machines.export', async (session, filters = {}) => saveGeneratedFile(await documentService.exportServiceMachinesReportCsv(filters, session.user.id), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('service-machines:report-pdf', withPermission('service_machines.export', async (session, filters = {}) => saveGeneratedPdf(await documentService.exportServiceMachinesReportPdf(filters, session.user.id))));
  ipcMain.handle('service-machines:create', withPermission('service_machines.create', (session, input) => serviceMachineService.createMachine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:update', withPermission('service_machines.edit', (session, input) => serviceMachineService.updateMachine(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:set-active', withPermission('service_machines.archive', (session, input: { machineId: string; isActive: boolean }) => serviceMachineService.setMachineActive({ machineId: String(input?.machineId ?? ''), isActive: Boolean(input?.isActive), actorUserId: session.user.id })));
  ipcMain.handle('service-machines:delete', withPermission('service_machines.delete', (session, input: { machineId: string }) => serviceMachineService.deleteMachine({ machineId: String(input?.machineId ?? ''), actorUserId: session.user.id })));
  ipcMain.handle('service-machines:recharge', withPermission('service_machines.recharge', (session, input) => serviceMachineService.recharge(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:sell', withPermission('service_machines.sell', (session, input) => serviceMachineService.sellService(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:sell-pos-payment', withPermission('service_machines.sell', (session, input) => serviceMachineService.sellServiceForPosPayment(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:reconcile', withPermission('service_machines.settle', (session, input) => serviceMachineService.createReconciliation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:reconcile-approve', withPermission('service_machines.settle', (session, input) => serviceMachineService.approveMachineReconciliation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:reconcile-reject', withPermission('service_machines.settle', (session, input) => serviceMachineService.rejectMachineReconciliation(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:replay-approved-intelligence', withPermission('fraud_risk.resolve', (session, input: { logId: string }) => serviceMachineService.replayApprovedIntelligenceAction({ logId: String(input?.logId ?? ''), actorUserId: session.user.id })));
  ipcMain.handle('service-machines:settle-agent', withPermission('service_machines.settle', (session, input) => serviceMachineService.settleAgent(stampActor(session, input, ['actorUserId']))));
  ipcMain.handle('service-machines:reverse', withPermission('service_machines.reverse', (session, input: { transactionId: string; note?: string }) => financialControlService.executeReversal({ targetType: 'service_machine_transaction', targetId: String(input?.transactionId ?? ''), note: String(input?.note ?? '').trim() || undefined, actorUserId: session.user.id })));
  ipcMain.handle('service-machines:reverse-settlement', withPermission('service_machines.reverse', (session, input: { settlementId: string; note?: string }) => serviceMachineService.reverseSettlement({ settlementId: String(input?.settlementId ?? ''), note: String(input?.note ?? '').trim() || undefined, actorUserId: session.user.id })));

  ipcMain.handle('reports:overview', withPermission('reports.view', (session, filters: unknown = {}) => queryService.getReportsOverview(filters as any)));
  ipcMain.handle('reports:finance', withPermission('reports.view', (session, filters: unknown = {}) => queryService.getFinanceOverview(filters as any)));
  ipcMain.handle('reports:finance-pdf', withPermission('reports.export', async (session, filters: unknown = {}, _actorUserId?: string) => documentService.exportFinanceOverviewPdf(session.user.id, filters as any)));
  ipcMain.handle('reports:consistency-review', withPermission('reports.view', (session, filters: unknown = {}) => queryService.getFinancialConsistencyReview(filters as any)));
  ipcMain.handle('reports:consistency-csv', withPermission('reports.export', async (session, filters: unknown = {}, _actorUserId?: string) => saveGeneratedFile(await documentService.exportFinancialConsistencyCsv(session.user.id, filters as any), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('reports:overview-csv', withPermission('reports.export', async (session, filters: unknown = {}) => saveGeneratedFile(await documentService.exportReportsOverviewCsv(session.user.id, filters as any), [{ name: 'CSV', extensions: ['csv'] }])));
  ipcMain.handle('reports:overview-pdf', withPermission('reports.export', async (session, filters: unknown = {}, _actorUserId?: string) => saveGeneratedFile(await documentService.exportReportsOverviewPdf(session.user.id, filters as any), [{ name: 'PDF', extensions: ['pdf'] }])));
  ipcMain.handle('reports:drilldown', withPermission('reports.view', (session, metricKey: string, filters: unknown = {}) => queryService.getReportDrilldown(metricKey as any, filters as any)));
  ipcMain.handle('reports:reconcile-safe-balances', withPermission('financial_control.manage', (session, scope: 'customers' | 'suppliers' | 'all' = 'all') => context.reconciliationService.reconcileStoredBalances({ scope, actorUserId: session.user.id })));
  ipcMain.handle('reports:reconcile-issue-action', withPermission('financial_control.manage', (session, input: { actionType: 'sync_customer_balance' | 'sync_supplier_balance'; referenceId: string }) => context.reconciliationService.executeIssueAction({ ...input, actorUserId: session.user.id })));
  ipcMain.handle('reports:reconcile-issue-actions-batch', withPermission('financial_control.manage', (session, actions: Array<{ actionType: 'sync_customer_balance' | 'sync_supplier_balance'; referenceId: string }>) => context.reconciliationService.executeManyIssueActions({ actions, actorUserId: session.user.id })));
}
