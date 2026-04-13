import type { WalletTransferDirection } from './ipc-core.js';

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
