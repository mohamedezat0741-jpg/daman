import type {
  QueryResult,
  QueryListResult,
  GenericQuery,
  GenericListQuery,
  SaveFileResult,
  SaveFileQuery,
  ReconcileActionType,
  ReconcileScope,
  SeverityLevel,
  CustomerBalanceState,
  CustomerActivityState,
  CustomerLoyaltyState,
  WalletTransferDirection,
  PrintProfile,
  PrintTemplateName,
  PrintDocumentKind,
  PrintableSaleLine,
  PrintableSalePayment,
  SaleReceiptPayload,
  HtmlPrintRequest,
  PrintJobDescriptor,
  PrinterDeviceInfo,
  PrintPreflightReport,
  PrintConfigSetting,
  BarcodeLabelItem,
  BarcodeSheetPrintPayload,
  PerfumeLabelPrintPayload,
  RepairOrderPrintPayload,
  WalletTransferPrintPayload,
  DrawerSettlementPrintPayload,
  PrintDocumentRequest,
} from './ipc-core.js';
import type {
  CustomerRow,
  CustomersListSummary,
  CustomersListResponse,
  CustomerLedgerEntry,
  CustomerLoyaltyEntry,
  CustomerSaleEntry,
  CustomerSalesStats,
  CustomerAging,
  CustomerTimelineEntry,
  CustomerDetailsPayload,
  WalletCommissionMode,
  WalletTransferWalletRow,
  WalletTransferOperationRow,
  WalletTransfersOverview,
  WalletTransferSettlementFilters,
  WalletTransferSettlementWalletBucket,
  WalletTransferSettlementCashboxBucket,
  WalletTransferSettlementPayload,
  SaleListRow,
  SaleDetailsSaleRow,
  ReturnableSaleItem,
  SaleDetailsPayload,
  RefundMethod,
} from './ipc-customer-sales.js';
import type {
  ServiceMachineRow,
  ServiceMachineTransactionRow,
  ServiceMachineSettlementRow,
  ServiceMachinesSummary,
  ServiceMachinesReportFilters,
  ServiceMachinesReportOperationRow,
  ServiceMachinesReportBreakdownRow,
  ServiceMachinesReportMachineBucket,
  ServiceMachinesReportCashboxBucket,
  ServiceMachinesReportPayload,
  ServiceMachinesOverview,
  CashboxRow,
  CashboxMovementRow,
  CashboxOverview,
  MainCashboxRow,
  MainCashboxTransferRow,
  MainCashboxOverview,
  DrawerSessionRow,
  DrawerMovementRow,
  DrawerBalanceBreakdown,
  DrawerReconciliationRow,
  DrawerOverview,
} from './ipc-service-machines.js';
import type {
  DocumentOutputLog,
  InvoiceArchiveDocumentRow,
  InvoiceArchiveSummary,
  InvoiceArchiveOverview,
  ArchiveDocumentHeader,
  ArchiveDocumentLine,
  ArchiveDocumentPayment,
  ArchiveDocumentDetail,
  SupplierLedgerEntry,
  SupplierListRow,
  SuppliersOverview,
  SupplierStatementPurchase,
  SupplierStatementPayload,
  PurchasePaymentMethod,
  SupplierReturnRefundMethod,
  PurchaseStatus,
  PurchaseSupplierRow,
  PurchaseProductRow,
  PurchaseOverviewRow,
  SupplierReturnOverviewRow,
  PurchasesOverview,
  PurchaseDetailsHeader,
  PurchaseDetailsLine,
  PurchaseDetailsPayment,
  PurchaseReturnDetailsRow,
  PurchaseDetailsPayload,
  StockCountProductRow,
  StockCountSessionRow,
  StockCountOverview,
  StockCountSessionLine,
  StockCountSessionDetail,
  StockCountSessionMutationResult,
} from './ipc-document-purchase.js';
import type {
  AuthLoginInput,
  WalletTransferCreateOperationInput,
  WalletTransferCreateWalletInput,
  WalletTransferDeleteWalletInput,
  WalletTransferReverseInput,
  WalletTransferSetWalletActiveInput,
  WalletTransferUnlockWalletInput,
  WalletTransferUpdateWalletInput,
  ServiceMachineCreateInput,
  ServiceMachineUpdateInput,
  ServiceMachineSetActiveInput,
  ServiceMachineDeleteInput,
  ServiceMachineRechargeInput,
  ServiceMachineSellInput,
  ServiceMachineSettleAgentInput,
  ServiceMachineReverseTransactionInput,
  ServiceMachineReverseSettlementInput,
  ProductMediaAddInput,
  ProductMediaUpdateMetaInput,
  ProductMediaSetPrimaryInput,
  ProductMediaDeleteInput,
  WalletTransferBetweenWalletsInput,
  TerminalCreateInput,
  ExpenseCategoryCreateInput,
  ExpenseCreateInput,
  PurchaseCreateInput,
  PurchaseUpdateDraftInput,
  PurchaseCancelDraftInput,
  PurchaseAddPaymentInput,
  PurchasePostInput,
  SupplierReturnCreateInput,
  StockCountCreateInput,
  StockCountUpdateInput,
  StockCountApproveInput,
  StockCountRecountInput,
  StockCountPostInput,
  SaleCreateInput,
  SaleReturnCreateInput,
  RepairCreateInput,
  RepairChangeStatusInput,
  RepairAddPaymentInput,
  TreasuryAdjustmentCreateInput,
  PartnerAdjustmentCreateInput,
  TransferToMainCashboxInput,
  OpenDrawerInput,
  CloseDrawerInput,
  ProductCatalogSetActiveInput,
  ProductCatalogDeleteInput,
  CustomerCreateInput,
  CustomerUpdateInput,
  CustomerSetActiveInput,
  CustomerAddPaymentInput,
  CustomerAdjustLoyaltyInput,
  CategoryCreateInput,
  SupplierCreateInput,
  BarcodeConfigSaveInput,
  BarcodeGenerateMissingInput,
  BarcodeBuildLabelsInput,
  SalesStaffCreateInput,
  SettingUpdateInput,
  AdminCreateUserInput,
  AdminUpdateUserInput,
  AdminSetUserActiveInput,
  AdminSetUserPasswordInput,
  AdminSetUserRolesInput,
  AdminSetRolePermissionsInput,
  MarketingCreateCampaignInput,
  MarketingUpdateCampaignStatusInput,
  MarketingExecuteCampaignInput,
  WhatsAppSaveTemplateInput,
  WhatsAppDeleteTemplateInput,
  WhatsAppQueueMessageInput,
  WhatsAppQueueItemActionInput,
  WhatsAppSendMessageInput,
  DeveloperAssistantDiscoverInput,
  DeveloperAssistantRunInput,
} from './ipc-inputs.js';

export * from './ipc-core.js';
export * from './ipc-customer-sales.js';
export * from './ipc-service-machines.js';
export * from './ipc-document-purchase.js';
export * from './ipc-inputs.js';

export interface LoyaltyConfig {
  enabled: boolean;
  amountPerPoint: number;
  pointValue: number;
}

export interface LoyaltyTopCustomerRow {
  id: string;
  name: string;
  loyaltyPoints: number;
  balance: number;
}

export interface LoyaltyLedgerRow {
  id: string;
  customerName: string;
  entryType: string;
  pointsDelta: number;
  pointsAfter: number;
  reason?: string | null;
  refType?: string | null;
  createdAt: string;
}

export interface LoyaltyTotals {
  earned: number;
  redeemed: number;
}

export interface LoyaltyOverview {
  config: LoyaltyConfig;
  topCustomers: LoyaltyTopCustomerRow[];
  recentLedger: LoyaltyLedgerRow[];
  totals: LoyaltyTotals;
}

export interface WhatsAppStatus {
  state: string;
  connected: boolean;
  qrCodeDataUrl: string | null;
  lastQrAt: string | null;
  lastError: string | null;
  sessionName: string;
  autoStart: boolean;
  enabled: boolean;
  headless: boolean;
  me: string | null;
  info: string;
  dependencyReady: boolean;
}

export interface WhatsAppLogRow {
  id: string;
  entityType: string;
  recipientName?: string | null;
  recipientPhone: string;
  messageType: string;
  messageBody: string;
  status: string;
  errorMessage?: string | null;
  createdAt: string;
  sentAt?: string | null;
}

export interface WhatsAppTemplateRow {
  id: string;
  code: string;
  name: string;
  bodyText: string;
  isActive: number;
  updatedAt: string;
}

export interface WhatsAppQueueRow {
  id: string;
  recipientName?: string | null;
  recipientPhone: string;
  messageType: string;
  queuedAt: string;
  status: string;
  attemptsCount?: number;
  processedAt?: string | null;
  lastError?: string | null;
}

export interface WhatsAppQueueOverview {
  stats: Array<{ status: string; count: number }>;
  pending: WhatsAppQueueRow[];
  pendingCount: number;
  processingCount: number;
  sentCount: number;
  failedCount: number;
}

export interface WhatsAppProcessResult {
  processed: number;
  results: Array<{ queueId: string; ok: boolean; error?: string; status?: string }>;
}

export interface AppGeneralSetting {
  companyName?: string;
  currency?: string;
  locale?: string;
  direction?: string;
}

export interface CompanyProfileSetting {
  companyName?: string;
  branchName?: string;
  phone?: string;
  address?: string;
  logoPath?: string;
  websiteUrl?: string;
}

export interface SalesPolicySetting {
  allowNegativeStock?: boolean;
  defaultReceiptProfile?: string;
  requireCustomerForReturn?: boolean;
  allowNegativeCashbox?: boolean;
  allowNegativeWallet?: boolean;
  allowCustomerOverpayment?: boolean;
  allowRepairOverpayment?: boolean;
  allowPurchaseOverpayment?: boolean;
  blockInactiveCustomerSales?: boolean;
}

export interface WhatsAppConfigSetting {
  enabled?: boolean;
  autoStart?: boolean;
  headless?: boolean;
  sessionName?: string;
  browserExecutablePath?: string;
  testPhone?: string;
  testMessage?: string;
}


export interface DashboardRecentSale {
  invoiceNo: string;
  total: number;
  createdAt: string;
}

export interface DashboardSummary {
  todaySalesTotal: number;
  todayReturnsTotal: number;
  todayExpensesTotal: number;
  todayNetOperational: number;
  todayInvoicesCount: number;
  lowStockCount: number;
  walletBalanceTotal: number;
  cashboxBalanceTotal: number;
  mainCashboxBalanceTotal: number;
  customerBalanceTotal: number;
  recentSales: DashboardRecentSale[];
}

export interface ReportsOverview {
  salesCount: number;
  salesTotal: number;
  returnsTotal: number;
  netSales: number;
  expensesTotal: number;
  commissionsTotal: number;
  repairPaymentsTotal: number;
  netOperational: number;
  customerBalanceTotal: number;
  supplierBalanceTotal: number;
  walletBalanceTotal: number;
  cashboxBalanceTotal: number;
  mainCashboxBalanceTotal: number;
  repairsOutstandingTotal: number;
  paymentMethods: Array<{ method: string; total: number }>;
}

export interface FinancialControlSnapshot {
  supportedReversalRules: number;
  executedReversals: number;
  skippedReversals: number;
  executedReconciliations: number;
  skippedReconciliations: number;
  executedAdjustments: number;
  adjustmentAmountTotal: number;
  postedWalletTransfers: number;
  reversedWalletTransfers: number;
  postedServiceMachineTransactions: number;
  reversedServiceMachineTransactions: number;
}

export interface FinanceOverview {
  purchasesTotal: number;
  supplierReturnsTotal: number;
  inventoryCostEstimate: number;
  grossProfit: number;
  netProfit: number;
  cashInflows: number;
  cashOutflows: number;
  netCashFlow: number;
  averageInvoice: number;
  grossMarginPct: number;
  netMarginPct: number;
  expenseRatioPct: number;
  commissionRatioPct: number;
  operatingBreakevenSales: number;
  customerReceivables: number;
  supplierPayables: number;
  expenseBreakdown: Array<{ categoryName: string; total: number }>;
  salesByUser: Array<{ userName: string; invoices: number; total: number }>;
  profitabilityByProduct: Array<{ name: string; qty: number; revenue: number; estimatedCost: number; estimatedProfit: number }>;
  monthlyPnl: Array<{ period: string; sales: number; returns: number; netSales: number; cost: number; gross: number; expenses: number; net: number }>;
  financialControlSnapshot?: FinancialControlSnapshot;
}

export interface FinancialConsistencyBucket {
  key: string;
  label: string;
  expected: number;
  actual: number;
  difference: number;
  ok: boolean;
}

export interface FinancialConsistencyBucketDetail {
  bucketKey: string;
  label: string;
  amount: number;
  side: 'expected' | 'actual';
}

export interface FinancialConsistencyIssue {
  id: string;
  severity: SeverityLevel;
  domain: string;
  title: string;
  referenceType: string;
  referenceId: string;
  partyName: string;
  expected: number;
  actual: number;
  difference: number;
  createdAt: string;
  actionType: ReconcileActionType | null;
  actionLabel: string | null;
  actionable: boolean;
}

export interface ActionGroup {
  key: ReconcileActionType;
  label: string;
  count: number;
}

export interface FinancialConsistencyReview {
  mismatchCount: number;
  issueCount: number;
  actionableIssueCount: number;
  severitySummary: Record<SeverityLevel, number>;
  allConsistent: boolean;
  buckets: FinancialConsistencyBucket[];
  bucketDetails: FinancialConsistencyBucketDetail[];
  issues: FinancialConsistencyIssue[];
  actionGroups: ActionGroup[];
  financialControlSnapshot?: FinancialControlSnapshot;
}

export interface ReconcileSafeResult {
  customersUpdated: number;
  suppliersUpdated: number;
  totalDifferenceAbs: number;
}

export interface IssueActionResult {
  changed: boolean;
  difference: number;
}

export interface BatchActionResult {
  executedCount: number;
  changedCount: number;
  skippedCount: number;
  totalDifferenceAbs: number;
}


export interface ProductListRow {
  id: string;
  sku: string;
  name: string;
  shortName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  productType?: string | null;
  unitName?: string | null;
  purchaseUnitName?: string | null;
  saleUnitName?: string | null;
  brandName?: string | null;
  supplierName?: string | null;
  price: number;
  wholesalePrice?: number | null;
  costPrice?: number | null;
  taxRate?: number | null;
  minStock?: number | null;
  reorderQty?: number | null;
  qtyOnHand: number;
  barcode?: string | null;
  alternateBarcode?: string | null;
  shelfCode?: string | null;
  originCountry?: string | null;
  unitSizeValue?: number | null;
  unitSizeUnit?: string | null;
  packageUnitsCount?: number | null;
  requiresExpiry?: number;
  requiresBatchNo?: number;
  allowPriceOverride?: number;
  isFeatured?: number;
  isActive?: number;
  notes?: string | null;
  imagePath?: string | null;
}


export type ProductMediaVariantType = 'general' | 'size' | 'color' | 'edition' | 'package';

export interface ProductMediaRow {
  id: string;
  productId: string;
  assetPath: string;
  mediaKind: 'image' | 'video';
  isPrimary: number;
  sortOrder: number;
  thumbnailPath?: string | null;
  durationSeconds?: number | null;
  variantType: ProductMediaVariantType;
  variantValue?: string | null;
  caption?: string | null;
  marketingNote?: string | null;
  createdAt: string;
  createdBy: string;
}

export interface ProductImportFileAnalysis {
  fileName: string;
  sectionName: string;
  rowsDetected: number;
  validRows: number;
  issuesCount: number;
}

export interface ProductImportPreviewRow {
  sourceFile?: string;
  sourceRow?: number;
  sku: string;
  name: string;
  quantity: number;
  retailPrice: number;
  barcode?: string | null;
}

export interface ProductImportIssueRow {
  sourceFile: string;
  rowNumber: number;
  reason: string;
  preview: string;
}

export interface ProductCatalogMutateInput {
  productId?: string;
  sku: string;
  name: string;
  shortName?: string | null;
  categoryId?: string | null;
  productType?: string | null;
  unitName?: string | null;
  purchaseUnitName?: string | null;
  saleUnitName?: string | null;
  brandName?: string | null;
  supplierName?: string | null;
  priceRetail: number;
  priceWholesale?: number | null;
  costPrice?: number | null;
  taxRate?: number | null;
  minStock?: number | null;
  reorderQty?: number | null;
  openingQty?: number | null;
  barcode?: string | null;
  alternateBarcode?: string | null;
  shelfCode?: string | null;
  originCountry?: string | null;
  unitSizeValue?: number | null;
  unitSizeUnit?: string | null;
  packageUnitsCount?: number | null;
  requiresExpiry?: boolean;
  requiresBatchNo?: boolean;
  allowPriceOverride?: boolean;
  isFeatured?: boolean;
  isActive?: boolean;
  notes?: string | null;
  actorUserId: string;
}

export interface PerfumeBrandMutateInput {
  brandId?: string;
  code?: string | null;
  name: string;
  originCountry?: string | null;
  notes?: string | null;
  isActive?: boolean;
  actorUserId: string;
}

export interface PerfumeItemMutateInput {
  perfumeId?: string;
  code?: string | null;
  name: string;
  brandId?: string | null;
  category: string;
  fragranceFamily?: string | null;
  concentrationType?: string | null;
  genderTarget?: string | null;
  launchYear?: number | null;
  notes?: string | null;
  isActive?: boolean;
  actorUserId: string;
}

export interface ProductImportAnalysis {
  files: ProductImportFileAnalysis[];
  totals: { filesCount: number; rowsDetected: number; validRows: number; issuesCount: number };
  readyToImport: boolean;
  rowsPreview: ProductImportPreviewRow[];
  issuesPreview: ProductImportIssueRow[];
  duplicatesPreview: {
    sku: Array<{ value: string; count: number }>;
    barcode: Array<{ value: string; count: number }>;
  };
  conflictsPreview: {
    skuWithDifferentBarcode: Array<{ sku: string; incomingBarcode: string | null; existingBarcode: string | null }>;
    barcodeOwnedByAnotherSku: Array<{ barcode: string; incomingSku: string; existingSku: string }>;
  };
}

export type ProductAnalyzeDialogResult = ProductImportAnalysis | { canceled: true };
export type ProductImportExecutionResult = { canceled: true } | { rows: number; created: number; updated: number; inventoryAdjusted: number };

export interface WalletListRow {
  id: string;
  code: string;
  name: string;
  provider?: string | null;
  phone?: string | null;
  isActive: number;
  maxTransferLimit?: number | null;
  balance: number;
  transactionsCount: number;
}

export interface WalletTransferLogRow {
  id: string;
  walletName: string;
  direction: string;
  amount: number;
  feeAmount?: number | null;
  netAmount?: number | null;
  refType?: string | null;
  referenceCode?: string | null;
  createdAt: string;
}

export interface WalletsOverview {
  wallets: WalletListRow[];
  transfers: WalletTransferLogRow[];
}

export interface TerminalRow {
  id: string;
  code: string;
  name: string;
  provider?: string | null;
  isActive: number;
  paymentsCount: number;
  paymentsTotal: number;
}

export interface ExpenseCategoryRow {
  id: string;
  name: string;
}

export interface ExpenseListRow {
  id: string;
  categoryName?: string | null;
  cashboxName?: string | null;
  amount: number;
  note?: string | null;
  createdAt: string;
}

export interface ExpensesOverview {
  categories: ExpenseCategoryRow[];
  items: ExpenseListRow[];
  summary: { count: number; total: number };
}

export interface PerfumeBrandRow {
  id: string;
  code?: string | null;
  name: string;
  originCountry?: string | null;
  notes?: string | null;
  isActive?: number;
  createdAt: string;
}

export interface PerfumeItemRow {
  id: string;
  code?: string | null;
  name: string;
  category?: string | null;
  fragranceFamily?: string | null;
  concentrationType?: string | null;
  genderTarget?: string | null;
  launchYear?: number | null;
  brandId?: string | null;
  brandName?: string | null;
  notes?: string | null;
  isActive?: number;
  createdAt: string;
}

export interface PerfumeSizeRow {
  id: string;
  perfumeId: string;
  sizeMl: number;
  barcode: string;
  price: number;
  bottleCost?: number | null;
  sprayerCost?: number | null;
  capCost?: number | null;
  boxCost?: number | null;
  labelCost?: number | null;
  packagingCostPerUnit?: number | null;
  productId: string;
  stock: number;
  unitCost?: number | null;
  productName?: string | null;
  bottleBatchId?: string | null;
  sprayerBatchId?: string | null;
  capBatchId?: string | null;
  boxBatchId?: string | null;
  labelBatchId?: string | null;
}

export type PerfumePackagingComponentType = 'bottle' | 'sprayer' | 'cap' | 'box' | 'label';

export type PerfumeSupplyLineType = 'raw_material' | 'packaging';

export interface PerfumePackagingBatchRow {
  id: string;
  sizeId: string;
  perfumeId: string;
  perfumeName: string;
  sizeMl: number;
  componentType: PerfumePackagingComponentType;
  supplierName?: string | null;
  batchNo?: string | null;
  purchaseDate?: string | null;
  unitCost: number;
  purchasedUnits: number;
  remainingUnits: number;
  notes?: string | null;
  isActive: boolean;
  isDefault: boolean;
  createdAt: string;
}

export type PerfumeMaterialType = 'oil' | 'alcohol' | 'fixative' | 'other';

export interface PerfumeRawMaterialRow {
  id: string;
  name: string;
  materialType: PerfumeMaterialType;
  unitName?: string | null;
  internalCode?: string | null;
  supplierName?: string | null;
  originCountry?: string | null;
  batchNo?: string | null;
  costPerMl: number;
  stockMl: number;
  minStockMl: number;
  notes?: string | null;
}


export interface PerfumeSupplyDocumentRow {
  id: string;
  supplierName?: string | null;
  purchaseDate?: string | null;
  notes?: string | null;
  status: 'draft' | 'posted';
  createdAt: string;
  updatedAt: string;
  postedAt?: string | null;
}

export interface PerfumeSupplyDocumentLineRow {
  id: string;
  documentId: string;
  lineType: PerfumeSupplyLineType;
  existingMaterialId?: string | null;
  rawName?: string | null;
  materialType?: PerfumeMaterialType | null;
  internalCode?: string | null;
  originCountry?: string | null;
  batchNo?: string | null;
  rawCostPerMl?: number | null;
  rawQuantityMl?: number | null;
  rawMinStockMl?: number | null;
  sizeId?: string | null;
  sizeLabel?: string | null;
  componentType?: PerfumePackagingComponentType | null;
  packagingUnitCost?: number | null;
  packagingQuantityUnits?: number | null;
  makeDefault: boolean;
  notes?: string | null;
  createdAt: string;
}

export interface PerfumeFormulaRow {
  id: string;
  perfumeId: string;
  costPerMl: number;
  updatedAt: string;
}

export interface PerfumeFormulaLineRow {
  formulaId: string;
  materialId: string;
  materialName: string;
  materialType: PerfumeMaterialType;
  percentage: number;
}

export interface PerfumeProductionRow {
  id: string;
  batchNo: string;
  perfumeId: string;
  perfumeName: string;
  sizeId: string;
  sizeMl: number;
  quantityBottles: number;
  reconciledQuantityBottles?: number | null;
  reconciledOutputMl?: number | null;
  reconciledLossMl?: number | null;
  inventoryAdjustmentQty?: number | null;
  reconciledAt?: string | null;
  reconciliationNotes?: string | null;
  targetOutputMl?: number | null;
  actualOutputMl?: number | null;
  lossPercent?: number | null;
  lossMl?: number | null;
  lossCostTotal?: number | null;
  consumedLiquidMl?: number | null;
  effectiveYieldPercent?: number | null;
  notes?: string | null;
  totalCost: number;
  liquidCostTotal?: number | null;
  bottleCostPerUnit?: number | null;
  bottleCostTotal?: number | null;
  packagingCostPerUnit?: number | null;
  packagingCostTotal?: number | null;
  sprayerCostTotal?: number | null;
  capCostTotal?: number | null;
  boxCostTotal?: number | null;
  labelCostTotal?: number | null;
  bottleBatchId?: string | null;
  sprayerBatchId?: string | null;
  capBatchId?: string | null;
  boxBatchId?: string | null;
  labelBatchId?: string | null;
  costPerMl: number;
  unitCost: number;
  createdAt: string;
}

export interface PerfumeRecommendationRow {
  id: string;
  perfumeId: string;
  perfumeName: string;
  recommendedPerfumeId: string;
  recommendedPerfumeName: string;
  score: number;
  reason?: string | null;
}

export interface PerfumeTopSellingRow {
  perfumeName: string;
  sizeMl: number;
  qtySold: number;
  revenue: number;
  estimatedCost: number;
  profit: number;
}

export interface PerfumeOverview {
  brands: PerfumeBrandRow[];
  perfumes: PerfumeItemRow[];
  sizes: PerfumeSizeRow[];
  packagingBatches: PerfumePackagingBatchRow[];
  rawMaterials: PerfumeRawMaterialRow[];
  supplyDocuments: PerfumeSupplyDocumentRow[];
  supplyDocumentLines: PerfumeSupplyDocumentLineRow[];
  formulas: PerfumeFormulaRow[];
  formulaLines: PerfumeFormulaLineRow[];
  productions: PerfumeProductionRow[];
  recommendations: PerfumeRecommendationRow[];
  reports: {
    topSelling: PerfumeTopSellingRow[];
    productionCost: number;
    producedBottles: number;
    totalLossMl?: number;
    totalLossCost?: number;
    batches: number;
    rawStockAlerts: number;
    totalProfit: number;
  };
}

export interface PerfumeFormulaSaveResult {
  formulaId: string;
  costPerMl: number;
}

export interface PerfumeAutoRecommendationResult {
  saved: number;
}

export interface PerfumeRawMaterialBulkImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}


export interface PerfumeRawMaterialImportPreviewRow {
  sourceFile: string;
  sourceLine: number;
  name: string;
  materialType: PerfumeMaterialType;
  internalCode?: string | null;
  supplierName?: string | null;
  originCountry?: string | null;
  batchNo?: string | null;
  costPerMl: number;
  stockMl: number;
  minStockMl: number;
  notes?: string | null;
  matchMode: 'create' | 'update_name' | 'update_code';
}

export interface PerfumeRawMaterialImportAnalysis {
  fileCount: number;
  totalRows: number;
  readyRows: number;
  rows: PerfumeRawMaterialImportPreviewRow[];
  errors: string[];
}

export interface PerfumeProductionResult {
  batchId: string;
  batchNo: string;
  unitCost: number;
  totalCost: number;
  lossMl?: number;
  lossPercent?: number;
  effectiveYieldPercent?: number;
}

export interface PerfumeProductionReconciliationResult {
  reconciliationId: string;
  batchId: string;
  inventoryAdjustmentQty: number;
  reconciledQuantityBottles: number;
  reconciledLossMl: number;
}

export interface RepairListRow {
  id: string;
  repairNo: string;
  customerId?: string | null;
  customerName: string;
  deviceName: string;
  issueDescription: string;
  status: string;
  estimatedCost: number;
  paidAmount: number;
  remainingAmount: number;
  createdAt: string;
  deliveredAt?: string | null;
}

export interface RepairHistoryRow {
  id: string;
  repairId: string;
  oldStatus?: string | null;
  newStatus: string;
  note?: string | null;
  changedAt: string;
}

export interface RepairPaymentRow {
  id: string;
  repairId: string;
  amount: number;
  method: 'cash' | 'wallet' | 'card';
  note?: string | null;
  createdAt: string;
  cashboxId?: string | null;
  walletId?: string | null;
  terminalId?: string | null;
  createdByName?: string | null;
  repairNo?: string | null;
  cashboxName?: string | null;
  walletName?: string | null;
  terminalName?: string | null;
}

export interface RepairsOverview {
  items: RepairListRow[];
  history: RepairHistoryRow[];
  payments: RepairPaymentRow[];
}

export interface RepairCreateResult {
  repairId: string;
  repairNo: string;
}

export interface SalesStaffRow {
  id: string;
  code: string;
  fullName: string;
  phone?: string | null;
  commissionRate: number;
  monthlyTarget: number;
  isActive: number;
  salesTotal: number;
  salesCount: number;
  commissionsTotal: number;
}

export interface SystemHealthSummary {
  dataDir: string;
  databasePath: string;
  backupsDir: string;
  databaseSize: number;
  latestBackupAt?: string | null;
  latestBackupName?: string | null;
  latestBackupVerifiedAt?: string | null;
  products: number;
  customers: number;
  sales: number;
  settings: number;
  expenses: number;
  salesStaff: number;
  categories: number;
  wallets: number;
  terminals: number;
  repairs: number;
  campaigns: number;
  backups: number;
  initialized: boolean;
  coreSeedReady: boolean;
  tables: string[];
}

export interface AdminUserRow {
  id: string;
  username: string;
  fullName: string;
  isActive: number;
  roles?: string | null;
  roleIds: string[];
}

export interface AdminRoleRow {
  id: string;
  code: string;
  nameAr: string;
  permissionsCount?: number;
}

export interface FinancialControlConsoleRow {
  id: string;
  actionKind: 'reversal' | 'reconciliation' | 'adjustment';
  ruleKey: string;
  targetEntityType: string;
  targetEntityId: string;
  targetRefType: string | null;
  targetReferenceId: string | null;
  status: 'executed' | 'skipped' | 'failed';
  note: string | null;
  amount: number | null;
  reasonCode: string | null;
  correlationId?: string | null;
  createdAt: string;
  createdBy: string;
  createdByName: string | null;
}

export interface FinancialControlActionFilters {
  search?: string;
  actionKind?: 'all' | 'reversal' | 'reconciliation' | 'adjustment';
  status?: 'all' | 'executed' | 'skipped' | 'failed';
  ruleKey?: string;
  targetEntityType?: string;
  page?: number;
  pageSize?: number;
}

export interface FinancialControlActionListResponse {
  items: FinancialControlConsoleRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface FinancialControlRelatedAuditRow {
  id: string;
  actionType: string;
  moduleKey: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actorName: string;
  correlationId?: string | null;
}

export interface FinancialControlActionDetail extends FinancialControlConsoleRow {
  metadata?: Record<string, unknown>;
  adjustmentMetadata?: Record<string, unknown>;
  relatedAuditLogs?: FinancialControlRelatedAuditRow[];
}

export interface AdminOverview {
  users: AdminUserRow[];
  roles: AdminRoleRow[];
  financialControlSnapshot?: FinancialControlSnapshot;
  recentFinancialControlActions?: FinancialControlConsoleRow[];
}

export interface AdminPermissionRow {
  id: string;
  moduleKey: string;
  actionKey: string;
  code: string;
}

export interface AdminRolePermissionLink {
  roleId: string;
  permissionId: string;
}

export interface AdminPermissionMatrix {
  roles: AdminRoleRow[];
  permissions: AdminPermissionRow[];
  rolePermissions: AdminRolePermissionLink[];
}

export type DevAssistantTaskType = 'audit' | 'bug_fix' | 'patch_proposal' | 'migration';

export interface DeveloperAssistantConfig {
  enabled: boolean;
  model: string;
  apiKey: string;
  baseUrl: string;
  projectRoot: string;
  maxFiles: number;
  maxFileChars: number;
  requestTimeoutMs: number;
  safeMode: boolean;
  includeProjectTree: boolean;
  maxDiscoveryCandidates: number;
}

export interface DevAssistantProjectOverview {
  projectRoot: string;
  packageName: string;
  scripts: string[];
  moduleFiles: string[];
  migrationFiles: string[];
  docsFiles: string[];
  notes: string[];
}

export interface DevAssistantOverview extends DevAssistantProjectOverview {
  config: DeveloperAssistantConfig;
}

export interface DevAssistantDiscoveryCandidate {
  path: string;
  score: number;
  reasons: string[];
  matchedTerms: string[];
  preview: string;
  alreadySelected: boolean;
}

export interface DevAssistantDiscoveryResult {
  summary: string;
  normalizedTerms: string[];
  candidates: DevAssistantDiscoveryCandidate[];
  recommendedSelection: string[];
  maxSelectableFiles: number;
  excludedPatterns: string[];
}

export interface DevAssistantFileOutput {
  path: string;
  action: 'create' | 'update' | 'delete' | 'note';
  content: string;
}

export interface DevAssistantResult {
  summary: string;
  currentState: string[];
  gaps: string[];
  selectedPhase: string;
  filesToUpdate: string[];
  implementation: DevAssistantFileOutput[];
  verificationSteps: string[];
  risks: string[];
  meta: {
    taskType: DevAssistantTaskType;
    projectRoot: string;
    selectedFiles: string[];
    usedModel: string;
    usedSafeMode: boolean;
    promptChars: number;
  };
  rawText?: string;
}

export interface DamanBridge {
  platform: string;
  version: string;
  printDocument: (input: PrintDocumentRequest) => Promise<QueryResult<null>>;
  listPrinters: () => Promise<QueryResult<PrinterDeviceInfo[]>>;
  preflightPrintDocument: (input: { title?: string; html: string; profile: PrintProfile; printerName?: string | null }) => Promise<QueryResult<PrintPreflightReport>>;
  testPrint: (input: { profile: PrintProfile; printerName?: string | null; silent?: boolean }) => Promise<QueryResult<null>>;
  login: (input: AuthLoginInput) => GenericQuery;
  logout: () => GenericQuery;
  getCurrentSession: () => GenericQuery;
  getSystemHealth: () => Promise<QueryResult<SystemHealthSummary>>;
  createBackup: () => GenericQuery;
  listBackups: () => GenericQuery;
  verifyBackup: (backupId: string) => GenericQuery;
  restoreBackup: (backupId: string) => GenericQuery;
  importBackup: () => GenericQuery;
  exportBackup: (backupId: string) => GenericQuery;
  repairDatabase: () => GenericQuery;
  getDashboardSummary: () => Promise<QueryResult<DashboardSummary>>;
  getPosBootstrap: () => GenericQuery;
  listProducts: (search?: string) => Promise<QueryResult<ProductListRow[]>>;
  createProductCatalog: (input: ProductCatalogMutateInput) => GenericQuery;
  updateProductCatalog: (input: ProductCatalogMutateInput) => GenericQuery;
  setProductCatalogActive: (input: ProductCatalogSetActiveInput) => GenericQuery;
  deleteProductCatalog: (input: ProductCatalogDeleteInput) => GenericQuery;
  analyzeProductsImportFromDialog: () => Promise<QueryResult<ProductAnalyzeDialogResult>>;
  importProductsFromDialog: (actorUserId: string) => Promise<QueryResult<ProductImportExecutionResult>>;
  exportInventoryReport: (actorUserId: string) => SaveFileQuery;

  listCustomers: (filters?: unknown) => Promise<QueryResult<CustomersListResponse | CustomerRow[]>>;
  getCustomerDetails: (customerId: string) => Promise<QueryResult<CustomerDetailsPayload>>;
  createCustomer: (input: CustomerCreateInput) => GenericQuery;
  updateCustomer: (input: CustomerUpdateInput) => GenericQuery;
  setCustomerActive: (input: CustomerSetActiveInput) => GenericQuery;
  addCustomerPayment: (input: CustomerAddPaymentInput) => GenericQuery;
  adjustCustomerLoyalty: (input: CustomerAdjustLoyaltyInput) => GenericQuery;
  exportCustomerStatementPdf: (customerId: string, actorUserId: string) => SaveFileQuery;

  listCategories: () => GenericListQuery;
  createCategory: (input: CategoryCreateInput) => GenericQuery;
  listSuppliers: () => Promise<QueryResult<SuppliersOverview>>;
  createSupplier: (input: SupplierCreateInput) => GenericQuery;
  getSupplierStatement: (supplierId: string) => Promise<QueryResult<SupplierStatementPayload>>;
  exportSupplierStatementPdf: (supplierId: string, actorUserId: string) => SaveFileQuery;
  getWalletTransfersOverview: () => Promise<QueryResult<WalletTransfersOverview>>;
  getWalletTransferSettlement: (filters?: WalletTransferSettlementFilters) => Promise<QueryResult<WalletTransferSettlementPayload>>;
  exportWalletTransferSettlementCsv: (filters?: WalletTransferSettlementFilters) => SaveFileQuery;
  exportWalletTransferSettlementPdf: (filters?: WalletTransferSettlementFilters) => SaveFileQuery;
  createWalletTransferOperation: (input: WalletTransferCreateOperationInput) => GenericQuery;
  createWalletTransferWallet: (input: WalletTransferCreateWalletInput) => GenericQuery;
  reverseWalletTransferOperation: (input: WalletTransferReverseInput) => GenericQuery;
  unlockWalletTransferWallet: (input: WalletTransferUnlockWalletInput) => GenericQuery;
  updateWalletTransferWallet: (input: WalletTransferUpdateWalletInput) => GenericQuery;
  setWalletTransferWalletActive: (input: WalletTransferSetWalletActiveInput) => GenericQuery;
  deleteWalletTransferWallet: (input: WalletTransferDeleteWalletInput) => GenericQuery;
  getServiceMachinesOverview: () => Promise<QueryResult<ServiceMachinesOverview>>;
  getServiceMachinesReport: (filters?: ServiceMachinesReportFilters) => Promise<QueryResult<ServiceMachinesReportPayload>>;
  exportServiceMachinesReportCsv: (filters?: ServiceMachinesReportFilters) => SaveFileQuery;
  exportServiceMachinesReportPdf: (filters?: ServiceMachinesReportFilters) => SaveFileQuery;
  createServiceMachine: (input: ServiceMachineCreateInput) => GenericQuery;
  updateServiceMachine: (input: ServiceMachineUpdateInput) => GenericQuery;
  setServiceMachineActive: (input: ServiceMachineSetActiveInput) => GenericQuery;
  deleteServiceMachine: (input: ServiceMachineDeleteInput) => GenericQuery;
  rechargeServiceMachine: (input: ServiceMachineRechargeInput) => GenericQuery;
  sellServiceMachineBalance: (input: ServiceMachineSellInput) => GenericQuery;
  settleServiceMachineAgent: (input: ServiceMachineSettleAgentInput) => GenericQuery;
  reverseServiceMachineTransaction: (input: ServiceMachineReverseTransactionInput) => GenericQuery;
  reverseServiceMachineSettlement: (input: ServiceMachineReverseSettlementInput) => GenericQuery;
  listProductMedia: (productId: string) => Promise<QueryResult<ProductMediaRow[]>>;
  addProductMedia: (input: ProductMediaAddInput) => GenericQuery;
  updateProductMediaMeta: (input: ProductMediaUpdateMetaInput) => GenericQuery;
  setPrimaryProductMedia: (input: ProductMediaSetPrimaryInput) => GenericQuery;
  deleteProductMedia: (input: ProductMediaDeleteInput) => GenericQuery;
  pickProductMedia: () => GenericQuery;
  listWallets: () => Promise<QueryResult<WalletsOverview>>;
  transferWallets: (input: WalletTransferBetweenWalletsInput) => GenericQuery;
  listTerminals: () => Promise<QueryResult<TerminalRow[]>>;
  createTerminal: (input: TerminalCreateInput) => GenericQuery;
  listExpenses: () => Promise<QueryResult<ExpensesOverview>>;
  createExpenseCategory: (input: ExpenseCategoryCreateInput) => GenericQuery;
  getCashboxOverview: () => Promise<QueryResult<CashboxOverview>>;
  getMainCashboxOverview: () => Promise<QueryResult<MainCashboxOverview>>;
  getDrawerOverview: () => Promise<QueryResult<DrawerOverview>>;

  getPerfumeOverview: () => Promise<QueryResult<PerfumeOverview>>;
  createPerfumePackagingBatch: (input: unknown) => GenericQuery;
  createPerfumeSupplyDocument: (input: unknown) => GenericQuery;
  addPerfumeSupplyDocumentLine: (input: unknown) => GenericQuery;
  deletePerfumeSupplyDocumentLine: (input: unknown) => GenericQuery;
  postPerfumeSupplyDocument: (input: unknown) => GenericQuery;
  updatePerfumePackagingBatch: (input: unknown) => GenericQuery;
  deletePerfumePackagingBatch: (input: unknown) => GenericQuery;
  createPerfumeBrand: (input: PerfumeBrandMutateInput) => GenericQuery;
  updatePerfumeBrand: (input: PerfumeBrandMutateInput) => GenericQuery;
  createPerfumeItem: (input: PerfumeItemMutateInput) => GenericQuery;
  updatePerfumeItem: (input: PerfumeItemMutateInput) => GenericQuery;
  setPerfumeItemActive: (input: unknown) => GenericQuery;
  deletePerfumeItem: (input: unknown) => GenericQuery;
  createPerfumeSize: (input: unknown) => GenericQuery;
  updatePerfumeSize: (input: unknown) => GenericQuery;
  deletePerfumeSize: (input: unknown) => GenericQuery;
  createPerfumeRawMaterial: (input: unknown) => GenericQuery;
  analyzePerfumeRawMaterialsImportDialog: (defaultMaterialType?: PerfumeMaterialType) => Promise<QueryResult<PerfumeRawMaterialImportAnalysis | { canceled: true }>>;
  importPerfumeRawMaterialsDialog: (input: { defaultMaterialType?: PerfumeMaterialType; actorUserId: string }) => Promise<QueryResult<PerfumeRawMaterialBulkImportResult | { canceled: true }>>;
  exportPerfumeRawMaterialsTemplate: (actorUserId: string) => SaveFileQuery;
  exportPerfumeReportsCsv: (actorUserId: string) => SaveFileQuery;
  exportPerfumeReportsPdf: (actorUserId: string) => SaveFileQuery;
  bulkImportPerfumeRawMaterials: (input: unknown) => Promise<QueryResult<PerfumeRawMaterialBulkImportResult>>;
  updatePerfumeRawMaterial: (input: unknown) => GenericQuery;
  deletePerfumeRawMaterial: (input: unknown) => GenericQuery;
  savePerfumeFormula: (input: unknown) => Promise<QueryResult<PerfumeFormulaSaveResult>>;
  createPerfumeRecommendation: (input: unknown) => GenericQuery;
  deletePerfumeRecommendation: (input: unknown) => GenericQuery;
  generatePerfumeAutoRecommendations: (input: unknown) => Promise<QueryResult<PerfumeAutoRecommendationResult>>;
  producePerfumeBatch: (input: unknown) => Promise<QueryResult<PerfumeProductionResult>>;
  reconcilePerfumeProductionBatch: (input: unknown) => Promise<QueryResult<PerfumeProductionReconciliationResult>>;

  listRepairs: () => Promise<QueryResult<RepairsOverview>>;
  createRepair: (input: RepairCreateInput) => Promise<QueryResult<RepairCreateResult>>;
  changeRepairStatus: (input: RepairChangeStatusInput) => GenericQuery;
  addRepairPayment: (input: RepairAddPaymentInput) => GenericQuery;

  getPurchasesOverview: () => Promise<QueryResult<PurchasesOverview>>;
  createPurchase: (input: PurchaseCreateInput) => GenericQuery;
  updatePurchaseDraft: (input: PurchaseUpdateDraftInput) => GenericQuery;
  cancelPurchaseDraft: (input: PurchaseCancelDraftInput) => GenericQuery;
  addPurchasePayment: (input: PurchaseAddPaymentInput) => GenericQuery;
  getPurchaseDetails: (purchaseId: string) => Promise<QueryResult<PurchaseDetailsPayload>>;
  postPurchase: (input: PurchasePostInput) => GenericQuery;
  createSupplierReturn: (input: SupplierReturnCreateInput) => GenericQuery;

  getInvoiceArchiveOverview: (filters?: unknown) => Promise<QueryResult<InvoiceArchiveOverview>>;
  getArchiveDocument: (docType: string, entityId: string) => Promise<QueryResult<ArchiveDocumentDetail>>;
  exportArchiveDocumentPdf: (docType: string, entityId: string, actorUserId: string) => SaveFileQuery;
  exportArchiveBundlePdf: (documents: Array<{ docType: string; entityId: string }>, actorUserId: string) => SaveFileQuery;

  getStockCountOverview: () => Promise<QueryResult<StockCountOverview>>;
  createStockCountSession: (input: StockCountCreateInput) => Promise<QueryResult<StockCountSessionMutationResult>>;
  getStockCountSessionDetails: (sessionId: string) => Promise<QueryResult<StockCountSessionDetail>>;
  updateStockCountSession: (input: StockCountUpdateInput) => Promise<QueryResult<StockCountSessionMutationResult>>;
  approveStockCountSession: (input: StockCountApproveInput) => Promise<QueryResult<StockCountSessionMutationResult>>;
  recountStockCountSession: (input: StockCountRecountInput) => Promise<QueryResult<StockCountSessionMutationResult>>;
  postStockCountSession: (input: StockCountPostInput) => Promise<QueryResult<StockCountSessionMutationResult>>;
  exportStockCountSheet: (sessionId: string, actorUserId: string) => SaveFileQuery;
  exportStockCountSheetPdf: (sessionId: string, actorUserId: string) => SaveFileQuery;
  importStockCountSheet: (sessionId: string, actorUserId: string) => GenericQuery;

  getBarcodeOverview: (search?: string) => GenericQuery;
  saveBarcodeConfig: (input: BarcodeConfigSaveInput) => GenericQuery;
  generateMissingBarcodes: (input: BarcodeGenerateMissingInput) => GenericQuery;
  buildBarcodeLabels: (input: BarcodeBuildLabelsInput) => GenericQuery;

  getLoyaltyOverview: () => Promise<QueryResult<LoyaltyOverview>>;
  listCampaigns: () => GenericQuery;
  estimateCampaignAudience: (segmentJson: string) => GenericQuery;
  createCampaign: (input: MarketingCreateCampaignInput) => GenericQuery;
  updateCampaignStatus: (input: MarketingUpdateCampaignStatusInput) => GenericQuery;
  executeCampaign: (input: MarketingExecuteCampaignInput) => GenericQuery;
  listSalesStaff: () => Promise<QueryResult<SalesStaffRow[]>>;
  createSalesStaff: (input: SalesStaffCreateInput) => GenericQuery;
  getReportsOverview: () => Promise<QueryResult<ReportsOverview>>;
  getFinanceOverview: () => Promise<QueryResult<FinanceOverview>>;
  exportFinanceOverviewPdf: (actorUserId: string) => SaveFileQuery;
  getFinancialConsistencyReview: () => Promise<QueryResult<FinancialConsistencyReview>>;
  exportFinancialConsistencyCsv: (actorUserId: string) => SaveFileQuery;
  reconcileSafeFinancialBalances: (scope?: ReconcileScope) => Promise<QueryResult<ReconcileSafeResult>>;
  reconcileFinancialIssueAction: (input: { actionType: ReconcileActionType; referenceId: string }) => Promise<QueryResult<IssueActionResult>>;
  reconcileFinancialIssueActionsBatch: (actions: Array<{ actionType: ReconcileActionType; referenceId: string }>) => Promise<QueryResult<BatchActionResult>>;
  getSummaryOverview: () => GenericQuery;
  listAuditLogs: (filters?: unknown) => GenericQuery;
  getAuditLogDetails: (auditLogId: string) => GenericQuery;
  exportAuditCsv: (filters?: unknown) => SaveFileQuery;
  listSettings: () => GenericListQuery;
  updateSetting: (input: SettingUpdateInput) => GenericQuery;
  getAdminOverview: () => Promise<QueryResult<AdminOverview>>;
  getFinancialControlHistory: (filters?: FinancialControlActionFilters) => Promise<QueryResult<FinancialControlActionListResponse>>;
  getFinancialControlActionDetails: (actionId: string) => Promise<QueryResult<FinancialControlActionDetail>>;
  getDeveloperAssistantOverview: () => Promise<QueryResult<DevAssistantOverview>>;
  pickDeveloperAssistantFiles: (projectRoot?: string) => Promise<QueryResult<{ canceled: boolean; files: string[] }>>;
  discoverDeveloperAssistantFiles: (input: DeveloperAssistantDiscoverInput) => Promise<QueryResult<DevAssistantDiscoveryResult>>;
  runDeveloperAssistantTask: (input: DeveloperAssistantRunInput) => Promise<QueryResult<DevAssistantResult>>;
  getAdminPermissionMatrix: () => Promise<QueryResult<AdminPermissionMatrix>>;
  getAdminRoleTemplates: () => GenericQuery;
  createAdminUser: (input: AdminCreateUserInput) => GenericQuery;
  updateAdminUser: (input: AdminUpdateUserInput) => GenericQuery;
  setAdminUserActive: (input: AdminSetUserActiveInput) => GenericQuery;
  setAdminUserPassword: (input: AdminSetUserPasswordInput) => GenericQuery;
  setAdminUserRoles: (input: AdminSetUserRolesInput) => GenericQuery;
  setAdminRolePermissions: (input: AdminSetRolePermissionsInput) => GenericQuery;
  applyAdminRoleTemplate: (input: { roleId: string; templateCode: string; actorUserId: string }) => GenericQuery;
  copyAdminRolePermissions: (input: { sourceRoleId: string; targetRoleId: string; actorUserId: string }) => GenericQuery;

  createTreasuryAdjustment: (input: TreasuryAdjustmentCreateInput) => GenericQuery;
  createPartnerAdjustment: (input: PartnerAdjustmentCreateInput) => GenericQuery;

  getWhatsAppStatus: () => Promise<QueryResult<WhatsAppStatus>>;
  listWhatsAppLogs: (input?: unknown) => Promise<QueryResult<WhatsAppLogRow[]>>;
  listWhatsAppTemplates: () => Promise<QueryResult<WhatsAppTemplateRow[]>>;
  saveWhatsAppTemplate: (input: WhatsAppSaveTemplateInput) => GenericQuery;
  deleteWhatsAppTemplate: (input: WhatsAppDeleteTemplateInput) => GenericQuery;
  queueWhatsAppMessage: (input: WhatsAppQueueMessageInput) => GenericQuery;
  processWhatsAppQueue: (limit?: number) => Promise<QueryResult<WhatsAppProcessResult>>;
  getWhatsAppQueueOverview: () => Promise<QueryResult<WhatsAppQueueOverview>>;
  cancelWhatsAppQueueItem: (input: WhatsAppQueueItemActionInput) => GenericQuery;
  retryWhatsAppQueueItem: (input: WhatsAppQueueItemActionInput) => GenericQuery;
  reconnectWhatsApp: () => GenericQuery;
  disconnectWhatsApp: (actorUserId: string) => GenericQuery;
  sendWhatsAppTest: (actorUserId: string) => GenericQuery;
  sendWhatsAppMessage: (input: WhatsAppSendMessageInput) => GenericQuery;
  sendInvoiceWhatsApp: (saleId: string, actorUserId: string) => GenericQuery;
  sendCustomerStatementWhatsApp: (customerId: string, actorUserId: string) => GenericQuery;
  sendCustomerWhatsApp: (customerId: string, message: string, actorUserId: string) => GenericQuery;
  sendSupplierWhatsApp: (supplierId: string, message: string, actorUserId: string) => GenericQuery;
  sendSupplierStatementWhatsApp: (supplierId: string, actorUserId: string) => GenericQuery;

  listSales: (search?: string) => Promise<QueryResult<SaleListRow[]>>;
  getSaleDetails: (saleId: string) => Promise<QueryResult<SaleDetailsPayload>>;
  createSale: (input: SaleCreateInput) => GenericQuery;
  createReturn: (input: SaleReturnCreateInput) => GenericQuery;
  createExpense: (input: ExpenseCreateInput) => GenericQuery;
  transferToMainCashbox: (input: TransferToMainCashboxInput) => GenericQuery;
  openDrawer: (input: OpenDrawerInput) => GenericQuery;
  closeDrawer: (input: CloseDrawerInput) => GenericQuery;
}
