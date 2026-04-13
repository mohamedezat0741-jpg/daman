export type QueryResult<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
};

export type QueryListResult<T = unknown> = QueryResult<T[]>;
export type GenericQuery = Promise<QueryResult>;
export type GenericListQuery = Promise<QueryListResult>;
export type SaveFileResult = { canceled?: boolean; filePath?: string; count?: number; files?: string[] };
export type SaveFileQuery = Promise<QueryResult<SaveFileResult>>;
export type ReconcileActionType = 'sync_customer_balance' | 'sync_supplier_balance';
export type ReconcileScope = 'customers' | 'suppliers' | 'all';
export type SeverityLevel = 'high' | 'medium' | 'low';

export type CustomerBalanceState = 'all' | 'debt' | 'credit' | 'zero';
export type CustomerActivityState = 'all' | 'active' | 'inactive';
export type CustomerLoyaltyState = 'all' | 'has_points' | 'no_points';
export type WalletTransferDirection = 'cash_in' | 'cash_out';

export type PrintProfile = 'thermal58' | 'thermal80' | 'A4';
export type PrintTemplateName = 'receipt58.html' | 'receipt80.html' | 'invoiceA4.html';
export type PrintDocumentKind =
  | 'sale-receipt'
  | 'purchase-invoice'
  | 'supplier-statement'
  | 'archive-document'
  | 'archive-overview'
  | 'barcode-sheet'
  | 'perfume-label'
  | 'repair-order'
  | 'wallet-transfer'
  | 'drawer-settlement';

export interface PrintableSaleLine {
  sku?: string | null;
  name: string;
  qty: number;
  price: number;
  discountTotal?: number;
  lineTotal: number;
}

export interface PrintableSalePayment {
  method: string;
  amount: number;
  reference?: string | null;
  terminalId?: string | null;
  walletId?: string | null;
}

export interface SaleReceiptPayload {
  storeName: string;
  storeAddress?: string | null;
  storePhone?: string | null;
  invoiceNo: string;
  createdAt: string;
  status?: string;
  customerName?: string | null;
  customerPhone?: string | null;
  cashierName?: string | null;
  notes?: string | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
  lines: PrintableSaleLine[];
  payments: PrintableSalePayment[];
}


export interface HtmlPrintRequest {
  title?: string;
  html: string;
  silent?: boolean;
}

export interface PrintJobDescriptor {
  profile: PrintProfile;
  template: PrintTemplateName;
  payload: SaleReceiptPayload;
  html: string;
}

export interface PrinterDeviceInfo {
  name: string;
  displayName: string;
  isDefault: boolean;
  status?: number;
}

export interface PrintPreflightReport {
  title?: string;
  profile: PrintProfile;
  printerName?: string | null;
  availablePrinters: PrinterDeviceInfo[];
  measuredHeightPx: number;
  measuredWidthPx: number;
  measuredHeightMm?: number;
  browserWidthPx: number;
  browserHeightPx: number;
  pageSize: 'A4' | { width: number; height: number };
  warnings: string[];
}

export interface PrintConfigSetting {
  defaultPrinterName?: string;
  silent?: boolean;
  copies?: number;
  websiteUrl?: string;
  receiptFooterMessage?: string;
  profiles?: Partial<Record<PrintDocumentKind | 'barcode-sheet-thermal', PrintProfile>>;
}


export interface BarcodeLabelItem {
  productName: string;
  sku: string;
  barcode: string;
  price: number;
}

export interface BarcodeSheetPrintPayload {
  paperType: 'A4' | 'thermal80';
  labels: BarcodeLabelItem[];
}

export interface PerfumeLabelPrintPayload {
  perfumeName: string;
  sizeLabel: string;
  barcode: string;
  batchNo: string;
  price?: number | null;
  brandName?: string | null;
}

export interface RepairOrderPrintPayload {
  repairNo: string;
  createdAt: string;
  customerName: string;
  customerPhone?: string | null;
  deviceName: string;
  issueDescription: string;
  status: string;
  estimatedCost: number;
  depositAmount: number;
  remainingAmount: number;
}

export interface WalletTransferPrintPayload {
  walletName: string;
  cashboxName: string;
  direction: WalletTransferDirection;
  amount: number;
  commissionAmount: number;
  netAmount: number;
  note?: string | null;
  createdAt: string;
}

export interface DrawerSettlementPrintPayload {
  cashboxName: string;
  openingAmount: number;
  expectedAmount: number;
  closingAmount: number;
  differenceAmount: number;
  openedAt?: string | null;
  closedAt: string;
}

export type PrintDocumentRequest =
  | { kind: 'sale-receipt'; profile?: PrintProfile; title?: string; payload: SaleReceiptPayload }
  | { kind: 'purchase-invoice'; title?: string; payload: PurchaseDetailsPayload }
  | { kind: 'supplier-statement'; title?: string; payload: SupplierStatementPayload }
  | { kind: 'archive-document'; title?: string; payload: { docType: string; detail: ArchiveDocumentDetail } }
  | { kind: 'archive-overview'; title?: string; payload: { documents: InvoiceArchiveDocumentRow[] } }
  | { kind: 'barcode-sheet'; title?: string; payload: BarcodeSheetPrintPayload }
  | { kind: 'perfume-label'; title?: string; payload: PerfumeLabelPrintPayload }
  | { kind: 'repair-order'; profile?: PrintProfile; title?: string; payload: RepairOrderPrintPayload }
  | { kind: 'wallet-transfer'; profile?: PrintProfile; title?: string; payload: WalletTransferPrintPayload }
  | { kind: 'drawer-settlement'; profile?: PrintProfile; title?: string; payload: DrawerSettlementPrintPayload };

export interface CustomerRow {
  id: string;
  code: string;
  name: string;
  phone?: string | null;
  whatsapp?: string | null;
  loyaltyPoints: number;
  balance: number;
  isActive: number;
  customerType?: string;
  creditLimit?: number | null;
  autoBlockOnLimit?: number;
  notes?: string | null;
  tagsJson?: string | null;
}

export interface CustomersListSummary {
  customersCount: number;
  activeCount: number;
  balanceTotal: number;
  loyaltyPointsTotal: number;
}

export interface CustomersListResponse {
  items: CustomerRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: CustomersListSummary;
}

export interface CustomerLedgerEntry {
  id: string;
  entryType: string;
  amount: number;
  balanceAfter: number;
  refType?: string | null;
  refId?: string | null;
  createdAt: string;
}

export interface CustomerLoyaltyEntry {
  id: string;
  entryType: string;
  pointsDelta: number;
  pointsAfter: number;
  reason?: string | null;
  refType?: string | null;
  createdAt: string;
}

export interface CustomerSaleEntry {
  id: string;
  invoiceNo: string;
  total: number;
  createdAt: string;
}

export interface CustomerSalesStats {
  salesCount: number;
  salesTotal: number;
  averageTicket: number;
  lastSaleAt: string;
  paymentsTotal: number;
}

export interface CustomerAging {
  current: number;
  days30: number;
  days60: number;
  days90Plus: number;
}

export interface CustomerTimelineEntry {
  at: string;
  kind: 'ledger' | 'loyalty' | 'sale';
  title: string;
  subtitle: string;
  amount: number;
}

export interface CustomerDetailsPayload {
  customer: CustomerRow & { createdAt: string };
  ledger: CustomerLedgerEntry[];
  loyaltyLedger: CustomerLoyaltyEntry[];
  sales: CustomerSaleEntry[];
  stats: CustomerSalesStats;
  aging: CustomerAging;
  timeline: CustomerTimelineEntry[];
}

export type WalletCommissionMode = 'added' | 'deducted';

export interface WalletTransferWalletRow {
  id: string;
  code: string;
  name: string;
  provider?: string | null;
  phone?: string | null;
  isActive: number;
  balance: number;
  maxTransferLimit: number;
  transferLimitUsed: number;
  transferLimitIsLocked: number;
  remainingLimit: number | null;
}

export interface WalletTransferOperationRow {
  id: string;
  walletName: string;
  cashboxName: string;
  direction: WalletTransferDirection;
  amount: number;
  commissionAmount: number;
  commissionMode: WalletCommissionMode;
  netAmount: number;
  status: string;
  note?: string | null;
  referenceCode?: string | null;
  reversedFromId?: string | null;
  createdAt: string;
}

export interface WalletTransfersOverview {
  wallets: WalletTransferWalletRow[];
  operations: WalletTransferOperationRow[];
  summary: {
    postedCount: number;
    reversedCount: number;
    totalAmount: number;
    totalCommission: number;
    lockedWalletCount: number;
  };
}

export interface WalletTransferSettlementFilters {
  from?: string;
  to?: string;
  walletId?: string;
  cashboxId?: string;
  status?: 'all' | 'posted' | 'reversed';
}

export interface WalletTransferSettlementWalletBucket {
  walletId: string;
  walletName: string;
  operationCount: number;
  totalAmount: number;
  totalCommission: number;
  netWalletIn: number;
  netWalletOut: number;
}

export interface WalletTransferSettlementCashboxBucket {
  cashboxId: string;
  cashboxName: string;
  operationCount: number;
  totalAmount: number;
  totalCommission: number;
  netCashboxIn: number;
  netCashboxOut: number;
}

export interface WalletTransferSettlementPayload {
  filters: WalletTransferSettlementFilters;
  summary: {
    operationCount: number;
    totalAmount: number;
    totalCommission: number;
    netCashboxIn: number;
    netCashboxOut: number;
    netWalletIn: number;
    netWalletOut: number;
    effectiveOperationCount: number;
    reversedSourceCount: number;
    reversalOperationCount: number;
    effectiveTotalAmount: number;
    effectiveTotalCommission: number;
    effectiveNetCashboxIn: number;
    effectiveNetCashboxOut: number;
    effectiveNetWalletIn: number;
    effectiveNetWalletOut: number;
  };
  walletBuckets: WalletTransferSettlementWalletBucket[];
  cashboxBuckets: WalletTransferSettlementCashboxBucket[];
  operations: WalletTransferOperationRow[];
  effectiveOperations: WalletTransferOperationRow[];
}

export interface SaleListRow {
  id: string;
  invoiceNo: string;
  total: number;
  createdAt: string;
  customerName: string;
}

export interface SaleDetailsSaleRow extends SaleListRow {
  customerId?: string | null;
}

export interface ReturnableSaleItem {
  id: string;
  productId: string;
  sku: string;
  name: string;
  qty: number;
  price: number;
  discountTotal: number;
  lineTotal: number;
  returnedQty: number;
  returnableQty: number;
}

export interface SaleDetailsPayload {
  sale?: SaleDetailsSaleRow;
  items: ReturnableSaleItem[];
}

export type RefundMethod = 'cash' | 'wallet' | 'credit';

export interface ServiceMachineRow {
  id: string;
  code: string;
  name: string;
  provider: string;
  machineNumber?: string | null;
  agentName?: string | null;
  balance: number;
  commissionRate: number;
  allowNegativeBalance: number;
  isActive: number;
  totalRecharged: number;
  totalConsumed: number;
  totalSettled: number;
  outstandingPayable: number;
  agentLedgerBalance: number;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceMachineTransactionRow {
  id: string;
  machineId?: string;
  machineName: string;
  provider?: string | null;
  cashboxName?: string | null;
  txType: string;
  serviceName?: string | null;
  amount: number;
  cashCollected: number;
  commissionAmount: number;
  fundingSource?: string | null;
  agentLedgerDelta: number;
  referenceCode?: string | null;
  customerName?: string | null;
  status: string;
  note?: string | null;
  createdAt: string;
}

export interface ServiceMachineSettlementRow {
  id: string;
  machineId?: string;
  machineName: string;
  provider: string;
  agentName: string;
  amount: number;
  paymentMethod: string;
  settlementKind?: string | null;
  machineDelta: number;
  agentLedgerDelta: number;
  referenceCode?: string | null;
  cashboxName?: string | null;
  status: string;
  note?: string | null;
  createdAt: string;
}

export interface ServiceMachinesSummary {
  count: number;
  settlementCount: number;
  totalCommission: number;
  totalCash: number;
  totalRecharged: number;
  totalConsumed: number;
  totalSettled: number;
  outstandingPayable: number;
  agentLedgerBalance: number;
  totalAgentFunding: number;
  totalBalanceReturnedToAgent: number;
  totalBalanceReturnedToCashbox: number;
}

export interface ServiceMachinesReportFilters {
  from?: string;
  to?: string;
  machineId?: string;
  cashboxId?: string;
  status?: 'all' | 'posted' | 'reversed';
}

export interface ServiceMachinesReportOperationRow {
  id: string;
  rowKind: 'transaction' | 'settlement';
  sourceType: 'recharge' | 'sale' | 'settlement';
  isReversalEntry: number;
  reversedFromId?: string | null;
  machineId?: string;
  machineName: string;
  provider?: string | null;
  agentName?: string | null;
  cashboxId?: string | null;
  cashboxName?: string | null;
  serviceName?: string | null;
  paymentMethod?: string | null;
  settlementKind?: string | null;
  fundingSource?: string | null;
  amount: number;
  cashCollected: number;
  commissionAmount: number;
  referenceCode?: string | null;
  status: string;
  note?: string | null;
  createdAt: string;
  machineDelta: number;
  cashboxIn: number;
  cashboxOut: number;
  netCashImpact: number;
  agentLedgerDelta: number;
  outstandingDelta: number;
}

export interface ServiceMachinesReportBreakdownRow {
  key: 'recharge' | 'sale' | 'settlement';
  label: string;
  operationCount: number;
  reversalEntryCount: number;
  reversedSourceCount: number;
  amount: number;
  cashCollected: number;
  commissionAmount: number;
  cashboxIn: number;
  cashboxOut: number;
  netCashImpact: number;
  machineDelta: number;
  agentLedgerDelta: number;
  outstandingDelta: number;
}

export interface ServiceMachinesReportMachineBucket {
  machineId: string;
  machineName: string;
  provider?: string | null;
  agentName?: string | null;
  operationCount: number;
  rechargeAmount: number;
  saleAmount: number;
  settlementAmount: number;
  cashCollected: number;
  commissionAmount: number;
  machineDelta: number;
  outstandingDelta: number;
  currentBalance: number;
  currentOutstandingPayable: number;
  currentAgentLedgerBalance: number;
  allowNegativeBalance: number;
}

export interface ServiceMachinesReportCashboxBucket {
  cashboxId: string;
  cashboxName: string;
  operationCount: number;
  cashboxIn: number;
  cashboxOut: number;
  netCashImpact: number;
}

export interface ServiceMachinesReportPayload {
  filters: ServiceMachinesReportFilters;
  summary: {
    operationCount: number;
    effectiveOperationCount: number;
    reversedSourceCount: number;
    reversalEntryCount: number;
    totalCommission: number;
    totalCashCollected: number;
    totalRechargeAmount: number;
    totalSaleAmount: number;
    totalSettlementAmount: number;
    totalAgentFunding: number;
    totalAgentSettlementFromCashbox: number;
    totalBalanceReturnedToAgent: number;
    totalBalanceReturnedToCashbox: number;
    netCashImpact: number;
    netMachineImpact: number;
    outstandingPayable: number;
    agentLedgerBalance: number;
  };
  breakdown: {
    recharge: ServiceMachinesReportBreakdownRow;
    sale: ServiceMachinesReportBreakdownRow;
    settlement: ServiceMachinesReportBreakdownRow;
  };
  machineBuckets: ServiceMachinesReportMachineBucket[];
  cashboxBuckets: ServiceMachinesReportCashboxBucket[];
  operations: ServiceMachinesReportOperationRow[];
  effectiveOperations: ServiceMachinesReportOperationRow[];
}

export interface ServiceMachinesOverview {
  machines: ServiceMachineRow[];
  transactions: ServiceMachineTransactionRow[];
  settlements: ServiceMachineSettlementRow[];
  cashboxes: Array<Pick<CashboxRow, 'id' | 'name' | 'balance'>>;
  summary: ServiceMachinesSummary;
}

export interface CashboxRow {
  id: string;
  code: string;
  name: string;
  cashboxKind: string;
  balance: number;
  transactionsCount: number;
}

export interface CashboxMovementRow {
  id: string;
  cashboxName: string;
  direction: 'in' | 'out';
  amount: number;
  refType: string;
  note?: string | null;
  createdAt: string;
}

export interface CashboxOverview {
  cashboxes: CashboxRow[];
  movements: CashboxMovementRow[];
}

export interface MainCashboxRow {
  id: string;
  code: string;
  name: string;
  balance: number;
  transactionsCount: number;
}

export interface MainCashboxTransferRow {
  id: string;
  mainCashboxName: string;
  direction: 'in' | 'out';
  amount: number;
  refType: string;
  note?: string | null;
  createdAt: string;
}

export interface MainCashboxOverview {
  mainCashboxes: MainCashboxRow[];
  transfers: MainCashboxTransferRow[];
}

export interface DrawerSessionRow {
  id: string;
  cashboxName: string;
  openingAmount: number;
  expectedAmount: number;
  closingAmount?: number | null;
  differenceAmount?: number | null;
  status: string;
  openedAt: string;
  closedAt?: string | null;
}

export interface DrawerMovementRow {
  id: string;
  drawerSessionId: string;
  movementType: string;
  amount: number;
  note?: string | null;
  createdAt: string;
}

export interface DrawerBalanceBreakdown {
  openingAmount: number;
  cashSalesIn: number;
  repairCollectionsIn: number;
  customerPaymentsIn: number;
  supplierReturnsIn: number;
  transfersIn: number;
  purchasePaymentsOut: number;
  returnRefundsOut: number;
  expensesOut: number;
  transfersOut: number;
  otherIn: number;
  otherOut: number;
  inflows: number;
  outflows: number;
  expectedAmount: number;
}

export interface DrawerReconciliationRow {
  id: string;
  sessionId: string;
  cashboxId: string;
  cashboxName: string;
  expectedAmount: number;
  actualAmount: number;
  differenceAmount: number;
  status: 'balanced' | 'shortage' | 'overage';
  reason?: string | null;
  adjustmentId?: string | null;
  correlationId?: string | null;
  createdAt: string;
  createdByName: string;
}

export interface DrawerOverview {
  sessions: DrawerSessionRow[];
  movements: DrawerMovementRow[];
  reconciliations: DrawerReconciliationRow[];
  activeSessionBreakdown?: DrawerBalanceBreakdown | null;
}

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

export interface DocumentOutputLog {
  id: string;
  docType: string;
  entityId: string;
  outputKind: string;
  actorUserId: string | null;
  fileName: string | null;
  filePath: string | null;
  createdAt: string;
  metadata?: Record<string, unknown> | null;
}

export interface InvoiceArchiveDocumentRow {
  id: string;
  docType: string;
  docNo: string;
  partyName: string;
  total: number;
  status: string;
  createdAt: string;
  linesCount: number;
}

export interface InvoiceArchiveSummary {
  documentsCount: number;
  salesTotal: number;
  purchasesTotal: number;
  returnsTotal: number;
}

export interface InvoiceArchiveOverview {
  documents: InvoiceArchiveDocumentRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: InvoiceArchiveSummary;
}

export interface ArchiveDocumentHeader {
  id: string;
  docNo: string;
  total: number;
  status: string;
  createdAt: string;
  partyName: string;
  phone?: string;
  whatsapp?: string;
  refundMethod?: string;
  purchaseNo?: string;
  notes?: string | null;
}

export interface ArchiveDocumentLine {
  sku?: string;
  name: string;
  qty: number;
  price?: number;
  cost?: number;
  discountTotal?: number;
  lineTotal: number;
}

export interface ArchiveDocumentPayment {
  method: string;
  amount: number;
  referenceCode?: string | null;
  walletId?: string | null;
  terminalId?: string | null;
  cashboxId?: string | null;
}

export interface ArchiveDocumentDetail {
  header?: ArchiveDocumentHeader;
  lines: ArchiveDocumentLine[];
  payments: ArchiveDocumentPayment[];
  outputLogs: DocumentOutputLog[];
}


export interface SupplierLedgerEntry {
  id: string;
  supplierName?: string;
  entryType: string;
  amount: number;
  balanceAfter: number;
  refType?: string | null;
  refId?: string | null;
  createdAt: string;
}

export interface SupplierListRow {
  id: string;
  code: string;
  name: string;
  phone?: string | null;
  whatsapp?: string | null;
  balance: number;
  notes?: string | null;
  tagsJson?: string | null;
  createdAt?: string;
  ledgerEntries: number;
}

export interface SuppliersOverview {
  items: SupplierListRow[];
  ledgers: SupplierLedgerEntry[];
}

export interface SupplierStatementPurchase {
  id: string;
  purchaseNo: string;
  status: string;
  total: number;
  createdAt: string;
}

export interface SupplierStatementPayload {
  supplier: Omit<SupplierListRow, 'ledgerEntries'> & { createdAt: string };
  ledger: SupplierLedgerEntry[];
  purchases: SupplierStatementPurchase[];
}

export type PurchasePaymentMethod = 'cash' | 'wallet' | 'credit' | 'card';
export type SupplierReturnRefundMethod = 'cash' | 'wallet' | 'credit';
export type PurchaseStatus = 'draft' | 'posted' | 'cancelled';

export interface PurchaseSupplierRow {
  id: string;
  code: string;
  name: string;
  balance: number;
}

export interface PurchaseProductRow {
  id: string;
  sku: string;
  name: string;
  costPrice: number;
  priceRetail: number;
}

export interface PurchaseOverviewRow {
  id: string;
  purchaseNo: string;
  status: PurchaseStatus;
  total: number;
  createdAt: string;
  postedAt?: string | null;
  supplierName: string;
  itemsCount: number;
}

export interface SupplierReturnOverviewRow {
  id: string;
  returnNo: string;
  total: number;
  refundMethod: SupplierReturnRefundMethod;
  createdAt: string;
  supplierName: string;
  purchaseNo: string;
}

export interface PurchasesOverview {
  suppliers: PurchaseSupplierRow[];
  products: PurchaseProductRow[];
  purchases: PurchaseOverviewRow[];
  supplierReturns: SupplierReturnOverviewRow[];
}

export interface PurchaseDetailsHeader {
  id: string;
  docNo: string;
  status: PurchaseStatus;
  total: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  notes?: string | null;
  createdAt: string;
  postedAt?: string | null;
  supplierId: string;
  partyName: string;
  phone?: string | null;
  whatsapp?: string | null;
}

export interface PurchaseDetailsLine {
  id: string;
  productId: string;
  sku: string;
  name: string;
  qty: number;
  cost: number;
  lineTotal: number;
}

export interface PurchaseDetailsPayment {
  id: string;
  method: PurchasePaymentMethod;
  amount: number;
  cashboxId?: string | null;
  walletId?: string | null;
  referenceCode?: string | null;
  createdAt: string;
}

export interface PurchaseReturnDetailsRow {
  id: string;
  returnNo: string;
  total: number;
  refundMethod: SupplierReturnRefundMethod;
  createdAt: string;
}

export interface PurchaseDetailsPayload {
  header: PurchaseDetailsHeader;
  lines: PurchaseDetailsLine[];
  payments: PurchaseDetailsPayment[];
  supplierReturns: PurchaseReturnDetailsRow[];
}

export interface StockCountProductRow {
  id: string;
  sku: string;
  name: string;
  qtyOnHand: number;
}

export interface StockCountSessionRow {
  id: string;
  sessionNo: string;
  status: string;
  note?: string | null;
  createdAt: string;
  postedAt?: string | null;
  linesCount: number;
  varianceLines: number;
  totalVariance: number;
}

export interface StockCountOverview {
  products: StockCountProductRow[];
  sessions: StockCountSessionRow[];
}

export interface StockCountSessionLine {
  productId: string;
  sku: string;
  name: string;
  expectedQty: number;
  countedQty: number;
  varianceQty: number;
}

export interface StockCountSessionDetail {
  session: StockCountSessionRow & { warehouseId?: string; createdBy?: string | null; postedBy?: string | null };
  lines: StockCountSessionLine[];
  outputLogs: DocumentOutputLog[];
}

export interface StockCountSessionMutationResult {
  sessionId: string;
  sessionNo?: string;
  createdAt?: string;
  postedAt?: string;
  varianceLines?: number;
  status?: string;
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
  login: (input: unknown) => GenericQuery;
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
  setProductCatalogActive: (input: unknown) => GenericQuery;
  deleteProductCatalog: (input: unknown) => GenericQuery;
  analyzeProductsImportFromDialog: () => Promise<QueryResult<ProductAnalyzeDialogResult>>;
  importProductsFromDialog: (actorUserId: string) => Promise<QueryResult<ProductImportExecutionResult>>;
  exportInventoryReport: (actorUserId: string) => SaveFileQuery;

  listCustomers: (filters?: unknown) => Promise<QueryResult<CustomersListResponse | CustomerRow[]>>;
  getCustomerDetails: (customerId: string) => Promise<QueryResult<CustomerDetailsPayload>>;
  createCustomer: (input: unknown) => GenericQuery;
  updateCustomer: (input: unknown) => GenericQuery;
  setCustomerActive: (input: unknown) => GenericQuery;
  addCustomerPayment: (input: unknown) => GenericQuery;
  adjustCustomerLoyalty: (input: unknown) => GenericQuery;
  exportCustomerStatementPdf: (customerId: string, actorUserId: string) => SaveFileQuery;

  listCategories: () => GenericListQuery;
  createCategory: (input: unknown) => GenericQuery;
  listSuppliers: () => Promise<QueryResult<SuppliersOverview>>;
  createSupplier: (input: unknown) => GenericQuery;
  getSupplierStatement: (supplierId: string) => Promise<QueryResult<SupplierStatementPayload>>;
  exportSupplierStatementPdf: (supplierId: string, actorUserId: string) => SaveFileQuery;
  getWalletTransfersOverview: () => Promise<QueryResult<WalletTransfersOverview>>;
  getWalletTransferSettlement: (filters?: WalletTransferSettlementFilters) => Promise<QueryResult<WalletTransferSettlementPayload>>;
  exportWalletTransferSettlementCsv: (filters?: WalletTransferSettlementFilters) => SaveFileQuery;
  exportWalletTransferSettlementPdf: (filters?: WalletTransferSettlementFilters) => SaveFileQuery;
  createWalletTransferOperation: (input: unknown) => GenericQuery;
  createWalletTransferWallet: (input: unknown) => GenericQuery;
  reverseWalletTransferOperation: (input: unknown) => GenericQuery;
  unlockWalletTransferWallet: (input: unknown) => GenericQuery;
  updateWalletTransferWallet: (input: unknown) => GenericQuery;
  setWalletTransferWalletActive: (input: unknown) => GenericQuery;
  deleteWalletTransferWallet: (input: unknown) => GenericQuery;
  getServiceMachinesOverview: () => Promise<QueryResult<ServiceMachinesOverview>>;
  getServiceMachinesReport: (filters?: ServiceMachinesReportFilters) => Promise<QueryResult<ServiceMachinesReportPayload>>;
  exportServiceMachinesReportCsv: (filters?: ServiceMachinesReportFilters) => SaveFileQuery;
  exportServiceMachinesReportPdf: (filters?: ServiceMachinesReportFilters) => SaveFileQuery;
  createServiceMachine: (input: unknown) => GenericQuery;
  updateServiceMachine: (input: unknown) => GenericQuery;
  setServiceMachineActive: (input: unknown) => GenericQuery;
  deleteServiceMachine: (input: unknown) => GenericQuery;
  rechargeServiceMachine: (input: unknown) => GenericQuery;
  sellServiceMachineBalance: (input: unknown) => GenericQuery;
  settleServiceMachineAgent: (input: unknown) => GenericQuery;
  reverseServiceMachineTransaction: (input: unknown) => GenericQuery;
  reverseServiceMachineSettlement: (input: unknown) => GenericQuery;
  listProductMedia: (productId: string) => Promise<QueryResult<ProductMediaRow[]>>;
  addProductMedia: (input: unknown) => GenericQuery;
  updateProductMediaMeta: (input: unknown) => GenericQuery;
  setPrimaryProductMedia: (input: unknown) => GenericQuery;
  deleteProductMedia: (input: unknown) => GenericQuery;
  pickProductMedia: () => GenericQuery;
  listWallets: () => Promise<QueryResult<WalletsOverview>>;
  transferWallets: (input: unknown) => GenericQuery;
  listTerminals: () => Promise<QueryResult<TerminalRow[]>>;
  createTerminal: (input: unknown) => GenericQuery;
  listExpenses: () => Promise<QueryResult<ExpensesOverview>>;
  createExpenseCategory: (input: unknown) => GenericQuery;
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
  createRepair: (input: unknown) => Promise<QueryResult<RepairCreateResult>>;
  changeRepairStatus: (input: unknown) => GenericQuery;
  addRepairPayment: (input: unknown) => GenericQuery;

  getPurchasesOverview: () => Promise<QueryResult<PurchasesOverview>>;
  createPurchase: (input: unknown) => GenericQuery;
  updatePurchaseDraft: (input: unknown) => GenericQuery;
  cancelPurchaseDraft: (input: unknown) => GenericQuery;
  addPurchasePayment: (input: unknown) => GenericQuery;
  getPurchaseDetails: (purchaseId: string) => Promise<QueryResult<PurchaseDetailsPayload>>;
  postPurchase: (input: unknown) => GenericQuery;
  createSupplierReturn: (input: unknown) => GenericQuery;

  getInvoiceArchiveOverview: (filters?: unknown) => Promise<QueryResult<InvoiceArchiveOverview>>;
  getArchiveDocument: (docType: string, entityId: string) => Promise<QueryResult<ArchiveDocumentDetail>>;
  exportArchiveDocumentPdf: (docType: string, entityId: string, actorUserId: string) => SaveFileQuery;
  exportArchiveBundlePdf: (documents: Array<{ docType: string; entityId: string }>, actorUserId: string) => SaveFileQuery;

  getStockCountOverview: () => Promise<QueryResult<StockCountOverview>>;
  createStockCountSession: (input: unknown) => Promise<QueryResult<StockCountSessionMutationResult>>;
  getStockCountSessionDetails: (sessionId: string) => Promise<QueryResult<StockCountSessionDetail>>;
  updateStockCountSession: (input: unknown) => Promise<QueryResult<StockCountSessionMutationResult>>;
  approveStockCountSession: (input: unknown) => Promise<QueryResult<StockCountSessionMutationResult>>;
  recountStockCountSession: (input: unknown) => Promise<QueryResult<StockCountSessionMutationResult>>;
  postStockCountSession: (input: unknown) => Promise<QueryResult<StockCountSessionMutationResult>>;
  exportStockCountSheet: (sessionId: string, actorUserId: string) => SaveFileQuery;
  exportStockCountSheetPdf: (sessionId: string, actorUserId: string) => SaveFileQuery;
  importStockCountSheet: (sessionId: string, actorUserId: string) => GenericQuery;

  getBarcodeOverview: (search?: string) => GenericQuery;
  saveBarcodeConfig: (input: unknown) => GenericQuery;
  generateMissingBarcodes: (input: unknown) => GenericQuery;
  buildBarcodeLabels: (input: unknown) => GenericQuery;

  getLoyaltyOverview: () => Promise<QueryResult<LoyaltyOverview>>;
  listCampaigns: () => GenericQuery;
  estimateCampaignAudience: (segmentJson: string) => GenericQuery;
  createCampaign: (input: unknown) => GenericQuery;
  updateCampaignStatus: (input: unknown) => GenericQuery;
  executeCampaign: (input: unknown) => GenericQuery;
  listSalesStaff: () => Promise<QueryResult<SalesStaffRow[]>>;
  createSalesStaff: (input: unknown) => GenericQuery;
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
  updateSetting: (input: unknown) => GenericQuery;
  getAdminOverview: () => Promise<QueryResult<AdminOverview>>;
  getFinancialControlHistory: (filters?: FinancialControlActionFilters) => Promise<QueryResult<FinancialControlActionListResponse>>;
  getFinancialControlActionDetails: (actionId: string) => Promise<QueryResult<FinancialControlActionDetail>>;
  getDeveloperAssistantOverview: () => Promise<QueryResult<DevAssistantOverview>>;
  pickDeveloperAssistantFiles: (projectRoot?: string) => Promise<QueryResult<{ canceled: boolean; files: string[] }>>;
  discoverDeveloperAssistantFiles: (input: unknown) => Promise<QueryResult<DevAssistantDiscoveryResult>>;
  runDeveloperAssistantTask: (input: unknown) => Promise<QueryResult<DevAssistantResult>>;
  getAdminPermissionMatrix: () => Promise<QueryResult<AdminPermissionMatrix>>;
  getAdminRoleTemplates: () => GenericQuery;
  createAdminUser: (input: unknown) => GenericQuery;
  updateAdminUser: (input: unknown) => GenericQuery;
  setAdminUserActive: (input: unknown) => GenericQuery;
  setAdminUserPassword: (input: unknown) => GenericQuery;
  setAdminUserRoles: (input: unknown) => GenericQuery;
  setAdminRolePermissions: (input: unknown) => GenericQuery;
  applyAdminRoleTemplate: (input: unknown) => GenericQuery;
  copyAdminRolePermissions: (input: unknown) => GenericQuery;

  createTreasuryAdjustment: (input: unknown) => GenericQuery;
  createPartnerAdjustment: (input: unknown) => GenericQuery;

  getWhatsAppStatus: () => Promise<QueryResult<WhatsAppStatus>>;
  listWhatsAppLogs: (input?: unknown) => Promise<QueryResult<WhatsAppLogRow[]>>;
  listWhatsAppTemplates: () => Promise<QueryResult<WhatsAppTemplateRow[]>>;
  saveWhatsAppTemplate: (input: unknown) => GenericQuery;
  deleteWhatsAppTemplate: (input: unknown) => GenericQuery;
  queueWhatsAppMessage: (input: unknown) => GenericQuery;
  processWhatsAppQueue: (limit?: number) => Promise<QueryResult<WhatsAppProcessResult>>;
  getWhatsAppQueueOverview: () => Promise<QueryResult<WhatsAppQueueOverview>>;
  cancelWhatsAppQueueItem: (input: unknown) => GenericQuery;
  retryWhatsAppQueueItem: (input: unknown) => GenericQuery;
  reconnectWhatsApp: () => GenericQuery;
  disconnectWhatsApp: (actorUserId: string) => GenericQuery;
  sendWhatsAppTest: (actorUserId: string) => GenericQuery;
  sendWhatsAppMessage: (input: unknown) => GenericQuery;
  sendInvoiceWhatsApp: (saleId: string, actorUserId: string) => GenericQuery;
  sendCustomerStatementWhatsApp: (customerId: string, actorUserId: string) => GenericQuery;
  sendCustomerWhatsApp: (customerId: string, message: string, actorUserId: string) => GenericQuery;
  sendSupplierWhatsApp: (supplierId: string, message: string, actorUserId: string) => GenericQuery;
  sendSupplierStatementWhatsApp: (supplierId: string, actorUserId: string) => GenericQuery;

  listSales: (search?: string) => Promise<QueryResult<SaleListRow[]>>;
  getSaleDetails: (saleId: string) => Promise<QueryResult<SaleDetailsPayload>>;
  createSale: (input: unknown) => GenericQuery;
  createReturn: (input: unknown) => GenericQuery;
  createExpense: (input: unknown) => GenericQuery;
  transferToMainCashbox: (input: unknown) => GenericQuery;
  openDrawer: (input: unknown) => GenericQuery;
  closeDrawer: (input: unknown) => GenericQuery;
}
