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
