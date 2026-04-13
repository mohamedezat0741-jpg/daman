import { db } from '../db/database.js';

export type DrawerSessionContext = {
  sessionId: string;
  cashboxId: string;
  openingAmount: number;
  openedAt: string;
  closedAt?: string | null;
};

export type DrawerBalanceBreakdown = {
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
};

function round2(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function buildDrawerBreakdown(session: DrawerSessionContext): DrawerBalanceBreakdown {
  const params: Array<string> = [session.cashboxId, session.openedAt];
  let closedClause = '';
  if (session.closedAt) {
    closedClause = ' AND fle.created_at <= ?';
    params.push(session.closedAt);
  }

  const rows = db.prepare(`
    SELECT
      fle.direction as direction,
      fle.entity_type as entityType,
      fle.ref_type as refType,
      fle.counterparty_account_type as counterpartyAccountType,
      fle.metadata_json as metadataJson,
      fle.net_amount as netAmount
    FROM financial_ledger_entries fle
    WHERE fle.account_type = 'cashbox'
      AND fle.account_id = ?
      AND fle.created_at >= ?
      ${closedClause}
      AND fle.ref_type != 'financial_adjustment'
  `).all(...params) as Array<{
    direction: 'in' | 'out';
    entityType: string;
    refType: string;
    counterpartyAccountType?: string | null;
    metadataJson?: string | null;
    netAmount: number;
  }>;

  const breakdown: DrawerBalanceBreakdown = {
    openingAmount: round2(session.openingAmount),
    cashSalesIn: 0,
    repairCollectionsIn: 0,
    customerPaymentsIn: 0,
    supplierReturnsIn: 0,
    transfersIn: 0,
    purchasePaymentsOut: 0,
    returnRefundsOut: 0,
    expensesOut: 0,
    transfersOut: 0,
    otherIn: 0,
    otherOut: 0,
    inflows: 0,
    outflows: 0,
    expectedAmount: round2(session.openingAmount)
  };

  for (const row of rows) {
    const amount = round2(Number(row.netAmount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    if (row.direction === 'in') breakdown.inflows = round2(breakdown.inflows + amount);
    else breakdown.outflows = round2(breakdown.outflows + amount);

    const isTransfer = ['wallet', 'main_cashbox', 'cashbox'].includes(String(row.counterpartyAccountType ?? '')) || row.entityType === 'wallet_transfer' || row.entityType === 'main_cashbox_transfer';
    if (row.direction === 'in') {
      if (row.entityType === 'sale_payment') breakdown.cashSalesIn = round2(breakdown.cashSalesIn + amount);
      else if (row.entityType === 'repair_payment') breakdown.repairCollectionsIn = round2(breakdown.repairCollectionsIn + amount);
      else if (row.entityType === 'customer_payment') breakdown.customerPaymentsIn = round2(breakdown.customerPaymentsIn + amount);
      else if (row.entityType === 'supplier_return') breakdown.supplierReturnsIn = round2(breakdown.supplierReturnsIn + amount);
      else if (isTransfer) breakdown.transfersIn = round2(breakdown.transfersIn + amount);
      else breakdown.otherIn = round2(breakdown.otherIn + amount);
    } else {
      if (row.entityType === 'purchase_payment') breakdown.purchasePaymentsOut = round2(breakdown.purchasePaymentsOut + amount);
      else if (row.entityType === 'return') breakdown.returnRefundsOut = round2(breakdown.returnRefundsOut + amount);
      else if (row.entityType === 'expense') breakdown.expensesOut = round2(breakdown.expensesOut + amount);
      else if (isTransfer) breakdown.transfersOut = round2(breakdown.transfersOut + amount);
      else breakdown.otherOut = round2(breakdown.otherOut + amount);
    }
  }

  breakdown.expectedAmount = round2(breakdown.openingAmount + breakdown.inflows - breakdown.outflows);
  return breakdown;
}
