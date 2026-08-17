import type { PosSessionContext } from './pos.js';
import type {
  CompatibilityApprovalState,
  CompatibilityFitPrecision,
  CompatibilityConflict,
  CompatibilityGraphResult,
  CompatibilityGraphRuntimeEdge,
  CompatibilityProfile,
  CompatibilityProfileType,
  CompatibilityRule,
  CompatibilityRuleEntityType,
  CompatibilityRuleType,
  CompatibilitySaleRuntimeCheck,
  CompatibilityShortestPathResult,
  CompatibilityStudioOverview,
  CompatibilityValidationResult,
  DeviceModel,
  ProductCompatibilityLink,
  ProductCompatibilityRelationType,
  ProductCompatibilitySuggestion,
  ProductBestPickResult,
  ProductLocation,
  RetailIntelligenceHealthSummary,
  StorageLocation,
  StorageLocationType
} from './domain.js';
import type { CustomerRuntimeMode } from './domain.js';
import type {
  CustomerMemoryListResponse,
  MarketingGrowthOverview,
  MarketingCouponRecommendation,
  MarketingPersistedCoupon,
  MarketingCouponRecommendationFilters,
  CustomerMemoryProfile,
  CustomerMemoryRefreshResult,
  BehavioralScore,
  CustomerIntelligenceProfile
} from './marketing.js';
export type QueryResult<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  deviceKey?: string | null;
  scannerLabel?: string | null;
  staffId?: string | null;
};

export type QueryListResult<T = unknown> = QueryResult<T[]>;
export type GenericQuery = Promise<QueryResult>;
export type GenericListQuery = Promise<QueryListResult>;
export type SaveFileResult = { canceled?: boolean; filePath?: string; count?: number; files?: string[] };
export type SaveFileQuery = Promise<QueryResult<SaveFileResult>>;
export type ReconcileActionType = 'sync_customer_balance' | 'sync_supplier_balance';
export type ReconcileScope = 'customers' | 'suppliers' | 'all';
export type SeverityLevel = 'high' | 'medium' | 'low';

export type ReportComparisonMode = 'previous_period' | 'same_period_last_month' | 'none';
export interface ReportFilters {
  from?: string;
  to?: string;
  compare?: ReportComparisonMode;
  branchId?: string;
  productId?: string;
}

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
  publicTrackingCode?: string;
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
  publicTrackingCode?: string;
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
  customerMode?: CustomerRuntimeMode | string | null;
  isAnonymous?: number | boolean;
  isQuickCustomer?: number | boolean;
  marketingOptIn?: number | boolean;
  createdFrom?: string | null;
  normalizedPhone?: string | null;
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


export interface ServiceMachineReconciliationRow {
  id: string;
  machineId: string;
  machineName: string;
  provider?: string | null;
  expectedBalance: number;
  actualBalance: number;
  differenceAmount: number;
  collectedAmount: number;
  saleAmount: number;
  saleCount: number;
  commissionMode: 'percentage' | 'fixed_per_tx' | 'hybrid';
  commissionPercentage: number;
  fixedCommissionFee: number;
  commissionAmount: number;
  netSettlement: number;
  status: 'matched' | 'shortage' | 'surplus' | 'review';
  decisionAction?: 'matched_no_change' | 'review_only' | 'apply_difference' | string;
  decisionStatus?: 'matched' | 'review_pending' | 'surplus_applied' | 'shortage_applied' | string;
  decisionReason?: string | null;
  applyToSystem?: number;
  balanceAdjustmentAmount?: number;
  machineBalanceBefore?: number;
  machineBalanceAfter?: number;
  journalId?: string | null;
  periodStartAt?: string | null;
  periodEndAt?: string | null;
  firstSaleAt?: string | null;
  lastSaleAt?: string | null;
  reviewStatus?: 'pending' | 'approved' | 'rejected' | 'closed' | string;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
  resolutionJournalId?: string | null;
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


export interface FraudFlagRow {
  id: string;
  entityType: string;
  entityId: string;
  ruleKey: string;
  severity: 'low' | 'medium' | 'high' | 'critical' | string;
  title: string;
  details?: string | null;
  status: 'open' | 'resolved' | 'dismissed' | string;
  metadataJson?: string | null;
  createdAt: string;
  riskScore?: number | null;
  enforcementAction?: 'allow' | 'review' | 'approval_required' | 'block' | string | null;
  updatedAt?: string | null;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
}



export interface FraudRiskDashboardSummary {
  total: number;
  open: number;
  resolved: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  maxRiskScore: number;
  avgRiskScore: number;
  liveRiskScore: number;
  enforcementAction: 'allow' | 'review' | 'approval_required' | 'block' | string;
}

export interface FraudRiskBucketRow {
  severity?: string;
  action?: string;
  entityType?: string;
  ruleKey?: string;
  title?: string | null;
  count: number;
  openCount?: number;
  maxRiskScore?: number;
  avgRiskScore?: number;
}

export interface FraudRiskTrendRow {
  day: string;
  total: number;
  highRisk: number;
  openCount: number;
}

export interface FraudRiskEntityRow {
  entityType: string;
  entityId: string;
  flagsCount: number;
  openCount: number;
  maxRiskScore: number;
  rules?: string | null;
}

export interface FraudRiskDashboard {
  filters: { days: number; status: string; entityType: string; since: string };
  summary: FraudRiskDashboardSummary;
  severityBuckets: FraudRiskBucketRow[];
  actionBuckets: FraudRiskBucketRow[];
  entityBuckets: FraudRiskBucketRow[];
  ruleBuckets: FraudRiskBucketRow[];
  trend: FraudRiskTrendRow[];
  topRiskEntities: FraudRiskEntityRow[];
  recentFlags: FraudFlagRow[];
}

export interface IntelligenceLogRow {
  id: string;
  eventType: string;
  source: string;
  actorUserId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  amount?: number | null;
  riskScore: number;
  decision: 'allow' | 'review' | 'approval_required' | 'block' | string;
  reasons?: string | null;
  payloadJson?: string | null;
  approvalStatus?: 'none' | 'pending' | 'approved' | 'rejected' | 'replayed' | string | null;
  replayKey?: string | null;
  createdAt: string;
}

export interface ServiceMachinesOverview {
  machines: ServiceMachineRow[];
  transactions: ServiceMachineTransactionRow[];
  settlements: ServiceMachineSettlementRow[];
  reconciliations: ServiceMachineReconciliationRow[];
  cashboxes: Array<Pick<CashboxRow, 'id' | 'name' | 'balance'>>;
  fraudFlags?: FraudFlagRow[];
  summary: ServiceMachinesSummary;
}

export interface CashboxRow {
  id: string;
  code: string;
  name: string;
  cashboxKind: string;
  balance: number;
  transactionsCount: number;
  state?: string;
  allowNegative?: number;
  maxTransactionAmount?: number;
  requireApprovalAbove?: number;
  currency?: string;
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
  reconciliations: CashboxReconciliationRow[];
  auditLogs?: CashboxAuditLogRow[];
  fraudFlags?: FraudFlagRow[];
}

export interface MainCashboxRow {
  id: string;
  code: string;
  name: string;
  cashboxKind?: string;
  balance: number;
  transactionsCount: number;
  state?: string;
  allowNegative?: number;
  maxTransactionAmount?: number;
  requireApprovalAbove?: number;
  currency?: string;
}

export interface CashboxReconciliationRow {
  id: string;
  cashboxId: string;
  cashboxName: string;
  expectedAmount: number;
  actualAmount: number;
  differenceAmount: number;
  status: string;
  reason?: string | null;
  journalId?: string | null;
  movementId?: string | null;
  correlationId?: string | null;
  createdAt: string;
  createdByName?: string | null;
}


export interface CashboxAuditLogRow {
  id: string;
  cashboxId: string;
  cashboxName?: string | null;
  action: string;
  actorName?: string | null;
  reason?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  metadataJson?: string | null;
  createdAt: string;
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
  reconciliations: CashboxReconciliationRow[];
  auditLogs?: CashboxAuditLogRow[];
  fraudFlags?: FraudFlagRow[];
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
  queueId?: string | null;
  recipientName?: string | null;
  recipientPhone: string;
  messageType: string;
  messageBody: string;
  status: string;
  errorMessage?: string | null;
  attemptNo?: number | null;
  sourceModule?: string | null;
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

export interface WhatsAppQueueCenterRow {
  id: string;
  recipientType: string;
  recipientId?: string | null;
  recipientName?: string | null;
  recipientPhone: string;
  messageType: string;
  payloadText: string;
  sourceModule?: string | null;
  status: string;
  attemptsCount: number;
  maxAttempts?: number;
  scheduledAt: string;
  createdAt: string;
  lockedAt?: string | null;
  sentAt?: string | null;
  processedAt?: string | null;
  nextRetryAt?: string | null;
  failedReason?: string | null;
  mediaPath?: string | null;
  employeeId?: string | null;
  shiftDate?: string | null;
  shiftStart?: string | null;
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

export type WorkdayKey = 'sat' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri';

export interface EmployeeWorkSchedule {
  staffId: string;
  staffName: string;
  whatsappPhone?: string | null;
  autoQrEnabled: boolean;
  workDays: WorkdayKey[];
  shiftStartTime: string;
  shiftEndTime: string;
  sendQrMinutesBefore: number;
  updatedAt?: string | null;
}

export interface UpcomingQrDelivery {
  staffId: string;
  staffName: string;
  workDate: string;
  deliveryAt: string;
  nextShiftDate: string;
  scheduledSendTime: string;
  shiftStartTime: string;
  shiftEndTime: string;
  status: string;
  queueId?: string | null;
  deliveryKey: string;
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

export interface FeasibilityProfileSetting {
  projectName?: string;
  businessType?: string;
  capital?: number;
  currency?: string;
  studyPeriodLabel?: string;
}

export interface FeasibilityStartupCostsSetting {
  equipment?: number;
  devices?: number;
  licenses?: number;
  decor?: number;
  openingStock?: number;
  other?: number;
}

export interface FeasibilityOperatingAssumptionsSetting {
  rent?: number;
  utilities?: number;
  marketing?: number;
  maintenance?: number;
  administrative?: number;
  workingDays?: number;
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

export interface TelegramConfigSetting {
  enabled?: boolean;
  botToken?: string;
  ownerChatIds?: string[];
  adminChatIds?: string[];
  inventoryChatIds?: string[];
  marketingChatIds?: string[];
  alertSeverity?: SeverityLevel;
  pollingIntervalSeconds?: number;
}

export interface TelegramRuntimeStatus {
  enabled: boolean;
  running: boolean;
  status: 'disabled' | 'idle' | 'polling' | 'degraded' | 'error';
  lastPollAt?: string | null;
  lastError?: string | null;
  processedCount: number;
  skippedCount: number;
  sentCount: number;
  failedCount: number;
  botTokenMasked?: string | null;
  pollingStatus?: string;
  lastCommand?: string | null;
  lastCommandAt?: string | null;
  failedCommandCount?: number;
  rateLimitedCommandCount?: number;
}

export interface TelegramBotInfo {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
  can_join_groups?: boolean;
  can_read_all_group_messages?: boolean;
  supports_inline_queries?: boolean;
}

export interface TelegramAuthorizationDebug {
  incomingChatId: string;
  normalizedChatId: string | null;
  configuredOwnerChatIds: string[];
  configuredAdminChatIds: string[];
  configuredInventoryChatIds: string[];
  configuredMarketingChatIds: string[];
  matchedRole: string | null;
  isAuthorized: boolean;
  authorizationReason: string;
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
  staffId?: string | null;
  staffName?: string | null;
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
  staffId?: string | null;
  staffName?: string | null;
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

export interface LowStockReportRow {
  productId?: string;
  name: string;
  sku?: string | null;
  qtyOnHand: number;
  minStock: number;
}

export interface TopProductReportRow {
  productId?: string;
  name: string;
  qty: number;
  total: number;
}

export interface ProductCatalogSummary {
  totalProducts: number;
  activeProducts: number;
  inactiveProducts: number;
  totalQtyOnHand: number;
  inventoryCostValue: number;
  inventoryRetailValue: number;
  expectedValueSpread: number;
  lowStockProducts: number;
  noSalesProducts: number;
}

export interface ProductProfitabilityRow {
  productId: string;
  sku: string;
  name: string;
  isActive: number;
  qtyOnHand: number;
  minStock: number;
  unitPrice: number;
  unitCost: number;
  unitProfit: number;
  marginPct: number;
  soldQty: number;
  returnedQty: number;
  netSoldQty: number;
  purchasedQty: number;
  supplierReturnedQty: number;
  revenue: number;
  cogs: number;
  netProfit: number;
  turnoverRate: number;
  averageInventoryQty: number;
  averageDailySales: number;
  averageWeeklySales: number;
  expectedSellThroughDays: number | null;
  currentInventoryCostValue: number;
  currentInventoryRetailValue: number;
  expectedStockProfit: number;
  lastSaleAt?: string | null;
  warnings: string[];
}

export interface ProductFeasibilityRow extends ProductProfitabilityRow {
  breakEvenUnits: number | null;
  breakEvenSalesValue: number | null;
  recommendedAction: 'استمر' | 'زود الكمية' | 'قلل السعر' | 'ارفع السعر' | 'أوقف الشراء' | 'راكد يحتاج تصفية';
}

export interface BusinessFeasibilitySummary {
  capitalInInventory: number;
  revenueTotal: number;
  cogsTotal: number;
  expensesTotal: number;
  netProfit: number;
  profitMarginPct: number;
  inventoryTurnoverRate: number;
  averageInvoice: number;
  dailyBreakEvenSales: number;
  minimumDailySalesForExpenses: number;
  projectedMonthlyProfit: number;
  periodDays: number;
}

export interface FeasibilityInsight {
  key: string;
  tone: 'neutral' | 'warning' | 'success';
  text: string;
  productId?: string | null;
}

export interface FeasibilityProjectBasics {
  projectName: string;
  businessType: string;
  capital: number;
  studyPeriodLabel: string;
  currency: string;
  branchesCount: number;
  employeesCount: number;
  capitalSource: 'actual' | 'assumption';
  businessTypeSource: 'actual' | 'assumption';
}

export interface FeasibilityStartupCostsSummary {
  equipment: number;
  devices: number;
  licenses: number;
  decor: number;
  openingStock: number;
  other: number;
  total: number;
  source: 'assumption';
}

export interface FeasibilityMonthlyCostsSummary {
  rent: number;
  salaries: number;
  utilities: number;
  marketing: number;
  maintenance: number;
  administrative: number;
  purchaseCost: number;
  totalMonthlyCosts: number;
  sources: {
    rent: 'assumption';
    salaries: 'actual';
    utilities: 'assumption';
    marketing: 'assumption';
    maintenance: 'assumption';
    administrative: 'assumption';
    purchaseCost: 'actual';
  };
}

export interface FeasibilityRevenueProjection {
  averageDailySales: number;
  workingDays: number;
  expectedMonthlyRevenue: number;
  expectedAnnualRevenue: number;
  averageDailySalesSource: 'actual';
  workingDaysSource: 'actual' | 'assumption';
}

export interface FeasibilityBreakEvenSummary {
  fixedCosts: number;
  averageMarginPct: number;
  requiredSalesValue: number;
  expectedDaysToBreakEven: number | null;
}

export interface FeasibilityProfitLossSummary {
  totalRevenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  netProfitPct: number;
}

export interface FeasibilityCapitalRecoverySummary {
  investedCapital: number;
  averageMonthlyNetProfit: number;
  recoveryMonths: number | null;
  investedCapitalSource: 'actual' | 'assumption' | 'mixed';
}

export interface FeasibilityProjectAssessment {
  rating: 'ضعيف' | 'متوسط' | 'جيد' | 'ممتاز';
  riskLevel: 'منخفضة' | 'متوسطة' | 'مرتفعة';
  riskScorePct: number;
  autoRecommendations: string[];
  warnings: string[];
  bestSellingSuggestions: string[];
}

export interface FeasibilityAnalysisFilters {
  from?: string;
  to?: string;
}

export type FeasibilityProductStatus = 'excellent' | 'profitable' | 'stable' | 'weak' | 'stagnant' | 'risk' | 'loss' | 'review';
export type FeasibilityProductDecision = 'keep' | 'reorder' | 'liquidate' | 'stop' | 'adjust_price' | 'complete_data';
export type FeasibilityCostSource = 'actual_purchase' | 'product_cost' | 'missing';

export interface FeasibilityConfidenceBadge {
  score: number;
  level: 'high' | 'medium' | 'low' | 'critical';
  label: string;
  reason: string;
}

export interface ProductAnalysisTimeline {
  lastSaleAt: string | null;
  lastPurchaseAt: string | null;
  lastCostChangeAt: string | null;
  lastReturnAt: string | null;
  lastStockMovementAt: string | null;
}

export interface FeasibilityProductRow {
  productId: string;
  sku: string;
  name: string;
  isActive: number;
  categoryName?: string | null;
  supplierName?: string | null;
  purchaseHistoryCount?: number;
  purchaseCostSpreadPct?: number | null;
  primarySupplierSharePct?: number | null;
  unitCost: number;
  costSource: FeasibilityCostSource;
  productCost: number | null;
  avgPurchaseCost: number | null;
  costVariancePct: number | null;
  salePrice: number;
  unitProfit: number;
  profitMarginPct: number;
  soldQty: number;
  returnedQty: number;
  netSoldQty: number;
  revenue: number;
  cost: number;
  netProfit: number;
  averageSellingPrice: number;
  averageCost: number;
  roiPct: number | null;
  revenueContributionPct: number;
  turnoverRate: number;
  averageDailySales: number;
  inventoryCoverageDays: number | null;
  stockQty: number;
  minStock: number;
  reorderQty: number;
  stockCostValue: number;
  stockRetailValue: number;
  lastSaleAt: string | null;
  lastPurchaseAt?: string | null;
  lastReturnAt?: string | null;
  lastCostChangeAt?: string | null;
  lastStockMovementAt?: string | null;
  daysSinceLastSale: number | null;
  profitToCapitalPct: number | null;
  status: FeasibilityProductStatus;
  statusLabel: string;
  decision: FeasibilityProductDecision;
  decisionLabel: string;
  warnings: string[];
  health?: ProductHealthScore;
  inventory?: ProductInventoryIntelligence;
  costAccuracy?: CostAccuracyAnalysis;
  confidence?: FeasibilityConfidenceBadge;
  timeline?: ProductAnalysisTimeline;
  recommendations?: ProductRecommendation[];
  insights?: InsightItem[];
}

export interface FeasibilityExpenseRow {
  categoryName: string;
  amount: number;
  sharePct: number;
  source: 'expenses' | 'payroll' | 'commission';
}

export interface ProductRecommendation {
  severity: 'info' | 'warning' | 'critical';
  impact: string;
  expectedOutcome: string;
  action: string;
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low';
}


export interface FeasibilityInsightItem {
  key: string;
  title: string;
  message: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
  impactAmount?: number;
  productId?: string | null;
  action?: string;
}

export interface FeasibilityDataWarning {
  code: string;
  severity: 'warning' | 'danger';
  message: string;
}

// ===== Cost Accuracy Types =====
export interface CostAccuracyWarning {
  type: 'missing_cost' | 'cost_variance' | 'zero_cost_with_sales' | 'no_purchase_history' | 'high_margin_unverified' | 'unstable_supplier_costs' | 'low_confidence_calculation';
  severity: 'critical' | 'high' | 'medium' | 'low';
  message: string;
  reason?: string;
}

export interface CostAccuracyAnalysis {
  productId: string;
  sku: string;
  name: string;
  costSource: FeasibilityCostSource;
  productCost: number | null;
  avgPurchaseCost: number | null;
  hasPurchaseHistory: boolean;
  costVariancePct: number | null;
  warnings: CostAccuracyWarning[];
  confidenceLevel: 'high' | 'medium' | 'low' | 'critical';
  confidenceScore: number;
  marginConfidenceScore: number;
  marginWarning?: string;
}

export interface CostAccuracySummary {
  totalProducts: number;
  criticalCount: number;
  lowCount: number;
  mediumCount: number;
  highCount: number;
  averageConfidenceScore: number;
  dataQualityWarnings: number;
  needsAttention: number;
}

export interface FeasibilityAnalysis {
  generatedAt: string;
  filters: Required<Pick<FeasibilityAnalysisFilters, 'from' | 'to'>>;
  period: { from: string; to: string; days: number; label: string };
  executiveOverview: {
    verdict: string;
    revenue: number;
    cogs: number;
    grossProfit: number;
    expenses: number;
    netProfit: number;
    profitMarginPct: number;
    averageDailyRevenue: number;
    requiredDailyRevenue: number | null;
    breakEvenGap: number | null;
    topAction: string;
  };
  financialHealth: {
    invoicesCount: number;
    returnsCount: number;
    returnsTotal: number;
    averageInvoice: number;
    grossMarginPct: number;
    netMarginPct: number;
    cogsRatioPct: number;
    expenseRatioPct: number;
    dailyNetProfit: number;
    payrollExpenses: number;
    commissionExpenses: number;
  };
  productProfitability: {
    productsCount: number;
    profitableCount: number;
    weakCount: number;
    stagnantCount: number;
    lossCount: number;
    riskCount: number;
    topProfitProducts: FeasibilityProductRow[];
    topSellingProducts: FeasibilityProductRow[];
    weakMarginProducts: FeasibilityProductRow[];
    lossMakingProducts: FeasibilityProductRow[];
    reorderCandidates: FeasibilityProductRow[];
    priceAdjustmentCandidates: FeasibilityProductRow[];
  };
  inventoryCapital: {
    totalStockQty: number;
    stockCostValue: number;
    stockRetailValue: number;
    expectedGrossProfitInStock: number;
    inventoryCoverageDays: number | null;
    lowStockCount: number;
    deadStockCapital: number;
    reorderCandidates: FeasibilityProductRow[];
  };
  expenseAnalysis: {
    totalExpenses: number;
    directExpenses: number;
    payrollExpenses: number;
    commissionExpenses: number;
    dailyAverage: number;
    ratioToRevenuePct: number;
    rows: FeasibilityExpenseRow[];
  };
  breakEvenAnalysis: {
    fixedExpenses: number;
    averageMarginPct: number;
    breakEvenSales: number | null;
    requiredDailySales: number | null;
    actualDailySales: number;
    safetyGap: number | null;
    status: string;
    capitalToRecover: number;
    monthlyNetProfit: number;
    capitalRecoveryMonths: number | null;
  };
  deadStock: {
    rows: FeasibilityProductRow[];
    capitalValue: number;
    productsCount: number;
    liquidationCandidates: FeasibilityProductRow[];
  };
  smartInsights: FeasibilityInsightItem[];
  scenarioBase: {
    revenue: number;
    cogs: number;
    expenses: number;
    soldQty: number;
    averageUnitPrice: number;
    averageUnitCost: number;
    grossMarginPct: number;
    capitalToRecover: number;
  };
  productHealth: {
    summary: ProductHealthSummary;
    rows: ProductHealthScore[];
  };
  healthDashboard: {
    totalProducts: number;
    excellentCount: number;
    profitableCount: number;
    stableCount: number;
    weakCount: number;
    stagnantCount: number;
    riskCount: number;
    lossCount: number;
    dangerousCount: number;
    frozenCapitalValue: number;
    estimatedLossExposure: number;
    inventoryRiskPct: number;
    topRiskProducts: FeasibilityProductRow[];
  };
  inventoryIntelligence: {
    summary: InventoryHealthSummary;
    rows: ProductInventoryIntelligence[];
  };
  insightsReport: InsightsReport;
  productDetails: FeasibilityProductRow[];
  dataQuality: {
    salesRows: number;
    expenseRows: number;
    productRows: number;
    productsUsingActualPurchaseCost: number;
    productsUsingProductCost: number;
    productsMissingCost: number;
    warnings: FeasibilityDataWarning[];
    costAccuracySummary?: CostAccuracySummary;
  };
}

export interface FeasibilityScenarioInput extends FeasibilityAnalysisFilters {
  productId?: string | null;
  priceChangePct?: number;
  costChangePct?: number;
  expensesChangePct?: number;
  expectedQtyChangePct?: number;
  expectedSoldQty?: number | null;
  sellingPrice?: number | null;
  unitCost?: number | null;
  quantity?: number | null;
  discountPct?: number;
  expectedReturnQty?: number | null;
}

export interface FeasibilityScenarioSnapshot {
  revenue: number;
  cogs: number;
  expenses: number;
  grossProfit: number;
  netProfit: number;
  profitMarginPct: number;
  breakEvenSales: number | null;
  capitalRecoveryMonths: number | null;
  roiPct: number;
  healthStatus: FeasibilityProductStatus | 'unknown';
  healthScore: number | null;
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low' | 'critical';
}

export interface FeasibilityScenarioResult {
  filters: Required<Pick<FeasibilityAnalysisFilters, 'from' | 'to'>>;
  productId?: string | null;
  subject?: {
    productId: string;
    sku: string;
    name: string;
    currentStatus: FeasibilityProductStatus;
    currentHealthScore: number | null;
  } | null;
  inputs: Required<Omit<FeasibilityScenarioInput, 'from' | 'to' | 'productId' | 'expectedSoldQty' | 'sellingPrice' | 'unitCost' | 'quantity' | 'expectedReturnQty'>> & {
    expectedSoldQty: number;
    sellingPrice: number | null;
    unitCost: number | null;
    quantity: number | null;
    expectedReturnQty: number;
  };
  before: FeasibilityScenarioSnapshot;
  after: FeasibilityScenarioSnapshot;
  revenue: number;
  cogs: number;
  expenses: number;
  grossProfit: number;
  netProfit: number;
  profitMarginPct: number;
  breakEvenSales: number | null;
  capitalRecoveryMonths: number | null;
  roiPct: number;
  healthImpact: {
    originalStatus: FeasibilityProductStatus | 'unknown';
    projectedStatus: FeasibilityProductStatus | 'unknown';
    deltaScore: number | null;
  };
  confidenceScore: number;
  delta: {
    revenue: number;
    cogs: number;
    expenses: number;
    netProfit: number;
    profitMarginPct: number;
    roiPct: number;
    healthScore: number | null;
    confidenceScore: number;
  };
  warnings: string[];
}

export interface FeasibilityOverview {
  totalRevenue: number;
  cogs: number;
  totalExpenses: number;
  netProfit: number;
  profitMarginPct: number;
  inventoryCapital: number;
}

export interface FeasibilityProductProfitabilityRow {
  productId: string;
  sku: string;
  name: string;
  unitCost: number;
  productCost?: number | null;
  avgPurchaseCost?: number | null;
  costVariancePct?: number | null;
  salePrice: number;
  soldQty: number;
  netSoldQty?: number;
  stockQty: number;
  turnoverRate?: number;
  inventoryCoverageDays?: number | null;
  lastSaleAt?: string | null;
  daysSinceLastSale?: number | null;
  revenue: number;
  cost: number;
  profit: number;
  profitMarginPct: number;
  profitToCapitalPct?: number | null;
  warnings: string[];
}

// Product Health Engine Types
export type ProductHealthStatus = 'excellent' | 'profitable' | 'stable' | 'weak' | 'stagnant' | 'risk' | 'loss' | 'review';

export interface ProductHealthScore {
  productId: string;
  status: ProductHealthStatus;
  statusLabel: string;
  score: number;
  marginScore: number;
  profitMarginScore: number;
  salesVelocityScore: number;
  turnoverScore: number;
  capitalEfficiencyScore: number;
  recencyScore: number;
  costStabilityScore: number;
  demandScore: number;
  stockRiskScore: number;
  daysSinceLastSale: number | null;
  profitToCapitalPct: number | null;
  reasons: string[];
}

export interface ProductHealthSummary {
  excellentCount: number;
  profitableCount: number;
  stableCount: number;
  weakCount: number;
  stagnantCount: number;
  riskCount: number;
  lossCount: number;
  reviewCount: number;
}

// Inventory Intelligence Types
export interface InventoryHealthSummary {
  totalInventoryValue: number;
  avgInventoryCoverageDays: number | null;
  nearDepletionCount: number;
  fastMovingCount: number;
  slowMovingCount: number;
  stagnantCount: number;
  frozenCapitalCount: number;
  frozenCapitalValue: number;
  productsNeedingAttention: number;
}

export interface ProductInventoryIntelligence {
  productId: string;
  sku: string;
  name: string;
  stockQty: number;
  stockValue: number;
  dailyConsumptionRate: number;
  coverageDays: number | null;
  velocityCategory: 'fast' | 'balanced' | 'slow' | 'stagnant';
  velocityLabel: string;
  isNearDepletion: boolean;
  isFrozenCapital: boolean;
  isFastMoving: boolean;
  isSlowMoving: boolean;
  daysSinceLastSale: number | null;
  frozenCapitalValue: number;
  recommendations: string[];
}

// Insights Engine Types

export interface InsightEvidence {
  [key: string]: number | string | null | undefined;
}

export interface InsightItem {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  description: string;
  metric: number | null;
  reason: string;
  recommendation: string;
  productId?: string | null;

  // Confidence Scoring
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low';
  evidence: InsightEvidence;
  dataQualityNotes: string[];
}

export interface InsightsReport {
  insights: InsightItem[];
  summary: {
    criticalCount: number;
    warningCount: number;
    infoCount: number;
    totalScore: number;
    averageConfidenceScore?: number;
  };
}

export interface FeasibilityOption {
  id: string;
  name: string;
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
  topProducts: TopProductReportRow[];
  lowStock: LowStockReportRow[];
}

export type ReportDrilldownMetric = 'sales' | 'net_sales' | 'inventory' | 'differences' | 'expenses';

export interface ReportDrilldownRow {
  id?: string;
  type: string;
  title: string;
  amount?: number;
  subtitle?: string;
  date?: string;
  referenceId?: string;
  details?: string;
}

export interface ReportDrilldownPayload {
  metricKey: ReportDrilldownMetric;
  title: string;
  summary: string;
  total: number;
  rows: ReportDrilldownRow[];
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
  salesTotal: number;
  returnsTotal: number;
  grossSales: number;
  expensesTotal: number;
  commissionsTotal: number;
  purchasesTotal: number;
  supplierReturnsTotal: number;
  inventoryCostEstimate: number;
  cogsTotal: number;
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
  profitabilityByProduct: ProductProfitabilityRow[];
  productCatalogSummary: ProductCatalogSummary;
  noSalesProducts: Array<ProductProfitabilityRow>;
  topSellingProducts: Array<ProductProfitabilityRow>;
  highestProfitProducts: Array<ProductProfitabilityRow>;
  lowestMarginProducts: Array<ProductProfitabilityRow>;
  lossMakingProducts: Array<ProductProfitabilityRow>;
  stagnantProducts: Array<ProductProfitabilityRow>;
  productFeasibility: ProductFeasibilityRow[];
  businessFeasibility: BusinessFeasibilitySummary;
  feasibilityInsights: FeasibilityInsight[];
  feasibilityProjectBasics: FeasibilityProjectBasics;
  feasibilityStartupCosts: FeasibilityStartupCostsSummary;
  feasibilityMonthlyCosts: FeasibilityMonthlyCostsSummary;
  feasibilityRevenueProjection: FeasibilityRevenueProjection;
  feasibilityBreakEven: FeasibilityBreakEvenSummary;
  feasibilityProfitLoss: FeasibilityProfitLossSummary;
  feasibilityCapitalRecovery: FeasibilityCapitalRecoverySummary;
  feasibilityProjectAssessment: FeasibilityProjectAssessment;
  availableBranches: FeasibilityOption[];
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
  primaryLocationCode?: string | null;
  primaryLocationName?: string | null;
  productLocationCodes?: string | null;
  unassignedStock?: number;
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

// Phase 115I-1: shared import session — links a previewed/approved analysis to its exact files server-side.
// The renderer receives only the session id + analysis + expiry; file paths are never exposed.
export interface ProductImportSessionAnalysis {
  importSessionId: string;
  analysis: ProductImportAnalysis;
  expiresAt: string;
}
export type ProductImportSessionAnalysisResult = { canceled: true } | ProductImportSessionAnalysis;
export type ProductImportSessionExecuteResult = { blocked: true; reason: string } | ProductImportExecutionResult;

// Phase 116B: product image-attach session — links picked image files to products by SKU/barcode. The
// renderer receives only safe mapping metadata (no file paths); execution runs the cached session.
export interface ProductImageAttachMapping {
  mappingId: string;
  fileName: string;
  extension: string;
  size: number;
  sku?: string;
  barcode?: string;
  productName?: string;
  confidence: 'high' | 'medium' | 'low';
  reason: 'sku_match' | 'barcode_match' | 'name_only' | 'product_not_found' | 'max_images_reached' | 'invalid_extension' | 'invalid_size' | 'ambiguous';
  status: 'matched' | 'needs_review' | 'blocked';
}
export interface ProductImageAttachSessionAnalysis {
  imageAttachSessionId: string;
  mappings: ProductImageAttachMapping[];
  expiresAt: string;
}
export type ProductImageAttachSessionAnalysisResult = { canceled: true } | ProductImageAttachSessionAnalysis;
export type ProductImageAttachSessionExecuteResult =
  | { blocked: true; reason: string }
  | { attached: number; skipped: Array<{ mappingId: string; reason: string }>; blocked: number; errors: Array<{ mappingId: string; message: string }> };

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
  state?: string;
  allowNegative?: number;
  maxTransactionAmount?: number;
  requireApprovalAbove?: number;
  currency?: string;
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
  publicTrackingCode?: string;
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
  publicTrackingCode?: string;
}

export interface SalesStaffRow {
  id: string;
  name: string;
  phone?: string | null;
  role: 'sales' | 'cashier' | 'shift_lead' | 'technician' | 'manager' | 'other';
  userId?: string | null;
  username?: string | null;
  baseSalary: number;
  salaryMode?: 'fixed_monthly' | 'days' | 'hours' | 'days_hours';
  workingDaysPerMonth?: number;
  workingHoursPerDay?: number;
  overtimeMultiplier?: number;
  dailyRate?: number;
  hourlyRate?: number;
  commissionSchemeId?: string | null;
  status: 'active' | 'inactive' | 'suspended';
  createdAt: string;
  updatedAt?: string | null;
  activeCashboxId?: string | null;
  activeCashboxName?: string | null;
  activeShiftId?: string | null;
  activeAttendanceOnlyId?: string | null;
  activeAttendanceOnlyStartedAt?: string | null;
  activeAttendanceOnlyIsTest?: number | boolean;
  activeShiftOpenedAt?: string | null;
  activeShiftMinutes?: number;
  activeShiftIsTest?: number | boolean;
  activeShiftMode?: string | null;
  attendanceStatus?: 'ABSENT' | 'ATTENDANCE_OPEN' | 'SHIFT_OPEN' | 'BLOCKED' | 'PENDING_APPROVAL';
  currentAttendanceSessionId?: string | null;
  currentAttendanceMode?: 'none' | 'attendance_only' | 'cashbox_shift' | string;
  staffDisplayName?: string | null;
  sessionLabel?: string | null;
  roleLabel?: string | null;
  salesTotal: number;
  salesCount: number;
  todaySalesTotal?: number;
  todaySalesCount?: number;
  lastSaleAt?: string | null;
}

export interface SalesStaffScheduleSnapshot {
  staffId: string;
  autoQrEnabled: boolean;
  whatsappPhone?: string | null;
  workDays: WorkdayKey[];
  shiftStartTime: string;
  shiftEndTime: string;
  sendQrMinutesBefore: number;
  updatedAt?: string | null;
}

export type StaffPayrollAdjustmentType = 'deduction' | 'fine' | 'bonus' | 'allowance';

export interface StaffReportSummary {
  staff: SalesStaffRow;
  period: { from: string; to: string };
  attendance: { shifts: number; openShifts: number; testShifts?: number; payrollEligibleShifts?: number; workedDays: number; workedDayCredits?: number; fullWorkedDays?: number; expectedDays: number; absenceDays: number; hoursWorked: number; expectedHours: number; overtimeHours: number; missingHours: number; payableRegularHours?: number; issuesCount?: number; criticalIssuesCount?: number };
  attendanceDebug?: {
    period: { from: string; to: string; fromIso: string; toIso: string };
    shiftCount: number;
    openShiftCount: number;
    testShiftCount?: number;
    payrollEligibleShiftCount?: number;
    workedDays: number;
    workedDayCredits: number;
    fullWorkedDays: number;
    expectedDays: number;
    absenceDays: number;
    hoursWorked: number;
    expectedHours: number;
    overtimeHours: number;
    missingHours: number;
    payableRegularHours: number;
    dayBreakdown: Array<{ date: string; minutes: number; hours: number; dayCredit: number; fullDay: boolean }>;
    sessions: Array<{ assignmentId: string; shiftId: string; cashboxId?: string | null; shiftStatus: string; assignedAt?: string | null; releasedAt?: string | null; openedAt?: string | null; closedAt?: string | null; effectiveStart?: string | null; effectiveEnd?: string | null; clippedStart?: string | null; clippedEnd?: string | null; minutes: number; hours: number; isOpen: boolean; ignored: boolean; isTestShift?: boolean; disciplineMode?: string | null; payrollEligible?: boolean; issues: Array<{ severity: 'info' | 'warning' | 'error'; code: string; message: string; shiftId?: string; assignmentId?: string }> }>;
    issues: Array<{ severity: 'info' | 'warning' | 'error'; code: string; message: string; shiftId?: string; assignmentId?: string }>;
    debug: { formulaVersion: string; dayCreditPolicy: string; minMinutesForAnyDay: number; minDayCreditRatio: number; generatedAt: string };
  };
  sales: { count: number; total: number; averageTicket: number; lastSaleAt?: string | null };
  payroll: { baseSalary: number; salaryMode: 'fixed_monthly' | 'days' | 'hours' | 'days_hours'; workingDaysPerMonth: number; workingHoursPerDay: number; dailyRate: number; hourlyRate: number; earnedByDays: number; earnedByHours: number; overtimeAmount: number; additions: number; deductions: number; attendancePenalty: number; grossAttendanceAmount: number; netEstimated: number };
  adjustments: Array<{ id: string; type: StaffPayrollAdjustmentType; amount: number; reason: string; effectiveDate: string; createdAt: string }>;
}


export type StaffIntelligenceSeverity = 'info' | 'low' | 'medium' | 'high' | 'critical';
export type StaffIntelligenceEnforcement = 'alert' | 'approval_required' | 'block';
export type StaffIntelligenceActionStatus = 'active' | 'approved' | 'rejected' | 'resolved' | 'auto_resolved';

export interface StaffIntelligenceDecision {
  ruleKey: string;
  title: string;
  description: string;
  severity: StaffIntelligenceSeverity;
  enforcementLevel: StaffIntelligenceEnforcement;
  recommendation: string;
  payload?: Record<string, unknown>;
}

export interface StaffIntelligenceSnapshot {
  id: string;
  staffId: string;
  staffName?: string | null;
  periodStart: string;
  periodEnd: string;
  totalSales: number;
  totalHours: number;
  salaryCost: number;
  performanceScore: number;
  efficiencyScore: number;
  riskScore: number;
  flags: string[];
  insights: string[];
  decisions: StaffIntelligenceDecision[];
  formulaVersion: string;
  createdAt: string;
}

export interface StaffIntelligenceActionRow {
  id: string;
  staffId?: string | null;
  staffName?: string | null;
  ruleKey: string;
  title: string;
  description: string;
  severity: StaffIntelligenceSeverity;
  enforcementLevel: StaffIntelligenceEnforcement;
  status: StaffIntelligenceActionStatus;
  periodStart?: string | null;
  periodEnd?: string | null;
  decision?: StaffIntelligenceDecision | null;
  createdAt: string;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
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
  labelAr?: string;
  descriptionAr?: string;
  category?: string;
  risk?: 'low' | 'medium' | 'high' | 'critical' | string;
}

export interface AdminRolePermissionLink {
  roleId: string;
  permissionId: string;
}

export interface AdminRoleEffectivePermissions {
  roleId: string;
  roleCode: string;
  directPermissionCodes: string[];
  effectivePermissionCodes: string[];
}

export interface AdminPermissionMatrix {
  roles: AdminRoleRow[];
  permissions: AdminPermissionRow[];
  rolePermissions: AdminRolePermissionLink[];
  effectiveByRole?: AdminRoleEffectivePermissions[];
}

export type DevAssistantTaskType = 'audit' | 'bug_fix' | 'patch_proposal' | 'migration' | 'refactor' | 'validation';
export type DevAssistantMode = 'audit' | 'proposal' | 'implementation';
export type DevAssistantScope = 'exact_files' | 'smart_discovery' | 'mixed';
export type DevAssistantTaskCategory = 'audit' | 'bug_fix' | 'implementation' | 'refactor' | 'validation' | 'dangerous_blocked';
export type DevAssistantDiscoveryDomain = 'ui' | 'server' | 'electron' | 'shared' | 'scripts' | 'db' | 'docs' | 'root' | 'other';
export type DevAssistantSelectionSource = 'exact_path' | 'filename_exact' | 'manual_pin' | 'smart_discovery' | 'dependency_clue' | 'keyword_match';
export type DevAssistantBuildTarget = 'server' | 'ui' | 'electron';
export type DevAssistantBuildState = 'not_run' | 'passed' | 'failed';
export type DevAssistantGitState = 'not_checked' | 'clean' | 'dirty' | 'staged' | 'error';

export type DevAssistantSafetySummary = {
  fileWritesAllowed: boolean;
  migrationsAllowed: boolean;
  commandsAllowed: boolean;
};

export type DevAssistantSelectedFile = {
  path: string;
  reason: string;
  priority: number;
  source: DevAssistantSelectionSource;
  domain: DevAssistantDiscoveryDomain;
};

export type DevAssistantSkippedFile = {
  path: string;
  reason: string;
  domain: DevAssistantDiscoveryDomain;
};

export interface DevAssistantTaskClassification {
  category: DevAssistantTaskCategory;
  label: string;
  blocked: boolean;
  reason: string;
  recommendedMode: DevAssistantMode;
  risks: string[];
}

export interface DevAssistantRootStatus {
  savedRoot: string;
  detectedRoot: string;
  effectiveRoot: string;
  isSavedRootValid: boolean;
  isUsingDetectedRoot: boolean;
  packageJsonExists: boolean;
  message: string;
}

export interface DevAssistantBuildStatus {
  target: DevAssistantBuildTarget;
  state: DevAssistantBuildState;
  command: string;
  summary: string;
  exitCode?: number | null;
  output?: string;
  ranAt?: string;
}

export interface DevAssistantGitStatus {
  state: DevAssistantGitState;
  summary: string;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  branch?: string;
  output?: string;
  checkedAt?: string;
}

export interface DevAssistantToolAvailability {
  generatedAt: string;
  environment: {
    node: { available: boolean; version?: string };
    npm: { available: boolean; version?: string };
    git: { available: boolean; version?: string };
  };
  project: { rootValid: boolean; rootPath?: string; packageJsonPresent: boolean };
  scripts: string[];
  openai: { configured: boolean; model?: string; baseUrl?: string };
}

export interface DevAssistantValidationStatus {
  projectRoot: string;
  rootStatus: DevAssistantRootStatus;
  builds: Record<DevAssistantBuildTarget, DevAssistantBuildStatus>;
  git: DevAssistantGitStatus;
  generatedAt: string;
}

export interface DevAssistantProjectSummary {
  projectName: string;
  rootPath: string;
  gitState: DevAssistantGitState;
  servicesCount: number;
  uiModulesCount: number;
  migrationsCount: number;
  packageScriptsCount: number;
  currentSafetyMode: string;
  currentModel: string;
  currentScope: DevAssistantScope;
  detectedRisks: string[];
}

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
  forceExactFilesOnly: boolean;
}

export interface DevAssistantProjectOverview {
  projectRoot: string;
  rootStatus: DevAssistantRootStatus;
  summary: DevAssistantProjectSummary;
  packageName: string;
  scripts: string[];
  moduleFiles: string[];
  migrationFiles: string[];
  docsFiles: string[];
  servicesCount: number;
  uiModulesCount: number;
  migrationsCount: number;
  packageScriptsCount: number;
  detectedRisks: string[];
  notes: string[];
}

export interface DevAssistantOverview extends DevAssistantProjectOverview {
  config: DeveloperAssistantConfig;
}

export interface DevAssistantDiscoveryCandidate {
  path: string;
  domain: DevAssistantDiscoveryDomain;
  source: DevAssistantSelectionSource;
  score: number;
  reasons: string[];
  matchedTerms: string[];
  preview: string;
  alreadySelected: boolean;
}

export interface DevAssistantDiscoveryGroup {
  domain: DevAssistantDiscoveryDomain;
  label: string;
  candidates: DevAssistantDiscoveryCandidate[];
}

export interface DevAssistantDiscoveryResult {
  mode: DevAssistantMode;
  scope: DevAssistantScope;
  taskClassification: DevAssistantTaskClassification;
  summary: string;
  normalizedTerms: string[];
  candidates: DevAssistantDiscoveryCandidate[];
  groupedCandidates: DevAssistantDiscoveryGroup[];
  recommendedSelection: string[];
  selectedFiles: DevAssistantSelectedFile[];
  skippedFiles: DevAssistantSkippedFile[];
  confidence: number;
  warnings: string[];
  maxSelectableFiles: number;
  excludedPatterns: string[];
  forceExactFilesOnly: boolean;
}

export interface DevAssistantFileOutput {
  path: string;
  action: 'create' | 'update' | 'delete' | 'note';
  content: string;
}

export interface DevAssistantResult {
  mode: DevAssistantMode;
  scope: DevAssistantScope;
  taskClassification: DevAssistantTaskClassification;
  summary: string;
  currentState: string[];
  gaps: string[];
  problem: string[];
  probableCause: string[];
  proposedPlan: string[];
  manualInterventionRequired: boolean;
  manualInterventionReason: string;
  selectedPhase: string;
  result: string;
  nextStep: string;
  filesToUpdate: string[];
  selectedFilesDetails: DevAssistantSelectedFile[];
  skippedFiles: DevAssistantSkippedFile[];
  safety: DevAssistantSafetySummary;
  warnings: string[];
  implementation: DevAssistantFileOutput[];
  verificationSteps: string[];
  risks: string[];
  meta: {
    taskType: DevAssistantTaskType;
    mode: DevAssistantMode;
    scope: DevAssistantScope;
    projectRoot: string;
    selectedFiles: string[];
    usedModel: string;
    usedSafeMode: boolean;
    promptChars: number;
  };
  rawText?: string;
}

export type ManualExecutionHandoffStatus = 'prepared' | 'opened' | 'completed_manually' | 'cancelled' | 'expired';

export interface HandoffReviewContext {
  handoffId: string;
  handoffType: string;
  targetModule: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ManualExecutionHandoffStatus;
  planId: string | null;
  draftId: string | null;
  approvalRequestId: string | null;
}

export interface ManualExecutionHandoffRecord {
  id: string;
  mappingId: string;
  approvalRequestId: string;
  draftId: string | null;
  planId: string | null;
  handoffType: string;
  targetModule: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ManualExecutionHandoffStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface ManualExecutionHandoffEventRecord {
  id: string;
  handoffId: string;
  eventType: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ManualExecutionHandoffDetails {
  handoff: ManualExecutionHandoffRecord;
  events: ManualExecutionHandoffEventRecord[];
}

export interface ManualExecutionHandoffFilters {
  status?: ManualExecutionHandoffStatus | null;
  targetModule?: string | null;
  mappingId?: string | null;
  draftId?: string | null;
  approvalRequestId?: string | null;
  limit?: number;
  offset?: number;
}

export interface ProductForecastRecord {
  productId: string;
  productName: string | null;
  stockQty: number;
  avgDailyQty30d: number;
  forecastQty7d: number;
  forecastQty14d: number;
  forecastQty30d: number;
  daysToStockout: number | null;
  reorderRecommendedAt: string | null;
  reorderQtySuggested: number;
  deadStockProbability: number;
  stockoutProbability: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface CustomerForecastRecord {
  customerId: string;
  customerName: string | null;
  segment: string | null;
  lastSaleAt: string | null;
  churnRisk: number;
  expectedNextPurchaseAt: string | null;
  expectedSpend30d: number;
  customerHealthScore: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface SupplierForecastRecord {
  supplierId: string;
  supplierName: string | null;
  riskLevel: string | null;
  dependencyScore: number;
  purchaseRecommendationScore: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface StaffForecastRecord {
  staffId: string;
  staffName: string | null;
  sales30d: number;
  performanceTrend: string | null;
  targetProbability: number;
  commissionForecast: number | null;
  performanceRisk: number;
  forecastConfidence: number;
  forecastReason: string | null;
  updatedAt: string;
}

export interface BusinessForecastSummary {
  updatedAt: string | null;
  productForecastCount: number;
  customerForecastCount: number;
  supplierForecastCount: number;
  staffForecastCount: number;
  stockoutLikelyCount: number;
  deadStockHighCount: number;
  customerChurnHighCount: number;
  supplierRecommendedCount: number;
  staffRiskCount: number;
  topStockout: ProductForecastRecord[];
  topDeadStock: ProductForecastRecord[];
  topCustomerChurn: CustomerForecastRecord[];
  topSuppliers: SupplierForecastRecord[];
  topStaffRisk: StaffForecastRecord[];
}

export interface BusinessForecastRebuildResult {
  productForecasts: number;
  customerForecasts: number;
  supplierForecasts: number;
  staffForecasts: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export type BusinessRecommendationPriority = 'critical' | 'high' | 'medium' | 'low';
export type BusinessRecommendationStatus = 'active' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface BusinessRecommendationRecord {
  id: string;
  recommendationType: string;
  module: string;
  title: string;
  summary: string;
  entityType: string | null;
  entityId: string | null;
  priority: BusinessRecommendationPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  estimatedValue: number | null;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  sourceMemory: Record<string, unknown>;
  sourceForecast: Record<string, unknown>;
  status: BusinessRecommendationStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessRecommendationSummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highImpactCount: number;
  highUrgencyCount: number;
  estimatedValueTotal: number;
  restockCount: number;
  deadStockCount: number;
  customerCount: number;
  supplierCount: number;
  staffCount: number;
  marketingCount: number;
  topRecommendations: BusinessRecommendationRecord[];
}

export interface BusinessRecommendationRebuildResult {
  inventoryRecommendations: number;
  purchasingRecommendations: number;
  customerRecommendations: number;
  supplierRecommendations: number;
  staffRecommendations: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export type BusinessAnomalySeverity = 'critical' | 'high' | 'medium' | 'low';
export type BusinessAnomalyStatus = 'active' | 'acknowledged' | 'resolved' | 'dismissed' | 'expired';

export interface BusinessAnomalyRecord {
  id: string;
  anomalyType: string;
  module: string;
  severity: BusinessAnomalySeverity;
  entityType: string | null;
  entityId: string | null;
  title: string;
  summary: string;
  baselineValue: number | null;
  currentValue: number | null;
  deltaPercent: number | null;
  confidenceScore: number;
  explanation: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  sourceMemory: Record<string, unknown>;
  sourceForecast: Record<string, unknown>;
  sourceRecommendation: Record<string, unknown>;
  status: BusinessAnomalyStatus;
  firstDetectedAt: string;
  lastDetectedAt: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessAnomalySummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  newCount: number;
  inventoryCount: number;
  salesCount: number;
  customerCount: number;
  supplierCount: number;
  staffCount: number;
  latestDetectedAt: string | null;
  topAnomalies: BusinessAnomalyRecord[];
}

export interface BusinessAnomalyRebuildResult {
  inventoryAnomalies: number;
  salesAnomalies: number;
  customerAnomalies: number;
  supplierAnomalies: number;
  staffAnomalies: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface CompanyBrainPriority {
  rank: number;
  title: string;
  summary: string;
  module: string;
  severity: string;
  sourceType: string;
  sourceId: string | null;
}

export interface CompanyBrainOpportunity {
  rank: number;
  title: string;
  summary: string;
  module: string;
  priority: string;
  sourceType: string;
  sourceId: string | null;
}

export interface CompanyDepartmentScores {
  overall: number;
  inventory: number;
  sales: number;
  customer: number;
  supplier: number;
  staff: number;
  operationsRisk: number;
}

export interface CompanyBrainSnapshotRecord {
  id: string;
  overallHealthScore: number;
  inventoryHealthScore: number;
  salesHealthScore: number;
  customerHealthScore: number;
  supplierHealthScore: number;
  staffHealthScore: number;
  operationsRiskScore: number;
  criticalIssuesCount: number;
  highIssuesCount: number;
  recommendationsCount: number;
  anomalyCount: number;
  summary: Record<string, unknown>;
  topPriorities: CompanyBrainPriority[];
  topOpportunities: CompanyBrainOpportunity[];
  createdAt: string;
}

export interface CompanyBrainRebuildResult {
  snapshotId: string;
  snapshotAt: string;
  overallHealthScore: number;
  operationsRiskScore: number;
  criticalIssuesCount: number;
  highIssuesCount: number;
  recommendationsCount: number;
  anomalyCount: number;
}

export interface CompanyBrainHealth {
  statusLabel: string;
  departmentScores: CompanyDepartmentScores;
  overallScore: number;
  operationsRiskScore: number;
  criticalIssuesCount: number;
  highIssuesCount: number;
  recommendationsCount: number;
  anomalyCount: number;
  latestSnapshotAt: string | null;
}

export interface CompanyExecutiveSummary {
  statusLabel: string;
  overallScore: number;
  departmentScores: CompanyDepartmentScores;
  risks: CompanyBrainPriority[];
  opportunities: CompanyBrainOpportunity[];
  priorityActions: CompanyBrainPriority[];
  text: string;
}

export type BusinessAlertSeverity = 'critical' | 'high' | 'medium' | 'low';
export type BusinessAlertStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';

export interface BusinessAlertRecord {
  id: string;
  alertType: string;
  module: string;
  severity: BusinessAlertSeverity;
  title: string;
  summary: string;
  sourceType: string;
  sourceId: string | null;
  entityType: string | null;
  entityId: string | null;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: BusinessAlertStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessAlertSummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  acknowledgedCount: number;
  dismissedCount: number;
  resolvedCount: number;
  inventoryCount: number;
  latestAlertAt: string | null;
  topAlerts: BusinessAlertRecord[];
}

export interface BusinessAlertRebuildResult {
  companyBrainAlerts: number;
  anomalyAlerts: number;
  recommendationAlerts: number;
  forecastAlerts: number;
  runtimeAlerts: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export type BusinessAlertGroupStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';

export interface BusinessAlertGroupRecord {
  id: string;
  groupKey: string;
  groupType: string;
  module: string;
  severity: BusinessAlertSeverity;
  title: string;
  summary: string;
  alertCount: number;
  criticalCount: number;
  highCount: number;
  priorityScore: number;
  urgencyScore: number;
  impactScore: number;
  confidenceScore: number;
  representativeAlertId: string | null;
  recommendedAction: Record<string, unknown>;
  status: BusinessAlertGroupStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface HiddenNoiseAlertRecord extends BusinessAlertRecord {
  groupId: string;
  groupKey: string;
  groupTitle: string;
  groupPriorityScore: number;
  individualPriorityScore: number;
}

export interface BusinessAlertPrioritySummary {
  updatedAt: string | null;
  totalActiveAlerts: number;
  activeGroupsCount: number;
  groupedAlertsCount: number;
  hiddenNoiseCount: number;
  criticalGroupsCount: number;
  highGroupsCount: number;
  topGroups: BusinessAlertGroupRecord[];
}

export interface BusinessAlertPriorityRebuildResult {
  totalActiveAlerts: number;
  groupsCount: number;
  groupedAlertsCount: number;
  hiddenNoiseCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export type BusinessRootCauseSeverity = 'critical' | 'high' | 'medium' | 'low';
export type BusinessRootCauseStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';

export interface BusinessRootCauseRecord {
  id: string;
  rootCauseType: string;
  module: string;
  severity: BusinessRootCauseSeverity;
  title: string;
  summary: string;
  primaryCause: string;
  contributingFactors: string[];
  evidence: Record<string, unknown>;
  impact: Record<string, unknown>;
  confidenceScore: number;
  recommendedAction: Record<string, unknown>;
  sourceAlertGroupId: string | null;
  sourceAnomalyId: string | null;
  sourceRecommendationId: string | null;
  status: BusinessRootCauseStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessRootCauseSummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  inventoryCount: number;
  salesCount: number;
  supplierCount: number;
  customerCount: number;
  staffCount: number;
  companyCount: number;
  topRootCauses: BusinessRootCauseRecord[];
}

export interface BusinessRootCauseRebuildResult {
  causesCreatedOrUpdated: number;
  activeCount: number;
  criticalCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export type BusinessDecisionStatus = 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface BusinessDecisionOptionRecord {
  id: string;
  decisionId: string;
  optionName: string;
  optionType: string;
  summary: string;
  pros: string[];
  cons: string[];
  riskScore: number;
  impactScore: number;
  confidenceScore: number;
  estimatedValue: number | null;
  recommended: boolean;
  rankOrder: number;
  createdAt: string;
}

export interface BusinessDecisionRecord {
  id: string;
  decisionType: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  title: string;
  problemSummary: string;
  recommendedOptionId: string | null;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  estimatedValue: number | null;
  decisionReason: Record<string, unknown>;
  sourceRootCauseId: string | null;
  sourceRecommendationId: string | null;
  sourceAlertGroupId: string | null;
  status: BusinessDecisionStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessDecisionDetails extends BusinessDecisionRecord {
  options: BusinessDecisionOptionRecord[];
}

export interface BusinessDecisionSummary {
  updatedAt: string | null;
  totalCount: number;
  recommendedCount: number;
  reviewedCount: number;
  dismissedCount: number;
  convertedToPlanCount: number;
  inventoryCount: number;
  supplierCount: number;
  customerCount: number;
  staffCount: number;
  companyCount: number;
  topDecisions: BusinessDecisionDetails[];
}

export interface BusinessDecisionRebuildResult {
  decisionsCreatedOrUpdated: number;
  optionsCreated: number;
  recommendedCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export type BusinessGraphEntityType =
  | 'product'
  | 'supplier'
  | 'customer'
  | 'staff'
  | 'forecast'
  | 'recommendation'
  | 'anomaly'
  | 'alert'
  | 'alert_group'
  | 'root_cause'
  | 'decision'
  | 'assistant_plan';

export interface BusinessGraphEntityRecord {
  id: string;
  entityType: BusinessGraphEntityType;
  entityId: string;
  title: string;
  summary: string;
  module: string;
  riskLevel: string | null;
  score: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessGraphRelationshipRecord {
  id: string;
  sourceEntityGraphId: string;
  targetEntityGraphId: string;
  relationshipType: string;
  strengthScore: number;
  confidenceScore: number;
  explanation: string;
  evidence: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  source?: BusinessGraphEntityRecord;
  target?: BusinessGraphEntityRecord;
}

export interface BusinessGraphConnectedEntity extends BusinessGraphEntityRecord {
  connectionCount: number;
  outgoingCount: number;
  incomingCount: number;
}

export interface BusinessGraphChain {
  chainId: string;
  chainType: 'risk' | 'decision';
  score: number;
  summary: string;
  entities: BusinessGraphEntityRecord[];
  relationships: BusinessGraphRelationshipRecord[];
}

export interface BusinessGraphSubgraph {
  center: BusinessGraphEntityRecord | null;
  entities: BusinessGraphEntityRecord[];
  relationships: BusinessGraphRelationshipRecord[];
}

export interface BusinessGraphSummary {
  updatedAt: string | null;
  entitiesCount: number;
  relationshipsCount: number;
  entityCounts: Record<string, number>;
  relationshipCounts: Record<string, number>;
  graphHealth: {
    connectedEntities: number;
    isolatedEntities: number;
    averageRelationshipsPerEntity: number;
  };
  topConnectedEntities: BusinessGraphConnectedEntity[];
  topRiskChains: BusinessGraphChain[];
  topDecisionChains: BusinessGraphChain[];
}

export interface BusinessGraphRebuildResult {
  entitiesCreated: number;
  relationshipsCreated: number;
  entitiesCount: number;
  relationshipsCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface ExecutiveCopilotNextAction {
  actionTitle: string;
  reason: string;
  risk: string;
  confidence: number;
  sourceDecisionId: string | null;
  sourceRootCauseId: string | null;
  sourceAlertGroupId: string | null;
  allowedNextStep: string;
  safetyNote: string;
}

export interface ExecutiveCopilotSummary {
  briefId: string | null;
  title: string;
  summary: string;
  overallHealthScore: number;
  companyStatus: string;
  topRisk: Record<string, unknown> | null;
  topDecision: Record<string, unknown> | null;
  nextBestAction: ExecutiveCopilotNextAction;
  supportingChain: Record<string, unknown> | null;
  confidenceScore: number;
  createdAt: string | null;
  text: string;
  safetyNote: string;
}

export interface ExecutiveCopilotDailyBrief extends ExecutiveCopilotSummary {
  attentionItems: string[];
  metrics: Record<string, unknown>;
}

export interface ExecutiveCopilotDecisionExplanation {
  decisionId: string;
  decisionSummary: string;
  recommendedOption: Record<string, unknown> | null;
  alternatives: Array<Record<string, unknown>>;
  sourceRootCause: Record<string, unknown> | null;
  sourceRecommendation: Record<string, unknown> | null;
  graphChain: Record<string, unknown> | null;
  whyChosen: string;
  safetyNote: string;
  text: string;
}

export interface ExecutiveCopilotStatus {
  latestBriefAt: string | null;
  briefsCount: number;
  snapshotsCount: number;
  eventsCount: number;
  hasCompanyBrain: boolean;
  hasDecisions: boolean;
  hasKnowledgeGraph: boolean;
  dataStatus: string;
}

export interface ExecutiveCopilotRebuildResult {
  briefId: string;
  snapshotId: string | null;
  overallHealthScore: number;
  confidenceScore: number;
  createdAt: string;
}

export type ExecutiveFinalStatus = 'critical' | 'warning' | 'stable';

export interface ExecutiveFinalItem {
  id: string | null;
  title: string;
  summary: string;
  source: string;
  severity?: string | null;
  priority?: string | null;
  module?: string | null;
  score: number;
  confidence: number;
}

export interface ExecutiveFinalAction {
  title: string;
  reason: string;
  source: string;
  confidence: number;
  allowedNextStep: 'convert_to_plan_only';
  safetyNote: string;
}

export interface ExecutiveFinalDataQuality {
  customerCount: number | null;
  marketingDataQuality: number | null;
  forecastConfidence: number | null;
  missingSourceWarnings: string[];
  warning: string | null;
}

export interface ExecutiveFinalDashboard {
  id: string | null;
  overallStatus: ExecutiveFinalStatus;
  companyScore: number;
  executiveSummary: string;
  nextBestAction: ExecutiveFinalAction;
  topRisks: ExecutiveFinalItem[];
  topOpportunities: ExecutiveFinalItem[];
  topDecision: ExecutiveFinalItem | null;
  topAlertGroup: ExecutiveFinalItem | null;
  workforceSummary: Record<string, unknown>;
  customerSummary: Record<string, unknown>;
  marketingSummary: Record<string, unknown>;
  dataQuality: ExecutiveFinalDataQuality;
  confidenceScore: number;
  createdAt: string | null;
  safetyNote: string;
}

export interface ExecutiveFinalDailyBrief {
  dashboard: ExecutiveFinalDashboard;
  attentionItems: string[];
  text: string;
  safetyNote: string;
}

export interface ExecutiveFinalRebuildResult {
  snapshotId: string;
  eventId: string | null;
  overallStatus: ExecutiveFinalStatus;
  companyScore: number;
  confidenceScore: number;
  createdAt: string;
  dashboard: ExecutiveFinalDashboard;
}

export type AiRequestStatus = 'pending' | 'completed' | 'failed' | 'blocked' | 'degraded';
export type AiSafetyStatus = 'allowed' | 'blocked' | 'redacted' | 'degraded';
export type AiModelConnectionStatus = 'online' | 'offline' | 'degraded' | 'unknown';

export interface AiStatusSummary {
  provider: 'ollama';
  enabled: boolean;
  baseUrl: string;
  model: string;
  status: AiModelConnectionStatus;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  details: Record<string, unknown>;
  requestsToday: number;
  failuresToday: number;
}

export interface AiGenerateResult {
  provider: 'ollama';
  requestId: string | null;
  purpose: string;
  model: string;
  status: AiRequestStatus;
  safetyStatus: AiSafetyStatus;
  responseText: string;
  degraded: boolean;
  durationMs: number | null;
  errorMessage: string | null;
  contextSummary: Record<string, unknown> | null;
}

// Local STT contract types (design-only, Phase 45). No active bridge method yet.
// Constraints encoded by intent: local STT only (whisper.cpp), no cloud, no upload,
// no auto-execution, and the transcript MUST be previewed/edited before any assistant analysis.
export type SttLanguageHint = 'ar' | 'en' | 'auto';

export type SttSource = 'assistant_voice_buffer';

export type SttEngine = 'whisper_cpp_local';

export type SttErrorCode =
  | 'STT_ENGINE_MISSING'
  | 'STT_MODEL_MISSING'
  | 'STT_UNSUPPORTED_MIME'
  | 'STT_AUDIO_TOO_LARGE'
  | 'STT_AUDIO_TOO_LONG'
  | 'STT_TIMEOUT'
  | 'STT_PROCESS_FAILED'
  | 'STT_EMPTY_AUDIO'
  | 'STT_EMPTY_TRANSCRIPT'
  | 'STT_PERMISSION_DENIED'
  | 'STT_CANCELLED';

// Future request for local-only transcription. audioBytes stay in-memory; never uploaded.
export interface SttTranscribeRequest {
  audioBytes: ArrayBuffer | Uint8Array;
  mimeType: string;
  durationMs: number;
  sizeBytes: number;
  languageHint?: SttLanguageHint;
  source: SttSource;
  requestId: string;
  createdAt: string;
}

// Future result: plain transcript text only. No audio, no auto-send, preview-before-use.
export interface SttTranscribeResult {
  ok: boolean;
  transcript?: string;
  language?: string;
  durationMs?: number;
  engine?: SttEngine;
  confidence?: number | null;
  errorCode?: SttErrorCode;
  errorMessage?: string;
}

// Guard limits enforced by the future local engine; no persistence, no cloud, no upload.
export interface SttTranscribeLimits {
  maxDurationMs: number;
  maxSizeBytes: number;
  timeoutMs: number;
  allowedMimeTypes: string[];
}

export type WorkforcePriority = 'critical' | 'high' | 'medium' | 'low';
export type WorkforceRiskLabel = 'high' | 'medium' | 'low' | 'unknown';

export interface WorkforceEmployeeMemoryRecord {
  employeeId: string;
  employeeName: string;
  role: string | null;
  sales30d: number;
  invoices30d: number;
  avgInvoiceValue: number;
  returns30d: number;
  attendanceDays30d: number | null;
  absenceDays30d: number | null;
  lateDays30d: number | null;
  targetAmount: number | null;
  targetAchievementPercent: number | null;
  commissionEstimate: number | null;
  salaryBase: number | null;
  advances30d: number | null;
  deductions30d: number | null;
  cashVariance30d: number | null;
  performanceScore: number;
  attendanceScore: number;
  trustScore: number;
  growthScore: number;
  riskScore: number;
  updatedAt: string;
}

export interface WorkforceForecastRecord {
  employeeId: string;
  employeeName: string;
  targetProbability: WorkforceRiskLabel;
  performanceDropRisk: WorkforceRiskLabel;
  absenceRisk: WorkforceRiskLabel;
  burnoutRisk: WorkforceRiskLabel;
  commissionForecast: number | null;
  payrollRisk: WorkforceRiskLabel;
  forecastConfidence: number;
  forecastReason: string;
  updatedAt: string;
}

export interface WorkforceRecommendationRecord {
  id: string;
  employeeId: string;
  recommendationType: string;
  title: string;
  summary: string;
  priority: WorkforcePriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  status: 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface WorkforceAlertRecord {
  id: string;
  employeeId: string;
  alertType: string;
  severity: WorkforcePriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface WorkforceDecisionRecord {
  id: string;
  employeeId: string | null;
  decisionType: string;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  status: 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface WorkforceSummary {
  updatedAt: string | null;
  employeeCount: number;
  topPerformer: WorkforceEmployeeMemoryRecord | null;
  lowPerformer: WorkforceEmployeeMemoryRecord | null;
  attendanceRiskCount: number;
  payrollRiskCount: number;
  activeAlertsCount: number;
  activeRecommendationsCount: number;
  recommendedDecisionsCount: number;
  topDecisions: WorkforceDecisionRecord[];
  safetyNote: string;
}

export interface WorkforceRebuildResult {
  memoryRows: number;
  forecastRows: number;
  recommendationRows: number;
  alertRows: number;
  decisionRows: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface WorkforceListFilters {
  status?: string | null;
  type?: string | null;
  priority?: string | null;
  employeeId?: string | null;
  limit?: number;
  offset?: number;
}

export interface WorkforceDecisionToPlanResult {
  decision: WorkforceDecisionRecord;
  plan: Record<string, unknown>;
}

export type CustomerPriority = 'critical' | 'high' | 'medium' | 'low';

export interface CustomerMemoryRecord {
  customerId: string;
  customerName: string;
  totalSales: number;
  invoicesCount: number;
  avgInvoiceValue: number;
  lastPurchaseAt: string | null;
  daysSinceLastPurchase: number | null;
  sales30d: number;
  sales90d: number;
  lifetimeValue: number;
  loyaltyScore: number;
  vipScore: number;
  churnScore: number;
  growthScore: number;
  riskScore: number;
  updatedAt: string;
}

export interface CustomerIntelligenceForecastRecord {
  customerId: string;
  purchaseProbability: number;
  churnProbability: number;
  reactivationProbability: number;
  expectedValueNext30d: number;
  forecastConfidence: number;
  forecastReason: string;
  updatedAt: string;
}

export interface CustomerRecommendationRecord {
  id: string;
  customerId: string;
  recommendationType: string;
  title: string;
  summary: string;
  priority: CustomerPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  status: 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface CustomerAlertRecord {
  id: string;
  customerId: string;
  alertType: string;
  severity: CustomerPriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDecisionRecord {
  id: string;
  customerId: string;
  decisionType: string;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  status: 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface CustomerSummary {
  updatedAt: string | null;
  customerCount: number;
  topCustomer: CustomerMemoryRecord | null;
  vipCustomersCount: number;
  churnRiskCount: number;
  reactivationCandidateCount: number;
  activeRecommendationsCount: number;
  activeAlertsCount: number;
  recommendedDecisionsCount: number;
  topDecisions: CustomerDecisionRecord[];
  safetyNote: string;
}

export interface CustomerRebuildResult {
  memoryRows: number;
  forecastRows: number;
  recommendationRows: number;
  alertRows: number;
  decisionRows: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface CustomerListFilters {
  status?: string | null;
  type?: string | null;
  priority?: string | null;
  customerId?: string | null;
  limit?: number;
  offset?: number;
}

export interface CustomerDecisionToPlanResult {
  decision: CustomerDecisionRecord;
  plan: Record<string, unknown>;
}

export type MarketingPriority = 'critical' | 'high' | 'medium' | 'low';

export interface MarketingAudienceSegmentRecord {
  id: string;
  segmentKey: string;
  segmentName: string;
  customerCount: number;
  estimatedValue: number;
  avgCustomerValue: number;
  churnRiskAvg: number;
  vipScoreAvg: number;
  loyaltyScoreAvg: number;
  dataQualityScore: number;
  confidenceScore: number;
  summary: Record<string, unknown>;
  updatedAt: string;
}

export interface MarketingOpportunityRecord {
  id: string;
  opportunityType: string;
  segmentKey: string;
  title: string;
  summary: string;
  estimatedReach: number;
  estimatedValue: number;
  expectedConversionRate: number;
  confidenceScore: number;
  priority: MarketingPriority;
  reason: Record<string, unknown>;
  suggestedOffer: Record<string, unknown>;
  status: 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface MarketingRecommendationRecord {
  id: string;
  recommendationType: string;
  segmentKey: string;
  title: string;
  summary: string;
  priority: MarketingPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  status: 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface MarketingAlertRecord {
  id: string;
  alertType: string;
  segmentKey: string | null;
  severity: MarketingPriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface MarketingDecisionRecord {
  id: string;
  decisionType: string;
  segmentKey: string | null;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  status: 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';
  createdAt: string;
  updatedAt: string;
}

export interface MarketingDataQualitySummary {
  customer_count: number;
  customers_with_sales: number;
  active_30d: number;
  active_90d: number;
  dormant_count: number;
  vip_count: number;
  average_confidence: number;
  data_quality_score: number;
  confidence_cap: number;
  warnings: string[];
}

export interface MarketingSummary {
  updatedAt: string | null;
  audienceCount: number;
  audienceSegmentsCount: number;
  bestAudience: MarketingAudienceSegmentRecord | null;
  dormantSegment: MarketingAudienceSegmentRecord | null;
  vipSegment: MarketingAudienceSegmentRecord | null;
  opportunitiesCount: number;
  recommendationsCount: number;
  alertsCount: number;
  decisionsCount: number;
  dataQualitySummary: MarketingDataQualitySummary;
  dataQualityWarning: string | null;
  topOpportunity: MarketingOpportunityRecord | null;
  topDecision: MarketingDecisionRecord | null;
  safetyNote: string;
}

export interface MarketingRebuildResult {
  audienceRows: number;
  opportunityRows: number;
  recommendationRows: number;
  alertRows: number;
  decisionRows: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface MarketingListFilters {
  status?: string | null;
  type?: string | null;
  priority?: string | null;
  severity?: string | null;
  segmentKey?: string | null;
  limit?: number;
  offset?: number;
}

export interface MarketingOpportunityToPlanResult {
  opportunity: MarketingOpportunityRecord;
  plan: Record<string, unknown>;
}

export interface MarketingDecisionToPlanResult {
  decision: MarketingDecisionRecord;
  plan: Record<string, unknown>;
}

// Phase 96: SAFE read-only public view of an invoice for tracking lookup.
// Excludes cost_price, margins, internal ids, customer PII, and ledger details.
export interface InvoiceTrackingView {
  trackingCode: string;
  invoiceNo: string;
  status: string;
  createdAt: string;
  itemCount: number;
  total: number;
  paymentStatus: 'paid' | 'partial' | 'unpaid';
  returned: boolean;
}

// Phase 102: SAFE read-only public view of a repair for tracking lookup.
// Excludes internal repair id, customer_id, customer name/phone (PII), ledger, payment-channel
// details, repair_status_history notes, and any raw cost/margin/profit.
export interface RepairTrackingView {
  trackingCode: string;
  repairNo: string;
  deviceName: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  timeline: Array<{ status: string; at: string }>;
  amountDue?: number;
  paymentStatus?: 'paid' | 'partial' | 'unpaid';
}

// Phase 106/107: a follow-up task row (manual lifecycle). Display + audit only; no financial fields.
export interface FollowupTaskRow {
  id: string;
  taskType: string;
  targetType: string;
  targetId: string | null;
  title: string;
  note: string | null;
  priority: string;
  status: string;
  dueAt: string | null;
  source: string;
  sourceRefId: string | null;
  assignedTo: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string | null;
  completedBy: string | null;
  completedAt: string | null;
}

export interface CreateFollowupTaskInput {
  taskType: string;
  targetType: string;
  targetId?: string | null;
  title: string;
  note?: string | null;
  priority?: string;
  dueAt?: string | null;
  source?: string;
  sourceRefId?: string | null;
  assignedTo?: string | null;
}

export interface ListFollowupTasksFilters {
  status?: string;
  targetType?: string;
  targetId?: string;
  assignedTo?: string;
  priority?: string;
}

// Phase 108: read-only follow-up suggestion (computed from signals; NEVER persisted by itself).
// No financial fields (no totals/cost/margin/profit/ledger/balance).
export interface FollowupSuggestion {
  suggestionId: string;
  taskType: string;
  targetType: string;
  targetId: string | null;
  title: string;
  note: string | null;
  priority: string;
  dueAt: string | null;
  source: string;
  sourceRefId: string | null;
  reason: string;
  confidence?: number;
  alreadyExists?: boolean;
}

export interface SuggestFollowupsOptions {
  overdueRepairDays?: number;
  inactiveCustomerDays?: number;
  limitPerType?: number;
}

// Phase 110: a prepared (draft-only) WhatsApp message for a follow-up task. Returned for review ONLY —
// nothing is queued or sent; manual send happens in WhatsApp Center under whatsapp.manage. No financial
// fields (no cost/margin/profit/ledger/internal id).
export interface FollowupWhatsappDraft {
  taskId: string;
  targetPhone: string | null;
  message: string;
  templateKey?: string | null;
  requiresManualSend: true;
  safetyNote: string;
}

export interface DamanBridge {
  platform: string;
  version: string;
  lookupInvoiceTracking: (code: string) => Promise<QueryResult<InvoiceTrackingView | null>>;
  suggestFollowups: (options?: SuggestFollowupsOptions) => Promise<QueryResult<FollowupSuggestion[]>>;
  prepareFollowupWhatsappDraft: (taskId: string) => Promise<QueryResult<FollowupWhatsappDraft>>;
  listFollowupTasks: (filters?: ListFollowupTasksFilters) => Promise<QueryResult<FollowupTaskRow[]>>;
  getFollowupTask: (id: string) => Promise<QueryResult<FollowupTaskRow | null>>;
  createFollowupTask: (input: CreateFollowupTaskInput) => Promise<QueryResult<FollowupTaskRow>>;
  transitionFollowupTask: (input: { id: string; status: string }) => Promise<QueryResult<FollowupTaskRow>>;
  lookupRepairTracking: (code: string) => Promise<QueryResult<RepairTrackingView | null>>;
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
  getPosContext: () => Promise<QueryResult<PosSessionContext>>;
  getPosBootstrap: () => GenericQuery;
  listProducts: (search?: string) => Promise<QueryResult<ProductListRow[]>>;
  createProductCatalog: (input: ProductCatalogMutateInput) => GenericQuery;
  updateProductCatalog: (input: ProductCatalogMutateInput) => GenericQuery;
  setProductCatalogActive: (input: unknown) => GenericQuery;
  deleteProductCatalog: (input: unknown) => GenericQuery;
  analyzeProductsImportFromDialog: () => Promise<QueryResult<ProductAnalyzeDialogResult>>;
  importProductsFromDialog: (actorUserId: string) => Promise<QueryResult<ProductImportExecutionResult>>;
  analyzeProductsImportSessionFromDialog: () => Promise<QueryResult<ProductImportSessionAnalysisResult>>;
  importProductsFromSession: (importSessionId: string) => Promise<QueryResult<ProductImportSessionExecuteResult>>;
  analyzeProductImageAttachSessionFromDialog: () => Promise<QueryResult<ProductImageAttachSessionAnalysisResult>>;
  executeProductImageAttachSession: (imageAttachSessionId: string, approvedMappingIds: string[]) => Promise<QueryResult<ProductImageAttachSessionExecuteResult>>;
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
  sellServiceMachineForPosPayment: (input: unknown) => GenericQuery;
  createServiceMachineReconciliation: (input: unknown) => GenericQuery;
  approveServiceMachineReconciliation: (input: unknown) => GenericQuery;
  rejectServiceMachineReconciliation: (input: unknown) => GenericQuery;
  settleServiceMachineAgent: (input: unknown) => GenericQuery;
  reverseServiceMachineTransaction: (input: unknown) => GenericQuery;
  reverseServiceMachineSettlement: (input: unknown) => GenericQuery;
  listProductMedia: (productId: string) => Promise<QueryResult<ProductMediaRow[]>>;
  addProductMedia: (input: unknown) => GenericQuery;
  updateProductMediaMeta: (input: unknown) => GenericQuery;
  setPrimaryProductMedia: (input: unknown) => GenericQuery;
  deleteProductMedia: (input: unknown) => GenericQuery;
  pickProductMedia: () => GenericQuery;
  createCompatibilityProfile: (input: {
    code: string;
    name: string;
    type: CompatibilityProfileType;
    fitPrecision: CompatibilityFitPrecision;
    confidenceScore?: number | null;
    notes?: string | null;
    status?: 'active' | 'inactive' | 'archived' | null;
  }) => Promise<QueryResult<CompatibilityProfile>>;
  linkDeviceCompatibility: (input: {
    deviceModelId: string;
    deviceVariantId?: string | null;
    compatibilityProfileId: string;
    compatibilityType?: CompatibilityProfileType | null;
    confidenceScore?: number | null;
    source?: string | null;
  }) => GenericQuery;
  linkProductCompatibility: (input: {
    productId: string;
    compatibilityProfileId: string;
    relationType: ProductCompatibilityRelationType;
    confidenceScore?: number | null;
    notes?: string | null;
  }) => Promise<QueryResult<ProductCompatibilityLink>>;
  getCompatibilityStudioOverview: () => Promise<QueryResult<CompatibilityStudioOverview>>;
  listCompatibilityDevices: (input?: { search?: string; brandId?: string; limit?: number }) => Promise<QueryResult<DeviceModel[]>>;
  upsertCompatibilityDevice: (input: unknown) => GenericQuery;
  listCompatibilityProfiles: (input?: unknown) => Promise<QueryResult<CompatibilityProfile[]>>;
  listCompatibilityRules: (input?: unknown) => Promise<QueryResult<CompatibilityRule[]>>;
  createCompatibilityRule: (input: {
    sourceEntityType: CompatibilityRuleEntityType;
    sourceEntityId: string;
    targetEntityType: CompatibilityRuleEntityType;
    targetEntityId: string;
    ruleType: CompatibilityRuleType;
    confidence?: number | null;
    evidence?: string | null;
    priority?: number | null;
    expiresAt?: string | null;
  }) => Promise<QueryResult<CompatibilityRule>>;
  updateCompatibilityRule: (input: {
    ruleId: string;
    sourceEntityType?: CompatibilityRuleEntityType | null;
    sourceEntityId?: string | null;
    targetEntityType?: CompatibilityRuleEntityType | null;
    targetEntityId?: string | null;
    ruleType?: CompatibilityRuleType | null;
    confidence?: number | null;
    evidence?: string | null;
    priority?: number | null;
    expiresAt?: string | null;
    approvalState?: CompatibilityApprovalState | null;
    status?: 'active' | 'inactive' | 'archived' | null;
  }) => Promise<QueryResult<CompatibilityRule | null>>;
  approveCompatibilityRule: (input: { ruleId: string; approved?: boolean; note?: string | null }) => Promise<QueryResult<CompatibilityRule | null>>;
  listCompatibilityConflicts: (input?: unknown) => Promise<QueryResult<CompatibilityConflict[]>>;
  scanCompatibilityConflicts: (input?: unknown) => GenericQuery;
  resolveCompatibilityConflict: (input: { conflictId: string; action: 'approve_suppression' | 'reject_suppression' | 'resolve'; note?: string | null }) => GenericQuery;
  rebuildCompatibilityGraph: () => GenericQuery;
  getCompatibilityGraphRuntime: (input: { productId: string; depth?: number; includeBlocked?: boolean }) => Promise<QueryResult<{ productId: string; edges: CompatibilityGraphRuntimeEdge[] }>>;
  getCompatibilityShortestPath: (input: { sourceProductId: string; targetProductId: string }) => Promise<QueryResult<CompatibilityShortestPathResult>>;
  validateCompatibilitySaleRuntime: (input: { productIds: string[] }) => Promise<QueryResult<CompatibilitySaleRuntimeCheck>>;
  previewCompatibilityImport: (input: unknown) => GenericQuery;
  applyCompatibilityImport: (input: { jobId: string }) => GenericQuery;
  rollbackCompatibilityChange: (input: { historyId: string }) => GenericQuery;
  runCompatibilityMaintenance: () => GenericQuery;
  resolveCompatibilityGraph: (productId: string) => Promise<QueryResult<CompatibilityGraphResult>>;
  getProductCompatibilitySuggestions: (productId: string) => Promise<QueryResult<ProductCompatibilitySuggestion[]>>;
  getCompatibilitySuggestions: (input: { productId: string; threshold?: number | null; includeWarnings?: boolean | null }) => Promise<QueryResult<ProductCompatibilitySuggestion[]>>;
  validateCompatibility: (input: { sourceProductId: string; targetProductId: string }) => Promise<QueryResult<CompatibilityValidationResult>>;
  validateCompatibilityPair: (sourceProductId: string, targetProductId: string) => Promise<QueryResult<CompatibilityValidationResult>>;
  getCompatibilityHealth: () => Promise<QueryResult<RetailIntelligenceHealthSummary>>;
  getRetailHealthSummary: () => Promise<QueryResult<RetailIntelligenceHealthSummary>>;
  getLocationsTree: () => Promise<QueryResult<StorageLocation[]>>;
  createLocation: (input: {
    code: string;
    name: string;
    type: StorageLocationType;
    parentId?: string | null;
    warehouseId?: string | null;
    status?: 'active' | 'inactive' | 'archived' | null;
    capacityUnits?: number | null;
    barcode?: string | null;
    sortOrder?: number | null;
  }) => Promise<QueryResult<StorageLocation>>;
  assignProductLocation: (input: {
    productId: string;
    locationId: string;
    quantity?: number | null;
    reservedQuantity?: number | null;
    damagedQuantity?: number | null;
    isPrimary?: boolean | null;
    pickPriority?: number | null;
    lastCountedAt?: string | null;
    reason?: string | null;
  }) => Promise<QueryResult<ProductLocation>>;
  transferProductLocation: (input: {
    productId: string;
    fromLocationId: string;
    toLocationId: string;
    quantity: number;
    reason?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
  }) => GenericQuery;
  getProductLocations: (productId: string) => Promise<QueryResult<ProductLocation[]>>;
  getBestPickLocation: (input: { productId: string; qty?: number | null }) => Promise<QueryResult<ProductBestPickResult>>;
  readMediaFileDataUrl: (filePath: string) => Promise<string | null>;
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
  getMarketingCustomerMemoryList: (filters?: unknown) => Promise<QueryResult<CustomerMemoryListResponse>>;
  getMarketingCustomerMemory: (customerId: string) => Promise<QueryResult<CustomerMemoryProfile>>;
  refreshMarketingCustomerMemory: () => Promise<QueryResult<CustomerMemoryRefreshResult>>;
  getMarketingBehavioralScore: (customerId: string, filters?: unknown) => Promise<QueryResult<BehavioralScore | null>>;
  getMarketingAllBehavioralScores: (filters?: unknown) => Promise<QueryResult<BehavioralScore[]>>;
  getMarketingCustomerIntelligenceProfile: (customerId: string, filters?: unknown) => Promise<QueryResult<CustomerIntelligenceProfile | null>>;
  getMarketingAllCustomerIntelligenceProfiles: (filters?: unknown) => Promise<QueryResult<CustomerIntelligenceProfile[]>>;
  telegramGetConfig: () => Promise<QueryResult<{ key: string; value: TelegramConfigSetting; updatedAt: string } | null>>;
  telegramUpdateConfig: (input: TelegramConfigSetting) => GenericQuery;
  telegramTestConnection: (input: { botToken: string }) => Promise<QueryResult<{ ok: boolean; status: string; error?: string; botInfo?: TelegramBotInfo }>>;
  telegramGetBotInfo: (input: { botToken: string }) => Promise<QueryResult<TelegramBotInfo>>;
  telegramGetStatus: () => Promise<QueryResult<TelegramRuntimeStatus>>;
  telegramGetCommandStatus: () => Promise<QueryResult<TelegramRuntimeStatus>>;
  telegramGetAuthorizationDebug: () => Promise<QueryResult<TelegramAuthorizationDebug | null>>;
  telegramListAuthorizedChats: () => Promise<QueryResult<{ chatId: string; role: string; createdAt: string }[]>>;
  generateMarketingCoupon: (input: { customerId: string; goal: string }) => Promise<QueryResult<MarketingPersistedCoupon>>;
  getMarketingCouponRecommendations: (filters?: MarketingCouponRecommendationFilters) => Promise<QueryResult<MarketingCouponRecommendation[]>>;
  getMarketingCustomerCoupons: (customerId: string) => Promise<QueryResult<MarketingPersistedCoupon[]>>;
  activateMarketingCoupon: (input: { couponId: string }) => Promise<QueryResult<MarketingPersistedCoupon>>;
  generateSmartMessage: (input: { customerId: string; messageType: string; couponGoal?: string; campaignId?: string | null }) => Promise<QueryResult<{ customerId: string; campaignId?: string | null; messageType: string; tone: string; headline: string; body: string; text: string; summary: string; suggestedAction: string; reasonInternal: string; confidence: number; couponCode?: string | null; couponRecommendation?: MarketingCouponRecommendation | null; variables: Record<string, string | number | null>; }>>;
  queueSmartMessage: (input: { customerId: string; actorUserId: string; messageType: string; couponGoal?: string; sourceModule?: string; scheduledAt?: string | null; campaignId?: string | null }) => Promise<QueryResult<{ queueId: string; queuedAt: string; deduped?: boolean; message: { customerId: string; campaignId?: string | null; messageType: string; tone: string; headline: string; body: string; text: string; summary: string; suggestedAction: string; reasonInternal: string; confidence: number; couponCode?: string | null; couponRecommendation?: MarketingPersistedCoupon | null; variables: Record<string, string | number | null>; } }>>;
  getMarketingGrowthOverview: (input: {
    customerIds?: string[];
    audienceSampleIds?: string[];
    audienceCount?: number;
    audienceReason?: string;
    couponCustomerId?: string | null;
    couponGoal?: string;
  }) => Promise<QueryResult<MarketingGrowthOverview>>;
  createCampaign: (input: unknown) => GenericQuery;
  updateCampaignStatus: (input: unknown) => GenericQuery;
  executeCampaign: (input: unknown) => GenericQuery;
  listSalesStaff: () => Promise<QueryResult<SalesStaffRow[]>>;
  createSalesStaff: (input: unknown) => GenericQuery;
  updateSalesStaff: (input: unknown) => GenericQuery;
  linkSalesStaffToUser: (input: unknown) => GenericQuery;
  assignSalesStaffToCashbox: (input: unknown) => GenericQuery;
  assignSalesStaffToShift: (input: unknown) => GenericQuery;
  listSalesStaffContexts: () => GenericQuery;
  listOpenStaffShifts: () => GenericQuery;
  listActiveStaffSessions: () => GenericQuery;
  openSalesStaffShift: (input: unknown) => GenericQuery;
  attachSalesStaffOpenShift: (input: unknown) => GenericQuery;
  closeSalesStaffShift: (input: unknown) => GenericQuery;
  checkInSalesStaff: (input: unknown) => GenericQuery;
  checkOutSalesStaff: (input: unknown) => GenericQuery;
  listSalesStaffAttendanceDesk: () => Promise<QueryResult<SalesStaffRow[]>>;
  checkInSalesStaffAttendanceOnly: (input: unknown) => GenericQuery;
  checkOutSalesStaffAttendanceOnly: (input: unknown) => GenericQuery;
  executeSalesStaffAttendanceAction: (input: unknown) => GenericQuery;
  getSalesStaffCurrentAttendanceState: (input: unknown) => GenericQuery;
  getAttendanceIdentityOverview: () => GenericQuery;
  generateSalesStaffAttendanceQrPin: (input: unknown) => GenericQuery;
  verifySalesStaffQrPinAttendance: (input: unknown) => GenericQuery;
  issueSalesStaffAttendanceCard: (input: unknown) => GenericQuery;
  revokeSalesStaffAttendanceCard: (input: unknown) => GenericQuery;
  renewSalesStaffAttendanceCard: (input: unknown) => GenericQuery;
  trustSalesStaffAttendanceScannerDevice: (input: unknown) => GenericQuery;
  scanSalesStaffAttendanceCard: (input: unknown) => GenericQuery;
  getSalesStaffAttendanceLiveControl: (input?: unknown) => GenericQuery;
  getAttendanceStatsToday: () => Promise<QueryResult<{ scans: number; blocked: number; fraud: number; overrides: number; openSessions: number }>>;
  requestSalesStaffAttendanceOverride: (input: unknown) => GenericQuery;
  resolveSalesStaffAttendanceOverride: (input: unknown) => GenericQuery;
  listSalesStaffAttendancePayrollRisks: (input?: unknown) => GenericQuery;
  printSalesStaffAttendanceCard: (input: unknown) => GenericQuery;
  sendSalesStaffAttendanceCardWhatsApp: (input: unknown) => GenericQuery;
  resendSalesStaffAttendanceConfirmationWhatsApp: (input: unknown) => GenericQuery;
  mobileKnowledgeAnalyzeImportSession: (input: unknown) => GenericQuery;
  mobileKnowledgeApproveImportSession: (input: unknown) => GenericQuery;
  mobileKnowledgeRejectImportSession: (input: unknown) => GenericQuery;
  mobileKnowledgeSearchDevices: (input: unknown) => GenericQuery;
  mobileKnowledgeGetDeviceProfile: (input: unknown) => GenericQuery;
  mobileKnowledgeSuggestSimilarDevices: (input: unknown) => GenericQuery;
  mobileKnowledgePreviewProductProfileLink: (input: unknown) => GenericQuery;
  mobileKnowledgeCreateProductProfileLink: (input: unknown) => GenericQuery;
  mobileKnowledgeRemoveProductProfileLink: (input: unknown) => GenericQuery;
  mobileKnowledgeListProductProfileLinks: (input: unknown) => GenericQuery;
  mobileKnowledgeListProfileLinkedProducts: (input: unknown) => GenericQuery;
  // MKI-8F4: read-only compatibility bridge (payload shape: MobileKnowledgeCompatibleAccessoriesRequest).
  mobileKnowledgeGetCompatibleAccessories: (input: unknown) => GenericQuery;
  // MKI-9F: read-only accessory MATCHING bridge (SELECT-only). Payload shapes:
  // MobileKnowledgeGetAccessoryMatchesRequest / MobileKnowledgeGetAccessoryMatchingSummaryRequest /
  // MobileKnowledgeExplainAccessoryMatchRequest. Responses: MobileKnowledgeAccessoryMatchesResponse /
  // MobileKnowledgeAccessoryMatchingSummaryResponse / MobileKnowledgeExplainAccessoryMatchResponse. No mutation.
  mobileKnowledgeGetAccessoryMatches: (input: unknown) => GenericQuery;
  mobileKnowledgeGetAccessoryMatchingSummary: (input: unknown) => GenericQuery;
  mobileKnowledgeExplainAccessoryMatch: (input: unknown) => GenericQuery;
  // MKI-10B_FULL: Source Acquisition analyzer bridge. analyze/get/reject are read-only preview; approve routes
  // persistence only through the MKI-9D importer. No products/stock/price/POS/messaging, no governed compatibility.
  mobileKnowledgeAnalyzeSourceAcquisition: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSourceAcquisitionSession: (input: unknown) => GenericQuery;
  mobileKnowledgeRejectSourceAcquisitionSession: (input: unknown) => GenericQuery;
  mobileKnowledgeApproveSourceAcquisitionRoute: (input: unknown) => GenericQuery;
  // MKI-11A: Supplier Onboarding & Field Mapping Wizard bridge. CRUD writes only onboarding tables; approve routes
  // through the MKI-10B/MKI-9D path. No products/stock/price/POS/messaging, no governed compatibility.
  mobileKnowledgeListSourceSuppliers: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSourceSupplier: (input: unknown) => GenericQuery;
  mobileKnowledgeCreateSourceSupplier: (input: unknown) => GenericQuery;
  mobileKnowledgeUpdateSourceSupplier: (input: unknown) => GenericQuery;
  mobileKnowledgeListSourceMappingTemplates: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSourceMappingTemplate: (input: unknown) => GenericQuery;
  mobileKnowledgeCreateSourceMappingTemplate: (input: unknown) => GenericQuery;
  mobileKnowledgeUpdateSourceMappingTemplate: (input: unknown) => GenericQuery;
  mobileKnowledgeDeactivateSourceMappingTemplate: (input: unknown) => GenericQuery;
  mobileKnowledgeAnalyzeSourceWithTemplate: (input: unknown) => GenericQuery;
  mobileKnowledgeApproveSourceWithTemplateRoute: (input: unknown) => GenericQuery;
  // MKI-12A: read-only supplier data-quality report bridge (analyze + metrics). No writes.
  mobileKnowledgeGetSupplierQualityReport: (input: unknown) => GenericQuery;
  // MKI-13A: read-only Supplier Data Quality Dashboard bridges (advisory summaries). No writes, no approve.
  mobileKnowledgeGetSupplierQualityDashboard: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSupplierTemplateQualitySummary: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSupplierConflictSummary: (input: unknown) => GenericQuery;
  // MKI-15: read-only header mapping suggestions (advisory only; nothing persisted, no network, no writes).
  mobileKnowledgeSuggestHeaderMappings: (input: unknown) => GenericQuery;
  // MKI-14A: Supplier real-data acceptance bridge. preview/reconcile/reject read-only; approve routes facts only
  // through the approve-gated MKI-9D path with server-side provenance re-verification. No products/stock/price/POS.
  mobileKnowledgePreviewSupplierAcceptance: (input: unknown) => GenericQuery;
  mobileKnowledgeReconcileSupplierAcceptance: (input: unknown) => GenericQuery;
  mobileKnowledgeRejectSupplierAcceptance: (input: unknown) => GenericQuery;
  mobileKnowledgeApproveSupplierAcceptance: (input: unknown) => GenericQuery;
  // MKI-15R: read-only acceptance audit history (SELECT-only; no writes).
  mobileKnowledgeListSupplierAcceptanceAudit: (input: unknown) => GenericQuery;
  // MKI-16A: Trusted Knowledge Foundation — sources registry (no delete), acquisition jobs, immutable raw
  // documents, purge evaluate/mark only, and the independent append-only knowledge audit trail.
  mobileKnowledgeListTrustedSources: (input: unknown) => GenericQuery;
  mobileKnowledgeGetTrustedSource: (input: unknown) => GenericQuery;
  mobileKnowledgeCreateTrustedSource: (input: unknown) => GenericQuery;
  mobileKnowledgeUpdateTrustedSource: (input: unknown) => GenericQuery;
  mobileKnowledgeSetTrustedSourceActive: (input: unknown) => GenericQuery;
  mobileKnowledgeListAcquisitionJobs: (input: unknown) => GenericQuery;
  mobileKnowledgeGetAcquisitionJob: (input: unknown) => GenericQuery;
  mobileKnowledgeCreateAcquisitionJob: (input: unknown) => GenericQuery;
  mobileKnowledgeCaptureAcquisitionDocument: (input: unknown) => GenericQuery;
  mobileKnowledgeCloseAcquisitionJob: (input: unknown) => GenericQuery;
  mobileKnowledgeGetRawDocument: (input: unknown) => GenericQuery;
  mobileKnowledgeEvaluateDocumentPurge: (input: unknown) => GenericQuery;
  mobileKnowledgeMarkDocumentPurgeable: (input: unknown) => GenericQuery;
  mobileKnowledgeListKnowledgeAuditEvents: (input: unknown) => GenericQuery;
  // MKI-16B: structured Ollama extraction — health/models/claims reads + gated start/cancel. No approve/publish.
  mobileKnowledgeGetOllamaExtractionHealth: (input: unknown) => GenericQuery;
  mobileKnowledgeListOllamaExtractionModels: (input: unknown) => GenericQuery;
  mobileKnowledgeListDocumentClaims: (input: unknown) => GenericQuery;
  mobileKnowledgeGetExtractionSummary: (input: unknown) => GenericQuery;
  mobileKnowledgeStartDocumentExtraction: (input: unknown) => GenericQuery;
  mobileKnowledgeCancelDocumentExtraction: (input: unknown) => GenericQuery;
  // MKI-16C: human review + conflict resolution + governed publishing
  mobileKnowledgeListClaimsForReview: (input: unknown) => GenericQuery;
  mobileKnowledgeGetClaimReviewDetail: (input: unknown) => GenericQuery;
  mobileKnowledgeListOpenClaimConflicts: (input: unknown) => GenericQuery;
  mobileKnowledgeGetConflictDetail: (input: unknown) => GenericQuery;
  mobileKnowledgeGetPublishingPreview: (input: unknown) => GenericQuery;
  mobileKnowledgeGetFactProvenanceHistory: (input: unknown) => GenericQuery;
  mobileKnowledgeGetLegacyDestinationConflictPreview: (input: unknown) => GenericQuery;
  mobileKnowledgeGetLegacyResolutionPreview: (input: unknown) => GenericQuery;
  mobileKnowledgeGetAccessoryFactLifecycleHistory: (input: unknown) => GenericQuery;
  mobileKnowledgeResolveLegacyDestinationConflict: (input: unknown) => GenericQuery;
  mobileKnowledgeSearchDeviceModelsForClaim: (input: unknown) => GenericQuery;
  mobileKnowledgeResolveClaimDevice: (input: unknown) => GenericQuery;
  mobileKnowledgeSubmitClaimReviewDecision: (input: unknown) => GenericQuery;
  mobileKnowledgeDetectClaimConflict: (input: unknown) => GenericQuery;
  mobileKnowledgeResolveClaimConflict: (input: unknown) => GenericQuery;
  mobileKnowledgePublishReviewedClaim: (input: unknown) => GenericQuery;
  mobileKnowledgePublishReviewedClaimsBatch: (input: unknown) => GenericQuery;
  // MKI-16E: Device Knowledge 360 + Provenance Explorer + Integrity + Assistant Safe Read (all read-only)
  mobileKnowledgeGetDeviceKnowledge360: (input: unknown) => GenericQuery;
  mobileKnowledgeGetFactProvenanceChain: (input: unknown) => GenericQuery;
  mobileKnowledgeGetClaimEvidenceTrace: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeIntegritySummary: (input: unknown) => GenericQuery;
  mobileKnowledgeGetAssistantDeviceFacts: (input: unknown) => GenericQuery;
  // MKI-16F: legacy numeric fact governance preview (all read-only)
  mobileKnowledgeGetNumericLegacyFieldPreview: (input: unknown) => GenericQuery;
  mobileKnowledgeAssessNumericLegacyRow: (input: unknown) => GenericQuery;
  mobileKnowledgeGetNumericConflictGroups: (input: unknown) => GenericQuery;
  mobileKnowledgeSimulateNumericLifecycleDecision: (input: unknown) => GenericQuery;
  mobileKnowledgeGetNumericGovernanceIntegrity: (input: unknown) => GenericQuery;
  // MKI-16F-R1: controlled invalid-negative numeric invalidation (preview read-only; invalidate manage-gated)
  mobileKnowledgePreviewNumericInvalidation: (input: unknown) => GenericQuery;
  mobileKnowledgeInvalidateNumericLegacyRow: (input: unknown) => GenericQuery;
  // MKI-16F-R2: semantic classification of legacy numeric facts (read-only)
  mobileKnowledgeGetNumericSemanticClassification: (input: unknown) => GenericQuery;
  // MKI-16F-R3: governed evidence request workflow (preview/list/get read-only; create/transition manage-gated)
  mobileKnowledgePreviewEvidenceRequests: (input: unknown) => GenericQuery;
  mobileKnowledgeListEvidenceRequests: (input: unknown) => GenericQuery;
  mobileKnowledgeGetEvidenceRequest: (input: unknown) => GenericQuery;
  mobileKnowledgeCreateEvidenceRequest: (input: unknown) => GenericQuery;
  mobileKnowledgeTransitionEvidenceRequest: (input: unknown) => GenericQuery;
  mobileKnowledgeDetectCircularEvidence: (input: unknown) => GenericQuery;
  // MKI-16G: protected source replacement preview (read-only)
  mobileKnowledgePreviewProtectedReplacement: (input: unknown) => GenericQuery;
  // MKI-16H: provenance versioning / supersession / integrity / simulator (all read-only)
  mobileKnowledgeGetFactVersionChain: (input: unknown) => GenericQuery;
  mobileKnowledgeGetFactSupersessionGraph: (input: unknown) => GenericQuery;
  mobileKnowledgeGetFactVersionComparison: (input: unknown) => GenericQuery;
  mobileKnowledgeGetProvenanceIntegritySummary: (input: unknown) => GenericQuery;
  mobileKnowledgeSimulateFactSupersession: (input: unknown) => GenericQuery;
  // MKI-16I: unified knowledge conflict center (all read-only)
  mobileKnowledgeListKnowledgeConflicts: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeConflict: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeConflictSummary: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeConflictCounts: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeConflictTimeline: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeConflictPreviewRoute: (input: unknown) => GenericQuery;
  // MKI-16J: governed field catalog (all read-only)
  mobileKnowledgeGetFieldCatalog: (input: unknown) => GenericQuery;
  mobileKnowledgeGetFieldGroups: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetFieldCoverageSummary: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetCatalogField: (input: unknown) => GenericQuery;
  mobileKnowledgeResolveFieldKey: (input: unknown) => GenericQuery;
  mobileKnowledgeValidateCatalogFieldValue: (input: unknown) => GenericQuery;
  // MKI-16K: governed acquisition readiness & controlled import preview (all read-only)
  mobileKnowledgeListLocalKnowledgeFiles: (input?: unknown) => GenericQuery;
  mobileKnowledgePreviewKnowledgeAcquisition: (input: unknown) => GenericQuery;
  mobileKnowledgeGetEvidenceRequestFileMatches: (input?: unknown) => GenericQuery;
  // MKI-16L: evidence-aware assistant answers (all read-only; governed facts only)
  mobileKnowledgeAnswerDeviceKnowledgeQuestion: (input: unknown) => GenericQuery;
  mobileKnowledgeAnswerKnowledgeFieldQuestion: (input: unknown) => GenericQuery;
  mobileKnowledgeExplainKnowledgeFactSource: (input: unknown) => GenericQuery;
  mobileKnowledgeExplainKnowledgeFactGovernance: (input: unknown) => GenericQuery;
  mobileKnowledgeListMissingDeviceKnowledge: (input: unknown) => GenericQuery;
  mobileKnowledgeSummarizeDeviceKnowledgeConflicts: (input: unknown) => GenericQuery;
  mobileKnowledgeGetKnowledgeFactHistoryAnswer: (input: unknown) => GenericQuery;
  mobileKnowledgeAssessKnowledgeAccessoryCompatibility: (input: unknown) => GenericQuery;
  mobileKnowledgeExplainKnowledgeAcquisitionBlocker: (input: unknown) => GenericQuery;
  // MKI-16M_PREVIEW: governed semantic search & embeddings readiness/preview (all read-only)
  mobileKnowledgeGetSemanticSearchReadiness: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetEmbeddingModelReadiness: (input?: unknown) => GenericQuery;
  mobileKnowledgeListEmbeddableKnowledgeEntities: (input?: unknown) => GenericQuery;
  mobileKnowledgePreviewEmbeddableText: (input: unknown) => GenericQuery;
  mobileKnowledgePreviewKnowledgeChunks: (input: unknown) => GenericQuery;
  mobileKnowledgePreviewEmbeddingGeneration: (input?: unknown) => GenericQuery;
  mobileKnowledgeSimulateSemanticKnowledgeSearch: (input: unknown) => GenericQuery;
  mobileKnowledgeGetEmbeddingIntegrityPreview: (input?: unknown) => GenericQuery;
  // MKI-16N: governed semantic retrieval, hybrid search & assistant routing (all read-only)
  mobileKnowledgeSearchGovernedKnowledge: (input: unknown) => GenericQuery;
  mobileKnowledgeSearchGovernedKnowledgeLexical: (input: unknown) => GenericQuery;
  mobileKnowledgeSearchGovernedKnowledgeSemantic: (input: unknown) => GenericQuery;
  mobileKnowledgeSearchGovernedKnowledgeHybrid: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSemanticSearchHealth: (input?: unknown) => GenericQuery;
  mobileKnowledgeAnswerKnowledgeQuestionWithRetrieval: (input: unknown) => GenericQuery;
  // MKI-16O: semantic corpus expansion governance (all read-only)
  mobileKnowledgeGetSemanticCorpusSummary: (input?: unknown) => GenericQuery;
  mobileKnowledgeListSemanticCorpusEntities: (input?: unknown) => GenericQuery;
  mobileKnowledgeListSemanticCorpusCandidates: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetCorpusAdmissionDecision: (input: unknown) => GenericQuery;
  mobileKnowledgePreviewSemanticCorpusExpansion: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetSemanticCorpusCapacity: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetSemanticChunkingReadiness: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetSemanticIndexReadiness: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetSemanticCorpusVersion: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetSemanticCorpusRiskMatrix: (input?: unknown) => GenericQuery;
  // MKI-16P: trusted source acquisition & evidence intake readiness (all read-only)
  mobileKnowledgeListTrustedSourceCandidates: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetTrustedSourceCandidateAssessment: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSourceAuthorityAssessment: (input: unknown) => GenericQuery;
  mobileKnowledgeGetSourceScopeAssessment: (input: unknown) => GenericQuery;
  mobileKnowledgeListEvidenceDocumentCandidates: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetEvidenceDocumentAssessment: (input: unknown) => GenericQuery;
  mobileKnowledgeMatchDocumentsToEvidenceRequests: (input?: unknown) => GenericQuery;
  mobileKnowledgePreviewGovernedEvidenceIntake: (input: unknown) => GenericQuery;
  mobileKnowledgeGetEvidenceIntakeReadiness: (input?: unknown) => GenericQuery;
  mobileKnowledgeGetEvidenceIntakeRiskSummary: (input?: unknown) => GenericQuery;
  // GMC Phase 03: Mobile Compatibility Center — read-only catalog over the derived SCALE-02 read model, plus
  // audited workshop-verification + product↔device linking writes to a sidecar workspace (never the Dev DB, never
  // inventory/finance, never promotes a Tier-3 supplier claim to VERIFIED).
  mobileCompatibilitySearchCatalog: (input: unknown) => GenericQuery;
  mobileCompatibilityGetDeviceProfile: (input: unknown) => GenericQuery;
  mobileCompatibilityGetDeviceCompatibleProducts: (input: unknown) => GenericQuery;
  mobileCompatibilityGetProductCompatibleDevices: (input: unknown) => GenericQuery;
  mobileCompatibilityGetUnresolvedModels: (input?: unknown) => GenericQuery;
  mobileCompatibilityGetCompatibilityWarnings: (input: unknown) => GenericQuery;
  mobileCompatibilityGetWorkshopHistory: (input: unknown) => GenericQuery;
  mobileCompatibilityCreateWorkshopVerification: (input: unknown) => GenericQuery;
  mobileCompatibilityLinkProductToDevice: (input: unknown) => GenericQuery;
  mobileCompatibilityGetProductLinks: (input: unknown) => GenericQuery;
  mobileCompatibilityCheckProductForDevice: (input: unknown) => GenericQuery;
  getEmployeeWorkSchedule: (input: { staffId: string }) => Promise<QueryResult<EmployeeWorkSchedule>>;
  saveEmployeeWorkSchedule: (input: {
    staffId: string;
    actorUserId?: string;
    workDays: WorkdayKey[];
    shiftStartTime: string;
    shiftEndTime: string;
    sendQrMinutesBefore: number;
    autoQrEnabled: boolean;
    whatsappPhone?: string | null;
  }) => Promise<QueryResult<EmployeeWorkSchedule>>;
  toggleEmployeeWorkScheduleAutoQr: (input: { staffId: string; enabled: boolean; actorUserId?: string }) => Promise<QueryResult<EmployeeWorkSchedule>>;
  getUpcomingEmployeeQrDeliveries: (input?: { limit?: number }) => Promise<QueryResult<UpcomingQrDelivery[]>>;
  requestSalesStaffAttendanceDeviceTrust: (input: unknown) => GenericQuery;
  approveSalesStaffAttendanceScannerDevice: (input: unknown) => GenericQuery;
  rejectSalesStaffAttendanceScannerDevice: (input: unknown) => GenericQuery;
  createSalesStaffAttendanceDevice: (input: unknown) => GenericQuery;
  mapSalesStaffBiometric: (input: unknown) => GenericQuery;
  ingestSalesStaffBiometricLog: (input: unknown) => GenericQuery;
  getSalesStaffReport: (input: unknown) => Promise<QueryResult<StaffReportSummary>>;
  addSalesStaffPayrollAdjustment: (input: unknown) => GenericQuery;
  listSalesStaffPayrollRuns: () => GenericQuery;
  getSalesStaffPayrollRun: (input: unknown) => GenericQuery;
  createSalesStaffPayrollRun: (input: unknown) => GenericQuery;
  approveSalesStaffPayrollRun: (input: unknown) => GenericQuery;
  paySalesStaffPayrollRun: (input: unknown) => GenericQuery;
  exportSalesStaffPayrollRunCsv: (input: unknown) => SaveFileQuery;
  exportSalesStaffPayrollRunHtml: (input: unknown) => SaveFileQuery;
  createSalesStaffPayrollCorrectionRun: (input: unknown) => GenericQuery;
  getSalesStaffIntelligence: (input: unknown) => Promise<QueryResult<StaffIntelligenceSnapshot>>;
  listSalesStaffIntelligenceActions: (input?: unknown) => Promise<QueryResult<StaffIntelligenceActionRow[]>>;
  generateSalesStaffIntelligenceActions: (input?: unknown) => GenericQuery;
  resolveSalesStaffIntelligenceAction: (input: unknown) => GenericQuery;
  getFeasibilityAnalysis: (filters?: FeasibilityAnalysisFilters) => Promise<QueryResult<FeasibilityAnalysis>>;
  getFeasibilityOverview: (filters?: FeasibilityAnalysisFilters) => Promise<QueryResult<FeasibilityOverview>>;
  getFeasibilityProductProfitability: (filters?: FeasibilityAnalysisFilters) => Promise<QueryResult<FeasibilityProductProfitabilityRow[]>>;
  getFeasibilityProductHealthScores: (filters?: FeasibilityAnalysisFilters) => Promise<QueryResult<ProductHealthScore[]>>;
  getFeasibilityInventoryIntelligence: (filters?: FeasibilityAnalysisFilters) => Promise<QueryResult<{ intelligence: ProductInventoryIntelligence[]; summary: InventoryHealthSummary }>>;
  getFeasibilityInsights: (filters?: FeasibilityAnalysisFilters) => Promise<QueryResult<InsightsReport>>;
  simulateFeasibilityScenario: (input?: FeasibilityScenarioInput) => Promise<QueryResult<FeasibilityScenarioResult>>;
  getReportsOverview: (filters?: ReportFilters) => Promise<QueryResult<ReportsOverview>>;
  getFinanceOverview: (filters?: ReportFilters) => Promise<QueryResult<FinanceOverview>>;
  exportFinanceOverviewPdf: (filters?: ReportFilters, actorUserId?: string) => SaveFileQuery;
  getFinancialConsistencyReview: (filters?: ReportFilters) => Promise<QueryResult<FinancialConsistencyReview>>;
  exportFinancialConsistencyCsv: (filters?: ReportFilters, actorUserId?: string) => SaveFileQuery;
  exportReportsOverviewCsv: (filters?: ReportFilters) => SaveFileQuery;
  exportReportsOverviewPdf: (filters?: ReportFilters, actorUserId?: string) => SaveFileQuery;
  getReportDrilldown: (metricKey: ReportDrilldownMetric, filters?: ReportFilters) => Promise<QueryResult<ReportDrilldownPayload>>;
  reconcileSafeFinancialBalances: (scope?: ReconcileScope) => Promise<QueryResult<ReconcileSafeResult>>;
  reconcileFinancialIssueAction: (input: { actionType: ReconcileActionType; referenceId: string }) => Promise<QueryResult<IssueActionResult>>;
  reconcileFinancialIssueActionsBatch: (actions: Array<{ actionType: ReconcileActionType; referenceId: string }>) => Promise<QueryResult<BatchActionResult>>;
  getSummaryOverview: () => GenericQuery;
  listAuditLogs: (filters?: unknown) => GenericQuery;
  getAuditLogDetails: (auditLogId: string) => GenericQuery;
  exportAuditCsv: (filters?: unknown) => SaveFileQuery;
  getFraudRiskDashboard: (filters?: unknown) => Promise<QueryResult<FraudRiskDashboard>>;
  resolveFraudFlag: (input: { flagId: string; resolutionNote: string }) => GenericQuery;
  listIntelligenceLogs: (filters?: unknown) => Promise<QueryResult<IntelligenceLogRow[]>>;
  approveIntelligenceLog: (input: { logId: string }) => GenericQuery;
  rejectIntelligenceLog: (input: { logId: string }) => GenericQuery;
  replayApprovedIntelligenceAction: (input: { logId: string }) => GenericQuery;
  listSettings: () => GenericListQuery;
  updateSetting: (input: unknown) => GenericQuery;
  getAdminOverview: () => Promise<QueryResult<AdminOverview>>;
  getFinancialControlHistory: (filters?: FinancialControlActionFilters) => Promise<QueryResult<FinancialControlActionListResponse>>;
  getFinancialControlActionDetails: (actionId: string) => Promise<QueryResult<FinancialControlActionDetail>>;
  getDeveloperAssistantOverview: () => Promise<QueryResult<DevAssistantOverview>>;
  redetectDeveloperAssistantRoot: (projectRoot?: string) => Promise<QueryResult<DevAssistantRootStatus>>;
  getDeveloperAssistantValidationStatus: (input?: unknown) => Promise<QueryResult<DevAssistantValidationStatus>>;
  runDeveloperAssistantBuildCheck: (input: { target: DevAssistantBuildTarget; projectRoot?: string }) => Promise<QueryResult<DevAssistantValidationStatus>>;
  getDeveloperAssistantToolAvailability: (input?: { projectRoot?: string }) => Promise<QueryResult<DevAssistantToolAvailability>>;
  pickDeveloperAssistantFiles: (projectRoot?: string) => Promise<QueryResult<{ canceled: boolean; files: string[] }>>;
  discoverDeveloperAssistantFiles: (input: unknown) => Promise<QueryResult<DevAssistantDiscoveryResult>>;
  runDeveloperAssistantTask: (input: unknown) => Promise<QueryResult<DevAssistantResult>>;
  assistantAsk: (input: unknown) => GenericQuery;
  assistantListDrafts: (input?: unknown) => GenericQuery;
  assistantGetDraft: (input: unknown) => GenericQuery;
  assistantGetDraftDetails: (input: unknown) => GenericQuery;
  assistantCancelDraft: (input: unknown) => GenericQuery;
  assistantRequestDraftApproval: (input: unknown) => GenericQuery;
  assistantExpireOldDrafts: () => GenericQuery;
  assistantApproveLastDraft: (input: unknown) => GenericQuery;
  assistantListPlans: (input?: unknown) => GenericQuery;
  assistantGetPlan: (input: unknown) => GenericQuery;
  assistantCreatePlan: (input: unknown) => GenericQuery;
  assistantPlanToDraft: (input: unknown) => GenericQuery;
  assistantCommandCenterLogOpened: (input?: unknown) => GenericQuery;
  assistantCommandCenterGetSummary: () => GenericQuery;
  assistantCommandCenterGetTimeline: (input?: unknown) => GenericQuery;
  assistantCommandCenterGetRiskSummary: () => GenericQuery;
  assistantCommandCenterGetActivityFeed: (input?: unknown) => GenericQuery;
  assistantCommandCenterGetTelegramActivity: () => GenericQuery;
  assistantCommandCenterGetDeveloperActivity: () => GenericQuery;
  businessKnowledgeGraphGetSummary: () => Promise<QueryResult<BusinessGraphSummary>>;
  businessForecastRebuild: () => Promise<QueryResult<BusinessForecastRebuildResult>>;
  businessForecastGetSummary: () => Promise<QueryResult<BusinessForecastSummary>>;
  businessForecastListStockout: (input?: unknown) => Promise<QueryResult<ProductForecastRecord[]>>;
  businessForecastListDeadStock: (input?: unknown) => Promise<QueryResult<ProductForecastRecord[]>>;
  businessForecastListCustomerChurn: (input?: unknown) => Promise<QueryResult<CustomerForecastRecord[]>>;
  businessForecastListSuppliers: (input?: unknown) => Promise<QueryResult<SupplierForecastRecord[]>>;
  businessForecastListStaff: (input?: unknown) => Promise<QueryResult<StaffForecastRecord[]>>;
  businessRecommendationRebuild: () => Promise<QueryResult<BusinessRecommendationRebuildResult>>;
  businessRecommendationGetSummary: () => Promise<QueryResult<BusinessRecommendationSummary>>;
  businessRecommendationList: (input?: unknown) => Promise<QueryResult<BusinessRecommendationRecord[]>>;
  businessRecommendationListCritical: (input?: unknown) => Promise<QueryResult<BusinessRecommendationRecord[]>>;
  businessRecommendationListRestock: (input?: unknown) => Promise<QueryResult<BusinessRecommendationRecord[]>>;
  businessRecommendationListCustomers: (input?: unknown) => Promise<QueryResult<BusinessRecommendationRecord[]>>;
  businessRecommendationListSuppliers: (input?: unknown) => Promise<QueryResult<BusinessRecommendationRecord[]>>;
  businessRecommendationDismiss: (input: { id: string }) => Promise<QueryResult<BusinessRecommendationRecord>>;
  businessRecommendationConvertToPlan: (input: { id: string }) => GenericQuery;
  businessAnomalyRebuild: () => Promise<QueryResult<BusinessAnomalyRebuildResult>>;
  businessAnomalyGetSummary: () => Promise<QueryResult<BusinessAnomalySummary>>;
  businessAnomalyList: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyListCritical: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyListInventory: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyListSales: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyListCustomers: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyListSuppliers: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyListStaff: (input?: unknown) => Promise<QueryResult<BusinessAnomalyRecord[]>>;
  businessAnomalyAcknowledge: (input: { id: string }) => Promise<QueryResult<BusinessAnomalyRecord>>;
  businessAnomalyDismiss: (input: { id: string }) => Promise<QueryResult<BusinessAnomalyRecord>>;
  businessAnomalyConvertToRecommendation: (input: { id: string }) => GenericQuery;
  companyBrainRebuild: () => Promise<QueryResult<CompanyBrainRebuildResult>>;
  companyBrainGetLatest: () => Promise<QueryResult<CompanyBrainSnapshotRecord | null>>;
  companyBrainGetHealth: () => Promise<QueryResult<CompanyBrainHealth>>;
  companyBrainGetRisks: () => Promise<QueryResult<CompanyBrainPriority[]>>;
  companyBrainGetOpportunities: () => Promise<QueryResult<CompanyBrainOpportunity[]>>;
  companyBrainGetExecutiveSummary: () => Promise<QueryResult<CompanyExecutiveSummary>>;
  companyBrainGetPriorityActions: () => Promise<QueryResult<CompanyBrainPriority[]>>;
  companyBrainGetDepartmentScores: () => Promise<QueryResult<CompanyDepartmentScores>>;
  businessAlertRebuild: () => Promise<QueryResult<BusinessAlertRebuildResult>>;
  businessAlertGetSummary: () => Promise<QueryResult<BusinessAlertSummary>>;
  businessAlertList: (input?: unknown) => Promise<QueryResult<BusinessAlertRecord[]>>;
  businessAlertListCritical: (input?: unknown) => Promise<QueryResult<BusinessAlertRecord[]>>;
  businessAlertAcknowledge: (input: { id: string }) => Promise<QueryResult<BusinessAlertRecord>>;
  businessAlertDismiss: (input: { id: string }) => Promise<QueryResult<BusinessAlertRecord>>;
  businessAlertResolve: (input: { id: string }) => Promise<QueryResult<BusinessAlertRecord>>;
  alertPriorityRebuild: () => Promise<QueryResult<BusinessAlertPriorityRebuildResult>>;
  alertPriorityGetSummary: () => Promise<QueryResult<BusinessAlertPrioritySummary>>;
  alertPriorityListGroups: (input?: unknown) => Promise<QueryResult<BusinessAlertGroupRecord[]>>;
  alertPriorityListTopGroups: (input?: unknown) => Promise<QueryResult<BusinessAlertGroupRecord[]>>;
  alertPriorityListNoise: (input?: unknown) => Promise<QueryResult<HiddenNoiseAlertRecord[]>>;
  alertPriorityAcknowledgeGroup: (input: { id: string }) => Promise<QueryResult<BusinessAlertGroupRecord>>;
  alertPriorityDismissGroup: (input: { id: string }) => Promise<QueryResult<BusinessAlertGroupRecord>>;
  alertPriorityResolveGroup: (input: { id: string }) => Promise<QueryResult<BusinessAlertGroupRecord>>;
  businessRootCauseRebuild: () => Promise<QueryResult<BusinessRootCauseRebuildResult>>;
  businessRootCauseGetSummary: () => Promise<QueryResult<BusinessRootCauseSummary>>;
  businessRootCauseList: (input?: unknown) => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseListInventory: () => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseListSales: () => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseListSuppliers: () => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseListCustomers: () => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseListStaff: () => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseListCompany: () => Promise<QueryResult<BusinessRootCauseRecord[]>>;
  businessRootCauseAcknowledge: (input: { id: string }) => Promise<QueryResult<BusinessRootCauseRecord>>;
  businessRootCauseDismiss: (input: { id: string }) => Promise<QueryResult<BusinessRootCauseRecord>>;
  businessDecisionRebuild: () => Promise<QueryResult<BusinessDecisionRebuildResult>>;
  businessDecisionGetSummary: () => Promise<QueryResult<BusinessDecisionSummary>>;
  businessDecisionList: (input?: unknown) => Promise<QueryResult<BusinessDecisionDetails[]>>;
  businessDecisionGet: (input: { id: string }) => Promise<QueryResult<BusinessDecisionDetails | null>>;
  businessDecisionListTop: (input?: unknown) => Promise<QueryResult<BusinessDecisionDetails[]>>;
  businessDecisionConvertToPlan: (input: { id: string }) => GenericQuery;
  businessDecisionDismiss: (input: { id: string }) => Promise<QueryResult<BusinessDecisionDetails>>;
  businessDecisionReview: (input: { id: string }) => Promise<QueryResult<BusinessDecisionDetails>>;
  businessGraphRebuild: () => Promise<QueryResult<BusinessGraphRebuildResult>>;
  businessGraphGetSummary: () => Promise<QueryResult<BusinessGraphSummary>>;
  businessGraphGetEntity: (input: { entityType: string; entityId: string }) => Promise<QueryResult<BusinessGraphEntityRecord | null>>;
  businessGraphGetRelationships: (input: { entityType: string; entityId: string }) => Promise<QueryResult<BusinessGraphSubgraph>>;
  businessGraphGetDecisionGraph: (input: { id: string }) => Promise<QueryResult<BusinessGraphSubgraph>>;
  businessGraphGetProductGraph: (input: { id: string }) => Promise<QueryResult<BusinessGraphSubgraph>>;
  businessGraphGetSupplierGraph: (input: { id: string }) => Promise<QueryResult<BusinessGraphSubgraph>>;
  businessGraphGetRootCauseGraph: (input: { id: string }) => Promise<QueryResult<BusinessGraphSubgraph>>;
  businessGraphGetTopRiskChains: (input?: unknown) => Promise<QueryResult<BusinessGraphChain[]>>;
  businessGraphGetTopDecisionChains: (input?: unknown) => Promise<QueryResult<BusinessGraphChain[]>>;
  executiveCopilotRebuildBrief: () => Promise<QueryResult<ExecutiveCopilotRebuildResult>>;
  executiveCopilotGetSummary: () => Promise<QueryResult<ExecutiveCopilotSummary>>;
  executiveCopilotGetNextAction: () => Promise<QueryResult<ExecutiveCopilotNextAction>>;
  executiveCopilotGetDailyBrief: () => Promise<QueryResult<ExecutiveCopilotDailyBrief>>;
  executiveCopilotExplainDecision: (input: { id: string }) => Promise<QueryResult<ExecutiveCopilotDecisionExplanation>>;
  executiveCopilotAnswerQuestion: (input: { text: string }) => Promise<QueryResult<string>>;
  executiveCopilotGetStatus: () => Promise<QueryResult<ExecutiveCopilotStatus>>;
  executiveFinalRebuild: () => Promise<QueryResult<ExecutiveFinalRebuildResult>>;
  executiveFinalGetDashboard: () => Promise<QueryResult<ExecutiveFinalDashboard>>;
  executiveFinalGetDailyBrief: () => Promise<QueryResult<ExecutiveFinalDailyBrief>>;
  executiveFinalGetNextAction: () => Promise<QueryResult<ExecutiveFinalAction>>;
  executiveFinalAnswerQuestion: (input: { text: string }) => Promise<QueryResult<string>>;
  aiGetStatus: () => Promise<QueryResult<AiStatusSummary>>;
  aiCheckHealth: () => Promise<QueryResult<AiStatusSummary>>;
  aiGenerateExecutiveNarrative: (input: { text: string }) => Promise<QueryResult<AiGenerateResult>>;
  aiGenerateMarketingDraft: (input: { text: string }) => Promise<QueryResult<AiGenerateResult>>;
  aiGenerateDeveloperDraft: (input: { text: string }) => Promise<QueryResult<AiGenerateResult>>;
  aiGenerateAssistantDraft: (input: { text: string }) => Promise<QueryResult<AiGenerateResult>>;
  armAssistantMicPermission: () => Promise<QueryResult<{ armed: boolean; expiresAt: number }>>;
  disarmAssistantMicPermission: () => Promise<QueryResult<{ armed: boolean; expiresAt: number }>>;
  getAssistantMicPermissionState: () => Promise<QueryResult<{ armed: boolean; expiresAt: number }>>;
  // Disabled stub only — local STT is not implemented yet. No upload, no auto-execution.
  // The preload returns a safe STT_ENGINE_MISSING result directly; no IPC channel / handler / backend.
  transcribeLocalAudio: (input: SttTranscribeRequest) => Promise<QueryResult<SttTranscribeResult>>;
  workforceIntelligenceRebuild: () => Promise<QueryResult<WorkforceRebuildResult>>;
  workforceIntelligenceGetSummary: () => Promise<QueryResult<WorkforceSummary>>;
  workforceIntelligenceListEmployees: (input?: WorkforceListFilters) => Promise<QueryResult<WorkforceEmployeeMemoryRecord[]>>;
  workforceIntelligenceListTopPerformers: (input?: { limit?: number }) => Promise<QueryResult<WorkforceEmployeeMemoryRecord[]>>;
  workforceIntelligenceListLowPerformers: (input?: { limit?: number }) => Promise<QueryResult<WorkforceEmployeeMemoryRecord[]>>;
  workforceIntelligenceListAlerts: (input?: WorkforceListFilters) => Promise<QueryResult<WorkforceAlertRecord[]>>;
  workforceIntelligenceListRecommendations: (input?: WorkforceListFilters) => Promise<QueryResult<WorkforceRecommendationRecord[]>>;
  workforceIntelligenceListDecisions: (input?: WorkforceListFilters) => Promise<QueryResult<WorkforceDecisionRecord[]>>;
  workforceIntelligenceConvertDecisionToPlan: (input: { id: string }) => Promise<QueryResult<WorkforceDecisionToPlanResult>>;
  workforceIntelligenceAcknowledgeAlert: (input: { id: string }) => Promise<QueryResult<WorkforceAlertRecord>>;
  workforceIntelligenceDismissRecommendation: (input: { id: string }) => Promise<QueryResult<WorkforceRecommendationRecord>>;
  customerIntelligenceRebuild: () => Promise<QueryResult<CustomerRebuildResult>>;
  customerIntelligenceGetSummary: () => Promise<QueryResult<CustomerSummary>>;
  customerIntelligenceListTopCustomers: (input?: { limit?: number }) => Promise<QueryResult<CustomerMemoryRecord[]>>;
  customerIntelligenceListVipCustomers: (input?: { limit?: number }) => Promise<QueryResult<CustomerMemoryRecord[]>>;
  customerIntelligenceListChurnRisks: (input?: { limit?: number }) => Promise<QueryResult<CustomerIntelligenceForecastRecord[]>>;
  customerIntelligenceListRecommendations: (input?: CustomerListFilters) => Promise<QueryResult<CustomerRecommendationRecord[]>>;
  customerIntelligenceListAlerts: (input?: CustomerListFilters) => Promise<QueryResult<CustomerAlertRecord[]>>;
  customerIntelligenceListDecisions: (input?: CustomerListFilters) => Promise<QueryResult<CustomerDecisionRecord[]>>;
  customerIntelligenceConvertDecisionToPlan: (input: { id: string }) => Promise<QueryResult<CustomerDecisionToPlanResult>>;
  marketingIntelligenceRebuild: () => Promise<QueryResult<MarketingRebuildResult>>;
  marketingIntelligenceGetSummary: () => Promise<QueryResult<MarketingSummary>>;
  marketingIntelligenceListAudiences: (input?: MarketingListFilters) => Promise<QueryResult<MarketingAudienceSegmentRecord[]>>;
  marketingIntelligenceListOpportunities: (input?: MarketingListFilters) => Promise<QueryResult<MarketingOpportunityRecord[]>>;
  marketingIntelligenceListRecommendations: (input?: MarketingListFilters) => Promise<QueryResult<MarketingRecommendationRecord[]>>;
  marketingIntelligenceListAlerts: (input?: MarketingListFilters) => Promise<QueryResult<MarketingAlertRecord[]>>;
  marketingIntelligenceListDecisions: (input?: MarketingListFilters) => Promise<QueryResult<MarketingDecisionRecord[]>>;
  marketingIntelligenceConvertOpportunityToPlan: (input: { id: string }) => Promise<QueryResult<MarketingOpportunityToPlanResult>>;
  marketingIntelligenceConvertDecisionToPlan: (input: { id: string }) => Promise<QueryResult<MarketingDecisionToPlanResult>>;
  marketingIntelligenceAcknowledgeAlert: (input: { id: string }) => Promise<QueryResult<MarketingAlertRecord>>;
  marketingIntelligenceDismissRecommendation: (input: { id: string }) => Promise<QueryResult<MarketingRecommendationRecord>>;
  handoffList: (input?: ManualExecutionHandoffFilters) => Promise<QueryResult<ManualExecutionHandoffRecord[]>>;
  handoffGet: (input: { id: string }) => Promise<QueryResult<ManualExecutionHandoffDetails>>;
  handoffOpen: (input: { id: string }) => Promise<QueryResult<ManualExecutionHandoffRecord>>;
  handoffCompleteManually: (input: { id: string }) => Promise<QueryResult<ManualExecutionHandoffRecord>>;
  handoffCancel: (input: { id: string }) => Promise<QueryResult<ManualExecutionHandoffRecord>>;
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
  listWhatsAppQueue: (input?: { limit?: number; search?: string; status?: string; recipientType?: string; messageType?: string }) => Promise<QueryResult<WhatsAppQueueCenterRow[]>>;
  cancelWhatsAppQueueItem: (input: unknown) => GenericQuery;
  retryWhatsAppQueueItem: (input: unknown) => GenericQuery;
  sendWhatsAppQueueItemNow: (input: unknown) => GenericQuery;
  reconnectWhatsApp: () => GenericQuery;
  disconnectWhatsApp: (actorUserId: string) => GenericQuery;
  sendWhatsAppTest: (actorUserId: string) => GenericQuery;
  sendWhatsAppMessage: (input: unknown) => GenericQuery;
  sendWhatsAppManual: (input: unknown) => GenericQuery;
  runWhatsAppSchedulerDueJobs: () => GenericQuery;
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
  reconcileCashbox: (input: unknown) => GenericQuery;
  setCashboxState: (input: unknown) => GenericQuery;
  updateCashboxPolicy: (input: unknown) => GenericQuery;
  getCashboxAuditLogs: (input?: unknown) => Promise<QueryResult<CashboxAuditLogRow[]>>;
  openDrawer: (input: unknown) => GenericQuery;
  closeDrawer: (input: unknown) => GenericQuery;
}

// MKI-8F4: read-only request payload for the Mobile Knowledge compatibility bridge. At least one of
// mobileProfileId / deviceModelId is required. No mutation flags — the bridge only ever reads.
export interface MobileKnowledgeCompatibleAccessoriesRequest {
  mobileProfileId?: string;
  deviceModelId?: string;
  includeUniversal?: boolean;
  includeRepairParts?: boolean;
  includeGraphEdges?: boolean;
  approvalState?: 'approved';
  limit?: number;
}

// MKI-9F: read-only accessory MATCHING bridge — request/response read models aligned with the MKI-9E service.
// These are read shapes only; there are NO mutation result types. governed_compatible/governed_incompatible are
// produced ONLY by Compatibility Studio inside the service.
export type MobileKnowledgeAccessoryMatchStatus =
  | 'governed_compatible'
  | 'governed_incompatible'
  | 'candidate'
  | 'universal_candidate'
  | 'missing_requirement'
  | 'needs_review'
  | 'conflict'
  | 'unknown';

export type MobileKnowledgeAccessoryMatchGroupName =
  | 'governedCompatibleProducts'
  | 'candidateCatalogProducts'
  | 'universalCandidates'
  | 'missingRequiredAccessories'
  | 'conflicts'
  | 'unknownRequirements';

export type MobileKnowledgeAccessoryMatchNextAction =
  | 'open_compatibility_studio'
  | 'open_product'
  | 'copy_requirement'
  | 'mark_for_review'
  | 'collect_source'
  | 'none';

export interface MobileKnowledgeAccessoryMatchItem {
  group: MobileKnowledgeAccessoryMatchGroupName;
  accessoryType: string | null;
  productId: string | null;
  productName: string | null;
  requirementId: string | null;
  factId: string | null;
  matchStatus: MobileKnowledgeAccessoryMatchStatus;
  confidenceScore: number | null;
  reasonAr: string;
  reasonEn: string;
  sourceRefs: string[];
  nextSafeAction: MobileKnowledgeAccessoryMatchNextAction;
}

export interface MobileKnowledgeAccessoryMatchGroups {
  governedCompatibleProducts: MobileKnowledgeAccessoryMatchItem[];
  candidateCatalogProducts: MobileKnowledgeAccessoryMatchItem[];
  universalCandidates: MobileKnowledgeAccessoryMatchItem[];
  missingRequiredAccessories: MobileKnowledgeAccessoryMatchItem[];
  conflicts: MobileKnowledgeAccessoryMatchItem[];
  unknownRequirements: MobileKnowledgeAccessoryMatchItem[];
}

export interface MobileKnowledgeGetAccessoryMatchesRequest {
  mobileDeviceProfileId: string;
  includeCandidates?: boolean;
  includeUniversalCandidates?: boolean;
  includeMissingRequirements?: boolean;
  includeUnknown?: boolean;
  includeRepairParts?: boolean;
  limit?: number;
}

export interface MobileKnowledgeAccessoryMatchesResponse {
  ok: true;
  mobileDeviceProfileId: string;
  deviceModelId: string | null;
  groups: MobileKnowledgeAccessoryMatchGroups;
  items: MobileKnowledgeAccessoryMatchItem[];
  warnings: string[];
}

export interface MobileKnowledgeGetAccessoryMatchingSummaryRequest {
  mobileDeviceProfileId: string;
  includeRepairParts?: boolean;
}

export interface MobileKnowledgeAccessoryMatchingSummaryResponse {
  ok: true;
  mobileDeviceProfileId: string;
  deviceModelId: string | null;
  governedCompatibleCount: number;
  candidateCount: number;
  universalCandidateCount: number;
  missingRequiredCount: number;
  conflictCount: number;
  unknownCount: number;
  hasCatalogCoverage: boolean;
  hasMissingOpportunities: boolean;
  hasUnsafeUnknowns: boolean;
  topReasons: string[];
  warnings: string[];
}

export interface MobileKnowledgeExplainAccessoryMatchRequest {
  mobileDeviceProfileId: string;
  productId?: string;
  requirementId?: string;
  factId?: string;
}

export interface MobileKnowledgeExplainAccessoryMatchResponse {
  ok: true;
  matchStatus: MobileKnowledgeAccessoryMatchStatus;
  explanationAr: string;
  explanationEn: string;
  sourceRefs: string[];
  confidenceScore: number | null;
  governedByCompatibilityStudio: boolean;
  requiresReview: boolean;
  nextSafeAction: MobileKnowledgeAccessoryMatchNextAction;
}
