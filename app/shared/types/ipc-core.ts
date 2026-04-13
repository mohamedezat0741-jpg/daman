import type { ArchiveDocumentDetail, InvoiceArchiveDocumentRow, PurchaseDetailsPayload, SupplierStatementPayload } from './ipc-document-purchase.js';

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
