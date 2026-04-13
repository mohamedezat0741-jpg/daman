import { db } from '../../db/database.js';
import { roundMoney } from './shared.js';
import { getAccountingMapSnapshot, getLedgerCoverageSnapshot, getPreferredTreasuryBalances, getLegacyTreasuryBalances, getLedgerTreasuryBalances, getPreferredOperationalLedgerTotals, getOperationalLedgerCoverageSnapshot, getPartnerLedgerCoverageSnapshot, getFinancialControlSnapshot } from './ledger-overview.js';

type ConsistencyOverview = {
  buckets: unknown[];
  mismatchCount: number;
  allConsistent: boolean;
};


export function getFinanceOverviewData() {
  const salesTotal = (db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM sales WHERE status = 'posted'`).get() as { total: number }).total ?? 0;
  const salesDiscountTotal = (db.prepare(`SELECT COALESCE(SUM(discount_total), 0) as total FROM sales WHERE status = 'posted'`).get() as { total: number }).total ?? 0;
  const returnsTotal = (db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM returns`).get() as { total: number }).total ?? 0;
  const operationalLedgerTotals = getPreferredOperationalLedgerTotals();
  const expensesTotal = operationalLedgerTotals.expenseTotal;
  const commissionsTotal = (db.prepare(`SELECT COALESCE(SUM(commission_amount), 0) as total FROM sales_staff_commissions`).get() as { total: number }).total ?? 0;
  const purchasesTotal = (db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM purchases WHERE status = 'posted'`).get() as { total: number }).total ?? 0;
  const supplierReturnsTotal = (db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM supplier_returns`).get() as { total: number }).total ?? 0;
  const inventoryCostEstimate = (db.prepare(`SELECT COALESCE(SUM(si.qty * COALESCE(p.cost_price, 0)), 0) as total FROM sale_items si JOIN products p ON p.id = si.product_id JOIN sales s ON s.id = si.sale_id WHERE s.status = 'posted'`).get() as { total: number }).total ?? 0;
  const customerReceivables = (db.prepare(`SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) as total FROM customers`).get() as { total: number }).total ?? 0;
  const supplierPayables = (db.prepare(`SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) as total FROM suppliers`).get() as { total: number }).total ?? 0;

  const grossSales = roundMoney(salesTotal - returnsTotal);
  const grossProfit = roundMoney(grossSales - inventoryCostEstimate);
  const netProfit = roundMoney(grossProfit - expensesTotal - commissionsTotal);

  const serviceMachineCashFlow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN direction = 'in' AND ref_type IN ('wallet_cash_transfer','wallet_cash_transfer_reversal','service_machine_sale') THEN amount ELSE 0 END), 0) as inflows,
      COALESCE(SUM(CASE WHEN direction = 'out' AND ref_type IN ('wallet_cash_transfer','wallet_cash_transfer_reversal','service_machine_topup','service_machine_settlement') THEN amount ELSE 0 END), 0) as outflows
    FROM cashbox_transactions
  `).get() as { inflows: number; outflows: number };
  const cashInflows = roundMoney(operationalLedgerTotals.saleCashTotal + operationalLedgerTotals.saleCardTotal + operationalLedgerTotals.repairCashTotal + operationalLedgerTotals.repairCardTotal + Number(serviceMachineCashFlow.inflows ?? 0));
  const cashOutflows = roundMoney(operationalLedgerTotals.expenseTotal + operationalLedgerTotals.purchaseCashTotal + operationalLedgerTotals.purchaseCardTotal + Number(serviceMachineCashFlow.outflows ?? 0));

  const expenseBreakdown = db.prepare(`
    SELECT ec.name as categoryName, COALESCE(SUM(e.amount), 0) as total
    FROM expense_categories ec
    LEFT JOIN expenses e ON e.category_id = ec.id
    GROUP BY ec.id, ec.name
    HAVING total > 0
    ORDER BY total DESC, ec.name ASC
    LIMIT 20
  `).all();

  const salesByUser = db.prepare(`
    SELECT u.full_name as userName, COUNT(s.id) as invoices, COALESCE(SUM(s.total), 0) as total
    FROM users u
    LEFT JOIN sales s ON s.user_id = u.id AND s.status = 'posted'
    GROUP BY u.id, u.full_name
    HAVING invoices > 0 OR total > 0
    ORDER BY total DESC, u.full_name ASC
    LIMIT 20
  `).all();

  const profitabilityByProduct = db.prepare(`
    SELECT
      si.product_id as productId,
      si.name_snapshot as name,
      SUM(si.qty) as qty,
      COALESCE(SUM(si.line_total), 0) as revenue,
      COALESCE(SUM(si.qty * COALESCE(p.cost_price, 0)), 0) as estimatedCost,
      COALESCE(SUM(si.line_total), 0) - COALESCE(SUM(si.qty * COALESCE(p.cost_price, 0)), 0) as estimatedProfit
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id AND s.status = 'posted'
    LEFT JOIN products p ON p.id = si.product_id
    GROUP BY si.product_id, si.name_snapshot
    ORDER BY estimatedProfit DESC, revenue DESC
    LIMIT 25
  `).all();

  const periodBreakdown = db.prepare(`
    SELECT substr(created_at, 1, 7) as period,
           COUNT(*) as invoices,
           COALESCE(SUM(total), 0) as salesTotal
    FROM sales
    WHERE status = 'posted'
    GROUP BY substr(created_at, 1, 7)
    ORDER BY period DESC
    LIMIT 12
  `).all() as Array<{ period: string; invoices: number; salesTotal: number }>;

  const monthlyExpensesRows = db.prepare(`
    SELECT substr(created_at, 1, 7) as period, COALESCE(SUM(amount), 0) as total
    FROM expenses
    GROUP BY substr(created_at, 1, 7)
  `).all() as Array<{ period: string; total: number }>;
  const monthlyReturnsRows = db.prepare(`
    SELECT substr(created_at, 1, 7) as period, COALESCE(SUM(total), 0) as total
    FROM returns
    GROUP BY substr(created_at, 1, 7)
  `).all() as Array<{ period: string; total: number }>;
  const salesCostRows = db.prepare(`
    SELECT substr(s.created_at, 1, 7) as period,
           COALESCE(SUM(si.qty * COALESCE(p.cost_price, 0)), 0) as total
    FROM sales s
    JOIN sale_items si ON si.sale_id = s.id
    LEFT JOIN products p ON p.id = si.product_id
    WHERE s.status = 'posted'
    GROUP BY substr(s.created_at, 1, 7)
  `).all() as Array<{ period: string; total: number }>;

  const salesByPeriodMap = new Map((periodBreakdown ?? []).map((row) => [row.period, Number(row.salesTotal ?? 0)]));
  const expenseMap = new Map((monthlyExpensesRows ?? []).map((row) => [row.period, Number(row.total ?? 0)]));
  const returnMap = new Map((monthlyReturnsRows ?? []).map((row) => [row.period, Number(row.total ?? 0)]));
  const costMap = new Map((salesCostRows ?? []).map((row) => [row.period, Number(row.total ?? 0)]));
  const allPeriods = Array.from(new Set([
    ...periodBreakdown.map((row) => row.period),
    ...monthlyExpensesRows.map((row) => row.period),
    ...monthlyReturnsRows.map((row) => row.period),
    ...salesCostRows.map((row) => row.period)
  ])).sort().reverse().slice(0, 12);

  const monthlyPnl = allPeriods.map((period) => {
    const sales = roundMoney(salesByPeriodMap.get(period) ?? 0);
    const returns = roundMoney(returnMap.get(period) ?? 0);
    const netSales = roundMoney(sales - returns);
    const cost = roundMoney(costMap.get(period) ?? 0);
    const gross = roundMoney(netSales - cost);
    const expenses = roundMoney(expenseMap.get(period) ?? 0);
    const net = roundMoney(gross - expenses);
    return { period, sales, returns, netSales, cost, gross, expenses, net };
  });

  const postedSalesInvoiceCount = periodBreakdown.reduce((sum, row) => sum + Number(row.invoices ?? 0), 0);
  const averageInvoice = roundMoney(postedSalesInvoiceCount > 0 ? salesTotal / postedSalesInvoiceCount : 0);
  const grossMarginPct = grossSales > 0 ? roundMoney((grossProfit / grossSales) * 100) : 0;
  const netMarginPct = grossSales > 0 ? roundMoney((netProfit / grossSales) * 100) : 0;
  const expenseRatioPct = grossSales > 0 ? roundMoney((expensesTotal / grossSales) * 100) : 0;
  const commissionRatioPct = grossSales > 0 ? roundMoney((commissionsTotal / grossSales) * 100) : 0;
  const operatingBreakevenSales = roundMoney(expensesTotal + commissionsTotal + inventoryCostEstimate);
  const treasuryBalances = getPreferredTreasuryBalances();
  const legacyTreasuryBalances = getLegacyTreasuryBalances();
  const ledgerTreasuryBalances = getLedgerTreasuryBalances();
  const ledgerCoverage = getLedgerCoverageSnapshot();
  const operationalLedgerCoverage = getOperationalLedgerCoverageSnapshot();
  const partnerLedgerCoverage = getPartnerLedgerCoverageSnapshot();
  const accountingMapSnapshot = getAccountingMapSnapshot();
  const financialControlSnapshot = getFinancialControlSnapshot();

  return {
    salesTotal,
    salesDiscountTotal,
    returnsTotal,
    expensesTotal,
    commissionsTotal,
    purchasesTotal,
    supplierReturnsTotal,
    inventoryCostEstimate,
    grossSales,
    grossProfit,
    netProfit,
    cashInflows,
    cashOutflows,
    netCashFlow: roundMoney(cashInflows - cashOutflows),
    customerReceivables,
    supplierPayables,
    ...treasuryBalances,
    averageInvoice,
    grossMarginPct,
    netMarginPct,
    expenseRatioPct,
    commissionRatioPct,
    operatingBreakevenSales,
    expenseBreakdown,
    salesByUser,
    profitabilityByProduct,
    periodBreakdown,
    monthlyPnl,
    treasuryBalances,
    legacyTreasuryBalances,
    ledgerTreasuryBalances,
    ledgerCoverage,
    operationalLedgerCoverage,
    partnerLedgerCoverage,
    accountingMapSnapshot,
    financialControlSnapshot
  };
}

export function getReportsOverviewData(consistency: ConsistencyOverview) {
  const salesSummary = db.prepare(`
    SELECT COUNT(*) as salesCount, COALESCE(SUM(total), 0) as salesTotal
    FROM sales
  `).get() as { salesCount: number; salesTotal: number };

  const returnsSummary = db.prepare(`
    SELECT COUNT(*) as returnsCount, COALESCE(SUM(total), 0) as returnsTotal
    FROM returns
  `).get() as { returnsCount: number; returnsTotal: number };

  const operationalLedgerTotals = getPreferredOperationalLedgerTotals();
  const expensesSummary = { expensesTotal: operationalLedgerTotals.expenseTotal };
  const commissionsSummary = db.prepare(`SELECT COALESCE(SUM(commission_amount), 0) as commissionsTotal FROM sales_staff_commissions`).get() as { commissionsTotal: number };
  const repairPaymentsSummary = { repairPaymentsTotal: roundMoney(operationalLedgerTotals.repairCashTotal + operationalLedgerTotals.repairCardTotal + operationalLedgerTotals.repairWalletTotal) };
  const repairPaymentMethods = db.prepare(`
    SELECT method, COALESCE(SUM(amount), 0) as total
    FROM repair_payments
    GROUP BY method
    ORDER BY total DESC
  `).all();
  const repairsSummary = db.prepare(`
    SELECT COUNT(*) as repairsCount,
           COALESCE(SUM(estimated_cost), 0) as repairsEstimatedTotal,
           COALESCE(SUM(estimated_cost), 0) - ? as repairsOutstandingTotal
    FROM repairs
  `).get(roundMoney(operationalLedgerTotals.repairCashTotal + operationalLedgerTotals.repairCardTotal + operationalLedgerTotals.repairWalletTotal)) as { repairsCount: number; repairsEstimatedTotal: number; repairsOutstandingTotal: number };
  const customerSummary = db.prepare(`SELECT COALESCE(SUM(balance), 0) as customerBalanceTotal FROM customers`).get() as { customerBalanceTotal: number };
  const supplierSummary = db.prepare(`SELECT COALESCE(SUM(balance), 0) as supplierBalanceTotal FROM suppliers`).get() as { supplierBalanceTotal: number };
  const treasuryBalances = getPreferredTreasuryBalances();
  const ledgerCoverage = getLedgerCoverageSnapshot();
  const operationalLedgerCoverage = getOperationalLedgerCoverageSnapshot();
  const partnerLedgerCoverage = getPartnerLedgerCoverageSnapshot();
  const accountingMapSnapshot = getAccountingMapSnapshot();
  const financialControlSnapshot = getFinancialControlSnapshot();

  const topProducts = db.prepare(`
    SELECT name_snapshot as name, SUM(qty) as qty, SUM(line_total) as total
    FROM sale_items
    GROUP BY name_snapshot
    ORDER BY qty DESC
    LIMIT 5
  `).all();

  const lowStock = db.prepare(`
    SELECT p.name, p.sku, COALESCE(ib.qty_on_hand, 0) as qtyOnHand, p.min_stock as minStock
    FROM products p
    LEFT JOIN inventory_balances ib ON ib.product_id = p.id
    WHERE COALESCE(ib.qty_on_hand, 0) <= p.min_stock
    ORDER BY qtyOnHand ASC, p.name ASC
    LIMIT 10
  `).all();

  const paymentMethods = [
    { method: 'cash', total: operationalLedgerTotals.saleCashTotal },
    { method: 'card', total: operationalLedgerTotals.saleCardTotal },
    { method: 'wallet', total: operationalLedgerTotals.saleWalletTotal }
  ].filter((row) => Math.abs(Number(row.total ?? 0)) > 0.0001);

  return {
    ...salesSummary,
    ...returnsSummary,
    ...expensesSummary,
    ...commissionsSummary,
    ...repairPaymentsSummary,
    ...repairsSummary,
    ...customerSummary,
    ...supplierSummary,
    ...treasuryBalances,
    topProducts,
    lowStock,
    paymentMethods,
    repairPaymentMethods,
    consistency,
    ledgerCoverage,
    operationalLedgerCoverage,
    partnerLedgerCoverage,
    accountingMapSnapshot,
    netSales: (salesSummary.salesTotal ?? 0) - (returnsSummary.returnsTotal ?? 0),
    netOperational: ((salesSummary.salesTotal ?? 0) - (returnsSummary.returnsTotal ?? 0)) - (expensesSummary.expensesTotal ?? 0) - (commissionsSummary.commissionsTotal ?? 0)
  };
}

export function getSummaryOverviewData(consistency: ConsistencyOverview) {
  const modules = {
    products: db.prepare(`SELECT COUNT(*) as count FROM products`).get() as { count: number },
    customers: db.prepare(`SELECT COUNT(*) as count FROM customers`).get() as { count: number },
    suppliers: db.prepare(`SELECT COUNT(*) as count FROM suppliers`).get() as { count: number },
    wallets: db.prepare(`SELECT COUNT(*) as count FROM wallets`).get() as { count: number },
    repairs: db.prepare(`SELECT COUNT(*) as count FROM repairs`).get() as { count: number },
    campaigns: db.prepare(`SELECT COUNT(*) as count FROM marketing_campaigns`).get() as { count: number },
    sales: db.prepare(`SELECT COUNT(*) as count FROM sales`).get() as { count: number },
    returns: db.prepare(`SELECT COUNT(*) as count FROM returns`).get() as { count: number },
    expenses: db.prepare(`SELECT COUNT(*) as count FROM expenses`).get() as { count: number },
    terminals: db.prepare(`SELECT COUNT(*) as count FROM terminals`).get() as { count: number }
  };

  const treasuryBalances = getPreferredTreasuryBalances();
  const operationalLedgerTotals = getPreferredOperationalLedgerTotals();
  const financial = {
    salesTotal: (db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM sales`).get() as { total: number }).total,
    returnsTotal: (db.prepare(`SELECT COALESCE(SUM(total), 0) as total FROM returns`).get() as { total: number }).total,
    expensesTotal: operationalLedgerTotals.expenseTotal,
    repairPaymentsTotal: roundMoney(operationalLedgerTotals.repairCashTotal + operationalLedgerTotals.repairCardTotal + operationalLedgerTotals.repairWalletTotal),
    ...treasuryBalances
  };

  return { modules, financial, consistency, ledgerCoverage: getLedgerCoverageSnapshot(), operationalLedgerCoverage: getOperationalLedgerCoverageSnapshot(), partnerLedgerCoverage: getPartnerLedgerCoverageSnapshot() };
}
