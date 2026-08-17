import { db } from '../../db/database.js';
import { ACCOUNTING_POSTING_MAP } from '../financial-posting-rules.js';
import { roundMoney } from './shared.js';

export type TreasuryBalances = {
  walletBalanceTotal: number;
  cashboxBalanceTotal: number;
  mainCashboxBalanceTotal: number;
};

export type LedgerCoverageSnapshot = {
  entryCount: number;
  accountTypeCounts: Record<'wallet' | 'cashbox' | 'main_cashbox', number>;
  mismatchTotals: TreasuryBalances;
  allMatched: boolean;
};

export type OperationalLedgerTotals = {
  saleCashTotal: number;
  saleCardTotal: number;
  saleWalletTotal: number;
  repairCashTotal: number;
  repairCardTotal: number;
  repairWalletTotal: number;
  purchaseCashTotal: number;
  purchaseCardTotal: number;
  purchaseWalletTotal: number;
  expenseTotal: number;
};

export type OperationalLedgerCoverageSnapshot = {
  entryCount: number;
  mismatchTotals: OperationalLedgerTotals;
  allMatched: boolean;
};

export type PartnerLedgerTotals = {
  customerBalanceTotal: number;
  supplierBalanceTotal: number;
  saleCreditTotal: number;
  customerPaymentTotal: number;
  purchaseCreditTotal: number;
  purchasePaymentTotal: number;
  supplierReturnTotal: number;
};

export type PartnerLedgerCoverageSnapshot = {
  mismatchTotals: PartnerLedgerTotals;
  allMatched: boolean;
};


export type AccountingMapSnapshot = {
  supportedOperationCount: number;
  reversibleOperationCount: number;
  partnerLinkedOperationCount: number;
  unmappedEntryCount: number;
  unmappedEntries: Array<{ entityType: string; refType: string; count: number }>;
};
type FinancialControlSnapshot = {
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
};



function coerceTotals(row: Record<string, unknown> | undefined): TreasuryBalances {
  return {
    walletBalanceTotal: roundMoney(Number(row?.walletBalanceTotal ?? 0)),
    cashboxBalanceTotal: roundMoney(Number(row?.cashboxBalanceTotal ?? 0)),
    mainCashboxBalanceTotal: roundMoney(Number(row?.mainCashboxBalanceTotal ?? 0))
  };
}

function getCoveredTreasuryRefTypes() {
  const walletRefTypes = new Set<string>();
  const cashboxRefTypes = new Set<string>();
  const mainCashboxRefTypes = new Set<string>();

  for (const entry of ACCOUNTING_POSTING_MAP) {
    const refTypes = entry.refTypes ?? [];
    for (const impact of entry.treasuryImpact) {
      if (impact === 'wallet_in' || impact === 'wallet_out' || impact === 'transfer_between_treasury_accounts') {
        for (const refType of refTypes) walletRefTypes.add(refType);
      }
      if (impact === 'cashbox_in' || impact === 'cashbox_out' || impact === 'transfer_between_treasury_accounts') {
        for (const refType of refTypes) cashboxRefTypes.add(refType);
      }
      if (impact === 'transfer_between_treasury_accounts') {
        for (const refType of refTypes) mainCashboxRefTypes.add(refType);
      }
    }
  }

  return {
    wallet: [...walletRefTypes],
    cashbox: [...cashboxRefTypes],
    mainCashbox: [...mainCashboxRefTypes]
  };
}

function buildInClause(values: string[]) {
  if (values.length === 0) return { clause: "('')", params: [] as string[] };
  return {
    clause: `(${values.map(() => '?').join(', ')})`,
    params: values
  };
}


function coercePartnerTotals(row: Record<string, unknown> | undefined): PartnerLedgerTotals {
  return {
    customerBalanceTotal: roundMoney(Number(row?.customerBalanceTotal ?? 0)),
    supplierBalanceTotal: roundMoney(Number(row?.supplierBalanceTotal ?? 0)),
    saleCreditTotal: roundMoney(Number(row?.saleCreditTotal ?? 0)),
    customerPaymentTotal: roundMoney(Number(row?.customerPaymentTotal ?? 0)),
    purchaseCreditTotal: roundMoney(Number(row?.purchaseCreditTotal ?? 0)),
    purchasePaymentTotal: roundMoney(Number(row?.purchasePaymentTotal ?? 0)),
    supplierReturnTotal: roundMoney(Number(row?.supplierReturnTotal ?? 0))
  };
}

function coerceOperationalTotals(row: Record<string, unknown> | undefined): OperationalLedgerTotals {
  return {
    saleCashTotal: roundMoney(Number(row?.saleCashTotal ?? 0)),
    saleCardTotal: roundMoney(Number(row?.saleCardTotal ?? 0)),
    saleWalletTotal: roundMoney(Number(row?.saleWalletTotal ?? 0)),
    repairCashTotal: roundMoney(Number(row?.repairCashTotal ?? 0)),
    repairCardTotal: roundMoney(Number(row?.repairCardTotal ?? 0)),
    repairWalletTotal: roundMoney(Number(row?.repairWalletTotal ?? 0)),
    purchaseCashTotal: roundMoney(Number(row?.purchaseCashTotal ?? 0)),
    purchaseCardTotal: roundMoney(Number(row?.purchaseCardTotal ?? 0)),
    purchaseWalletTotal: roundMoney(Number(row?.purchaseWalletTotal ?? 0)),
    expenseTotal: roundMoney(Number(row?.expenseTotal ?? 0))
  };
}

export function getLegacyTreasuryBalances(): TreasuryBalances {
  const walletRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as walletBalanceTotal
    FROM wallet_transactions
  `).get() as Record<string, unknown> | undefined;
  const cashboxRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as cashboxBalanceTotal
    FROM cashbox_transactions
    WHERE cashbox_id NOT IN (SELECT id FROM cashboxes WHERE cashbox_kind = 'main')
  `).get() as Record<string, unknown> | undefined;
  const mainCashboxRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as mainCashboxBalanceTotal
    FROM main_cashbox_transactions
  `).get() as Record<string, unknown> | undefined;
  return coerceTotals({
    walletBalanceTotal: Number(walletRow?.walletBalanceTotal ?? 0),
    cashboxBalanceTotal: Number(cashboxRow?.cashboxBalanceTotal ?? 0),
    mainCashboxBalanceTotal: Number(mainCashboxRow?.mainCashboxBalanceTotal ?? 0)
  });
}

export function getCoveredLegacyTreasuryBalances(): TreasuryBalances {
  const coveredRefTypes = getCoveredTreasuryRefTypes();
  const walletInClause = buildInClause(coveredRefTypes.wallet);
  const cashboxInClause = buildInClause(coveredRefTypes.cashbox);
  const mainCashboxInClause = buildInClause(coveredRefTypes.mainCashbox);

  const walletRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as walletBalanceTotal
    FROM wallet_transactions
    WHERE ref_type IN ${walletInClause.clause}
  `).get(...walletInClause.params) as Record<string, unknown> | undefined;
  const cashboxRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as cashboxBalanceTotal
    FROM cashbox_transactions
    WHERE ref_type IN ${cashboxInClause.clause}
      AND cashbox_id NOT IN (SELECT id FROM cashboxes WHERE cashbox_kind = 'main')
  `).get(...cashboxInClause.params) as Record<string, unknown> | undefined;
  const mainCashboxRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) as mainCashboxBalanceTotal
    FROM main_cashbox_transactions
    WHERE ref_type IN ${mainCashboxInClause.clause}
  `).get(...mainCashboxInClause.params) as Record<string, unknown> | undefined;
  return coerceTotals({
    walletBalanceTotal: Number(walletRow?.walletBalanceTotal ?? 0),
    cashboxBalanceTotal: Number(cashboxRow?.cashboxBalanceTotal ?? 0),
    mainCashboxBalanceTotal: Number(mainCashboxRow?.mainCashboxBalanceTotal ?? 0)
  });
}

export function getLedgerTreasuryBalances(): TreasuryBalances {
  return coerceTotals(db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN account_type = 'wallet' THEN CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END ELSE 0 END), 0) as walletBalanceTotal,
      COALESCE(SUM(CASE WHEN account_type = 'cashbox' THEN CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END ELSE 0 END), 0) as cashboxBalanceTotal,
      COALESCE(SUM(CASE WHEN account_type = 'main_cashbox' THEN CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END ELSE 0 END), 0) as mainCashboxBalanceTotal
    FROM financial_ledger_entries
  `).get() as Record<string, unknown> | undefined);
}

export function getLedgerCoverageSnapshot(): LedgerCoverageSnapshot {
  const entryRow = db.prepare(`SELECT COUNT(*) as count FROM financial_ledger_entries`).get() as { count: number } | undefined;
  const accountTypeRows = db.prepare(`
    SELECT account_type as accountType, COUNT(*) as count
    FROM financial_ledger_entries
    GROUP BY account_type
  `).all() as Array<{ accountType: 'wallet' | 'cashbox' | 'main_cashbox'; count: number }>;

  const counts: Record<'wallet' | 'cashbox' | 'main_cashbox', number> = {
    wallet: 0,
    cashbox: 0,
    main_cashbox: 0
  };
  for (const row of accountTypeRows) {
    if (row.accountType in counts) counts[row.accountType] = Number(row.count ?? 0);
  }

  const legacy = getCoveredLegacyTreasuryBalances();
  const ledger = getLedgerTreasuryBalances();
  const mismatchTotals = {
    walletBalanceTotal: roundMoney(ledger.walletBalanceTotal - legacy.walletBalanceTotal),
    cashboxBalanceTotal: roundMoney(ledger.cashboxBalanceTotal - legacy.cashboxBalanceTotal),
    mainCashboxBalanceTotal: roundMoney(ledger.mainCashboxBalanceTotal - legacy.mainCashboxBalanceTotal)
  };

  return {
    entryCount: Number(entryRow?.count ?? 0),
    accountTypeCounts: counts,
    mismatchTotals,
    allMatched: Math.abs(mismatchTotals.walletBalanceTotal) < 0.01
      && Math.abs(mismatchTotals.cashboxBalanceTotal) < 0.01
      && Math.abs(mismatchTotals.mainCashboxBalanceTotal) < 0.01
  };
}

export function getPreferredTreasuryBalances(): TreasuryBalances {
  const legacy = getLegacyTreasuryBalances();
  const ledger = getLedgerTreasuryBalances();
  const coverage = getLedgerCoverageSnapshot();

  return {
    walletBalanceTotal: coverage.accountTypeCounts.wallet > 0 && Math.abs(coverage.mismatchTotals.walletBalanceTotal) < 0.01 ? ledger.walletBalanceTotal : legacy.walletBalanceTotal,
    cashboxBalanceTotal: coverage.accountTypeCounts.cashbox > 0 && Math.abs(coverage.mismatchTotals.cashboxBalanceTotal) < 0.01 ? ledger.cashboxBalanceTotal : legacy.cashboxBalanceTotal,
    mainCashboxBalanceTotal: coverage.accountTypeCounts.main_cashbox > 0 && Math.abs(coverage.mismatchTotals.mainCashboxBalanceTotal) < 0.01 ? ledger.mainCashboxBalanceTotal : legacy.mainCashboxBalanceTotal
  };
}

export function getLegacyOperationalLedgerTotals(): OperationalLedgerTotals {
  const saleRows = db.prepare(`
    SELECT method, COALESCE(SUM(amount), 0) as total
    FROM sale_payments
    GROUP BY method
  `).all() as Array<{ method: string; total: number }>;
  const repairRows = db.prepare(`
    SELECT method, COALESCE(SUM(amount), 0) as total
    FROM repair_payments
    GROUP BY method
  `).all() as Array<{ method: string; total: number }>;
  const purchaseRows = db.prepare(`
    SELECT method, COALESCE(SUM(amount), 0) as total
    FROM purchase_payments
    GROUP BY method
  `).all() as Array<{ method: string; total: number }>;
  const expensesRow = db.prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM expenses`).get() as { total: number } | undefined;

  const saleMap = new Map(saleRows.map((row) => [row.method, Number(row.total ?? 0)]));
  const repairMap = new Map(repairRows.map((row) => [row.method, Number(row.total ?? 0)]));
  const purchaseMap = new Map(purchaseRows.map((row) => [row.method, Number(row.total ?? 0)]));

  return coerceOperationalTotals({
    saleCashTotal: saleMap.get('cash') ?? 0,
    saleCardTotal: saleMap.get('card') ?? 0,
    saleWalletTotal: saleMap.get('wallet') ?? 0,
    repairCashTotal: repairMap.get('cash') ?? 0,
    repairCardTotal: repairMap.get('card') ?? 0,
    repairWalletTotal: repairMap.get('wallet') ?? 0,
    purchaseCashTotal: purchaseMap.get('cash') ?? 0,
    purchaseCardTotal: purchaseMap.get('card') ?? 0,
    purchaseWalletTotal: purchaseMap.get('wallet') ?? 0,
    expenseTotal: Number(expensesRow?.total ?? 0)
  });
}

export function getLedgerOperationalTotals(): OperationalLedgerTotals {
  return coerceOperationalTotals(db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN entity_type = 'sale_payment' AND account_type = 'cashbox' AND ref_type = 'sale' THEN net_amount ELSE 0 END), 0) as saleCashTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'sale_payment' AND account_type = 'cashbox' AND ref_type = 'sale-card' THEN net_amount ELSE 0 END), 0) as saleCardTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'sale_payment' AND account_type = 'wallet' THEN net_amount ELSE 0 END), 0) as saleWalletTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'repair_payment' AND account_type = 'cashbox' AND ref_type = 'repair_payment' THEN net_amount ELSE 0 END), 0) as repairCashTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'repair_payment' AND account_type = 'cashbox' AND ref_type = 'repair-card' THEN net_amount ELSE 0 END), 0) as repairCardTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'repair_payment' AND account_type = 'wallet' THEN net_amount ELSE 0 END), 0) as repairWalletTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'purchase_payment' AND account_type = 'cashbox' AND ref_type = 'purchase_payment' THEN net_amount ELSE 0 END), 0) as purchaseCashTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'purchase_payment' AND account_type = 'cashbox' AND ref_type = 'purchase_payment_card' THEN net_amount ELSE 0 END), 0) as purchaseCardTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'purchase_payment' AND account_type = 'wallet' THEN net_amount ELSE 0 END), 0) as purchaseWalletTotal,
      COALESCE(SUM(CASE WHEN entity_type = 'expense' AND account_type = 'cashbox' THEN net_amount ELSE 0 END), 0) as expenseTotal
    FROM financial_ledger_entries
  `).get() as Record<string, unknown> | undefined);
}

export function getOperationalLedgerCoverageSnapshot(): OperationalLedgerCoverageSnapshot {
  const entryRow = db.prepare(`
    SELECT COUNT(*) as count
    FROM financial_ledger_entries
    WHERE entity_type IN ('sale_payment', 'repair_payment', 'purchase_payment', 'expense')
  `).get() as { count: number } | undefined;
  const legacy = getLegacyOperationalLedgerTotals();
  const ledger = getLedgerOperationalTotals();
  const mismatchTotals: OperationalLedgerTotals = {
    saleCashTotal: roundMoney(ledger.saleCashTotal - legacy.saleCashTotal),
    saleCardTotal: roundMoney(ledger.saleCardTotal - legacy.saleCardTotal),
    saleWalletTotal: roundMoney(ledger.saleWalletTotal - legacy.saleWalletTotal),
    repairCashTotal: roundMoney(ledger.repairCashTotal - legacy.repairCashTotal),
    repairCardTotal: roundMoney(ledger.repairCardTotal - legacy.repairCardTotal),
    repairWalletTotal: roundMoney(ledger.repairWalletTotal - legacy.repairWalletTotal),
    purchaseCashTotal: roundMoney(ledger.purchaseCashTotal - legacy.purchaseCashTotal),
    purchaseCardTotal: roundMoney(ledger.purchaseCardTotal - legacy.purchaseCardTotal),
    purchaseWalletTotal: roundMoney(ledger.purchaseWalletTotal - legacy.purchaseWalletTotal),
    expenseTotal: roundMoney(ledger.expenseTotal - legacy.expenseTotal)
  };
  const allMatched = Object.values(mismatchTotals).every((value) => Math.abs(value) < 0.01);
  return {
    entryCount: Number(entryRow?.count ?? 0),
    mismatchTotals,
    allMatched
  };
}

export function getPreferredOperationalLedgerTotals(): OperationalLedgerTotals {
  const legacy = getLegacyOperationalLedgerTotals();
  const ledger = getLedgerOperationalTotals();
  const coverage = getOperationalLedgerCoverageSnapshot();
  return {
    saleCashTotal: Math.abs(coverage.mismatchTotals.saleCashTotal) < 0.01 ? ledger.saleCashTotal : legacy.saleCashTotal,
    saleCardTotal: Math.abs(coverage.mismatchTotals.saleCardTotal) < 0.01 ? ledger.saleCardTotal : legacy.saleCardTotal,
    saleWalletTotal: Math.abs(coverage.mismatchTotals.saleWalletTotal) < 0.01 ? ledger.saleWalletTotal : legacy.saleWalletTotal,
    repairCashTotal: Math.abs(coverage.mismatchTotals.repairCashTotal) < 0.01 ? ledger.repairCashTotal : legacy.repairCashTotal,
    repairCardTotal: Math.abs(coverage.mismatchTotals.repairCardTotal) < 0.01 ? ledger.repairCardTotal : legacy.repairCardTotal,
    repairWalletTotal: Math.abs(coverage.mismatchTotals.repairWalletTotal) < 0.01 ? ledger.repairWalletTotal : legacy.repairWalletTotal,
    purchaseCashTotal: Math.abs(coverage.mismatchTotals.purchaseCashTotal) < 0.01 ? ledger.purchaseCashTotal : legacy.purchaseCashTotal,
    purchaseCardTotal: Math.abs(coverage.mismatchTotals.purchaseCardTotal) < 0.01 ? ledger.purchaseCardTotal : legacy.purchaseCardTotal,
    purchaseWalletTotal: Math.abs(coverage.mismatchTotals.purchaseWalletTotal) < 0.01 ? ledger.purchaseWalletTotal : legacy.purchaseWalletTotal,
    expenseTotal: Math.abs(coverage.mismatchTotals.expenseTotal) < 0.01 ? ledger.expenseTotal : legacy.expenseTotal
  };
}


export function getLegacyPartnerLedgerTotals(): PartnerLedgerTotals {
  const customerRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'debit' THEN amount ELSE -amount END), 0) as customerBalanceTotal,
      COALESCE(SUM(CASE WHEN ref_type = 'customer_payment' AND entry_type = 'credit' THEN amount ELSE 0 END), 0) as customerPaymentTotal
    FROM customer_ledgers
  `).get() as Record<string, unknown> | undefined;
  const supplierRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE -amount END), 0) as supplierBalanceTotal,
      COALESCE(SUM(CASE WHEN ref_type = 'purchase_payment' AND entry_type = 'debit' THEN amount ELSE 0 END), 0) as purchasePaymentLedgerTotal,
      COALESCE(SUM(CASE WHEN ref_type = 'supplier_return' AND entry_type = 'debit' THEN amount ELSE 0 END), 0) as supplierReturnLedgerTotal
    FROM supplier_ledgers
  `).get() as Record<string, unknown> | undefined;
  const saleCreditRow = db.prepare(`SELECT COALESCE(SUM(amount), 0) as saleCreditTotal FROM sale_payments WHERE method = 'credit'`).get() as { saleCreditTotal: number } | undefined;
  const purchaseCreditRow = db.prepare(`SELECT COALESCE(SUM(total), 0) as purchaseCreditTotal FROM purchases WHERE status = 'posted'`).get() as { purchaseCreditTotal: number } | undefined;
  const purchasePaymentRow = db.prepare(`SELECT COALESCE(SUM(amount), 0) as purchasePaymentTotal FROM purchase_payments`).get() as { purchasePaymentTotal: number } | undefined;
  const supplierReturnRow = db.prepare(`SELECT COALESCE(SUM(total), 0) as supplierReturnTotal FROM supplier_returns`).get() as { supplierReturnTotal: number } | undefined;

  return coercePartnerTotals({
    customerBalanceTotal: Number(customerRow?.customerBalanceTotal ?? 0),
    supplierBalanceTotal: Number(supplierRow?.supplierBalanceTotal ?? 0),
    saleCreditTotal: Number(saleCreditRow?.saleCreditTotal ?? 0),
    customerPaymentTotal: Number(customerRow?.customerPaymentTotal ?? 0),
    purchaseCreditTotal: Number(purchaseCreditRow?.purchaseCreditTotal ?? 0),
    purchasePaymentTotal: Number(purchasePaymentRow?.purchasePaymentTotal ?? 0),
    supplierReturnTotal: Number(supplierReturnRow?.supplierReturnTotal ?? 0)
  });
}

export function getActualPartnerLedgerTotals(): PartnerLedgerTotals {
  const customerBalanceRow = db.prepare(`SELECT COALESCE(SUM(balance), 0) as customerBalanceTotal FROM customers`).get() as { customerBalanceTotal: number } | undefined;
  const supplierBalanceRow = db.prepare(`SELECT COALESCE(SUM(balance), 0) as supplierBalanceTotal FROM suppliers`).get() as { supplierBalanceTotal: number } | undefined;
  const customerLedgerRow = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN ref_type = 'sale' AND entry_type = 'debit' THEN amount ELSE 0 END), 0) as saleCreditTotal
    FROM customer_ledgers
  `).get() as { saleCreditTotal: number } | undefined;
  const financialLedgerRow = db.prepare(`
    SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN net_amount ELSE -net_amount END), 0) as customerPaymentTotal
    FROM financial_ledger_entries
    WHERE entity_type = 'customer_payment'
  `).get() as { customerPaymentTotal: number } | undefined;
  const supplierLedgerRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN ref_type = 'purchase' AND entry_type = 'credit' THEN amount ELSE 0 END), 0) as purchaseCreditTotal,
      COALESCE(SUM(CASE WHEN ref_type = 'purchase_payment' AND entry_type = 'debit' THEN amount ELSE 0 END), 0) as purchasePaymentTotal,
      COALESCE(SUM(CASE WHEN ref_type = 'supplier_return' AND entry_type = 'debit' THEN amount ELSE 0 END), 0) as supplierReturnTotal
    FROM supplier_ledgers
  `).get() as Record<string, unknown> | undefined;

  return coercePartnerTotals({
    customerBalanceTotal: Number(customerBalanceRow?.customerBalanceTotal ?? 0),
    supplierBalanceTotal: Number(supplierBalanceRow?.supplierBalanceTotal ?? 0),
    saleCreditTotal: Number(customerLedgerRow?.saleCreditTotal ?? 0),
    customerPaymentTotal: Number(financialLedgerRow?.customerPaymentTotal ?? 0),
    purchaseCreditTotal: Number(supplierLedgerRow?.purchaseCreditTotal ?? 0),
    purchasePaymentTotal: Number(supplierLedgerRow?.purchasePaymentTotal ?? 0),
    supplierReturnTotal: Number(supplierLedgerRow?.supplierReturnTotal ?? 0)
  });
}

export function getPartnerLedgerCoverageSnapshot(): PartnerLedgerCoverageSnapshot {
  const legacy = getLegacyPartnerLedgerTotals();
  const actual = getActualPartnerLedgerTotals();
  const mismatchTotals: PartnerLedgerTotals = {
    customerBalanceTotal: roundMoney(actual.customerBalanceTotal - legacy.customerBalanceTotal),
    supplierBalanceTotal: roundMoney(actual.supplierBalanceTotal - legacy.supplierBalanceTotal),
    saleCreditTotal: roundMoney(actual.saleCreditTotal - legacy.saleCreditTotal),
    customerPaymentTotal: roundMoney(actual.customerPaymentTotal - legacy.customerPaymentTotal),
    purchaseCreditTotal: roundMoney(actual.purchaseCreditTotal - legacy.purchaseCreditTotal),
    purchasePaymentTotal: roundMoney(actual.purchasePaymentTotal - legacy.purchasePaymentTotal),
    supplierReturnTotal: roundMoney(actual.supplierReturnTotal - legacy.supplierReturnTotal)
  };
  return {
    mismatchTotals,
    allMatched: Object.values(mismatchTotals).every((value) => Math.abs(value) < 0.01)
  };
}


export function getAccountingMapSnapshot(): AccountingMapSnapshot {
  const distinctRows = db.prepare(`
    SELECT entity_type as entityType, ref_type as refType, COUNT(*) as count
    FROM financial_ledger_entries
    GROUP BY entity_type, ref_type
    ORDER BY count DESC, entityType ASC, refType ASC
  `).all() as Array<{ entityType: string; refType: string; count: number }>;

  const knownPairs = new Set<string>();
  for (const entry of ACCOUNTING_POSTING_MAP) {
    for (const entityType of entry.entityTypes) {
      for (const refType of entry.refTypes) {
        knownPairs.add(`${entityType}::${refType}`);
      }
    }
  }

  const unmappedEntries = distinctRows
    .filter((row) => !knownPairs.has(`${row.entityType}::${row.refType}`))
    .map((row) => ({
      entityType: String(row.entityType ?? ''),
      refType: String(row.refType ?? ''),
      count: Number(row.count ?? 0)
    }));

  return {
    supportedOperationCount: ACCOUNTING_POSTING_MAP.length,
    reversibleOperationCount: ACCOUNTING_POSTING_MAP.filter((entry) => entry.reversal.mode !== 'none').length,
    partnerLinkedOperationCount: ACCOUNTING_POSTING_MAP.filter((entry) => entry.partnerLedger.side !== 'none').length,
    unmappedEntryCount: unmappedEntries.reduce((sum, row) => sum + row.count, 0),
    unmappedEntries: unmappedEntries.slice(0, 20)
  };
}


export function getFinancialControlSnapshot(): FinancialControlSnapshot {
  const actionRows = db.prepare(`
    SELECT action_kind as actionKind, status, COUNT(*) as count
    FROM financial_control_actions
    GROUP BY action_kind, status
  `).all() as Array<{ actionKind: string; status: string; count: number }>;
  const adjustmentRow = db.prepare(`SELECT COALESCE(SUM(amount), 0) as adjustmentAmountTotal FROM financial_adjustments`).get() as { adjustmentAmountTotal: number } | undefined;
  const walletTransferRows = db.prepare(`
    SELECT status, COUNT(*) as count
    FROM wallet_transfer_operations
    GROUP BY status
  `).all() as Array<{ status: string; count: number }>;
  const serviceMachineRows = db.prepare(`
    SELECT status, COUNT(*) as count
    FROM service_machine_transactions
    GROUP BY status
  `).all() as Array<{ status: string; count: number }>;

  const actionCount = (actionKind: string, status: string) => Number(actionRows.find((row) => row.actionKind === actionKind && row.status === status)?.count ?? 0);
  const walletTransferCount = (status: string) => Number(walletTransferRows.find((row) => row.status === status)?.count ?? 0);
  const serviceMachineCount = (status: string) => Number(serviceMachineRows.find((row) => row.status === status)?.count ?? 0);

  return {
    supportedReversalRules: 2,
    executedReversals: actionCount('reversal', 'executed'),
    skippedReversals: actionCount('reversal', 'skipped'),
    executedReconciliations: actionCount('reconciliation', 'executed'),
    skippedReconciliations: actionCount('reconciliation', 'skipped'),
    executedAdjustments: actionCount('adjustment', 'executed'),
    adjustmentAmountTotal: roundMoney(Number(adjustmentRow?.adjustmentAmountTotal ?? 0)),
    postedWalletTransfers: walletTransferCount('posted'),
    reversedWalletTransfers: walletTransferCount('reversed'),
    postedServiceMachineTransactions: serviceMachineCount('posted'),
    reversedServiceMachineTransactions: serviceMachineCount('reversed')
  };
}
