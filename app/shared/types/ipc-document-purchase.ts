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
