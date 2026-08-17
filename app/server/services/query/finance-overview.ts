import { db } from '../../db/database.js';
import { roundMoney, buildReportDateFilter, getRequiredDateColumn, type DateRangeFilter } from './shared.js';
import { getAccountingMapSnapshot, getLedgerCoverageSnapshot, getPreferredTreasuryBalances, getLegacyTreasuryBalances, getLedgerTreasuryBalances, getPreferredOperationalLedgerTotals, getOperationalLedgerCoverageSnapshot, getPartnerLedgerCoverageSnapshot, getFinancialControlSnapshot } from './ledger-overview.js';

type ConsistencyOverview = {
  buckets: unknown[];
  mismatchCount: number;
  allConsistent: boolean;
};

type ExtendedReportFilters = DateRangeFilter & {
  branchId?: string;
  productId?: string;
};

type ProductBaseRow = {
  productId: string;
  sku: string;
  name: string;
  isActive: number;
  qtyOnHand: number;
  minStock: number;
  unitPrice: number;
  unitCost: number;
};

type ProductSalesAggRow = {
  productId: string;
  soldQty: number;
  grossRevenue: number;
  lastSaleAt: string | null;
};

type ProductReturnAggRow = {
  productId: string;
  returnedQty: number;
  refundTotal: number;
};

type ProductPurchaseAggRow = {
  productId: string;
  purchasedQty: number;
};

type ProductSupplierReturnAggRow = {
  productId: string;
  supplierReturnedQty: number;
};

type ProductProfitabilityRow = {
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
  lastSaleAt: string | null;
  warnings: string[];
};

type ProductFeasibilityRow = ProductProfitabilityRow & {
  breakEvenUnits: number | null;
  breakEvenSalesValue: number | null;
  recommendedAction: 'استمر' | 'زود الكمية' | 'قلل السعر' | 'ارفع السعر' | 'أوقف الشراء' | 'راكد يحتاج تصفية';
};

function getPeriodDays(filters: DateRangeFilter) {
  if (!filters.from || !filters.to) return 30;
  const fromDate = new Date(filters.from);
  const toDate = new Date(filters.to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return 30;
  return Math.max(1, Math.floor((toDate.getTime() - fromDate.getTime()) / 86400000) + 1);
}

function sortByNumberDesc<T>(rows: T[], picker: (row: T) => number) {
  return [...rows].sort((a, b) => {
    const diff = picker(b) - picker(a);
    return diff !== 0 ? diff : 0;
  });
}

function sortByNumberAsc<T>(rows: T[], picker: (row: T) => number) {
  return [...rows].sort((a, b) => {
    const diff = picker(a) - picker(b);
    return diff !== 0 ? diff : 0;
  });
}

function readJsonSetting<T>(key: string, fallback: T): T {
  const row = db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = ? LIMIT 1`).get(key) as { valueJson?: string } | undefined;
  if (!row?.valueJson) return fallback;
  try {
    return JSON.parse(row.valueJson) as T;
  } catch {
    return fallback;
  }
}

function normalizeFilterId(value?: string | null) {
  const normalized = String(value ?? '').trim();
  return normalized || undefined;
}

function buildStoreScopeClause(alias: string, branchId?: string) {
  const normalizedBranchId = normalizeFilterId(branchId);
  if (!normalizedBranchId) return { clause: '', params: [] as string[] };
  return { clause: ` AND ${alias}.store_id = ?`, params: [normalizedBranchId] };
}

function buildProductScopeClause(column: string, productId?: string) {
  const normalizedProductId = normalizeFilterId(productId);
  if (!normalizedProductId) return { clause: '', params: [] as string[] };
  return { clause: ` AND ${column} = ?`, params: [normalizedProductId] };
}

function recommendProductAction(row: ProductProfitabilityRow): ProductFeasibilityRow['recommendedAction'] {
  if (row.unitCost <= 0 || row.unitPrice <= 0) return 'ارفع السعر';
  if (row.netSoldQty <= 0 && row.qtyOnHand > 0) return 'راكد يحتاج تصفية';
  if (row.unitProfit < 0 || row.netProfit < 0) return 'ارفع السعر';
  if (row.turnoverRate >= 1 && row.marginPct < 10) return 'ارفع السعر';
  if (row.marginPct >= 30 && row.netSoldQty <= 1) return 'قلل السعر';
  if ((row.expectedSellThroughDays ?? 0) > 120 && row.qtyOnHand > 0) return 'أوقف الشراء';
  if ((row.expectedSellThroughDays ?? Number.POSITIVE_INFINITY) < 14 && row.netSoldQty > 0) return 'زود الكمية';
  return 'استمر';
}

function buildProductWarnings(row: ProductProfitabilityRow) {
  const warnings: string[] = [];
  if (row.unitCost <= 0) warnings.push('تكلفة المنتج صفر أو غير مكتملة');
  if (row.unitPrice <= 0) warnings.push('سعر البيع الحالي غير صالح');
  if (row.unitProfit < 0) warnings.push('المنتج يحقق خسارة على مستوى الوحدة');
  if (row.netSoldQty <= 0) warnings.push('لا توجد مبيعات خلال الفترة المحددة');
  if (row.qtyOnHand <= row.minStock) warnings.push('المخزون عند أو تحت الحد الأدنى');
  return warnings;
}

function buildProductAnalytics(filters: ExtendedReportFilters) {
  const periodDays = getPeriodDays(filters);
  const salesStoreScope = buildStoreScopeClause('s', filters.branchId);
  const returnsStoreScope = buildStoreScopeClause('sale_source', filters.branchId);
  const productsScope = buildProductScopeClause('p.id', filters.productId);
  const salesProductScope = buildProductScopeClause('si.product_id', filters.productId);
  const returnsProductScope = buildProductScopeClause('si.product_id', filters.productId);
  const purchasesProductScope = buildProductScopeClause('pi.product_id', filters.productId);
  const supplierReturnsProductScope = buildProductScopeClause('pi.product_id', filters.productId);
  const salesDateFilter = buildReportDateFilter({ reportName: 'product_analytics.sales', tableName: 'sales', alias: 's', filters });
  const returnsDateFilter = buildReportDateFilter({ reportName: 'product_analytics.returns', tableName: 'returns', alias: 'r', filters });
  const purchasesDateFilter = buildReportDateFilter({ reportName: 'product_analytics.purchases', tableName: 'purchases', alias: 'p', filters });
  const supplierReturnsDateFilter = buildReportDateFilter({ reportName: 'product_analytics.supplier_returns', tableName: 'supplier_returns', alias: 'sr', filters });

  const products = db.prepare(`
    WITH inventory_totals AS (
      SELECT product_id as productId, COALESCE(SUM(qty_on_hand), 0) as qtyOnHand
      FROM inventory_balances
      GROUP BY product_id
    )
    SELECT
      p.id as productId,
      p.sku,
      p.name,
      COALESCE(p.is_active, 1) as isActive,
      COALESCE(inv.qtyOnHand, 0) as qtyOnHand,
      COALESCE(p.min_stock, 0) as minStock,
      COALESCE(p.price_retail, 0) as unitPrice,
      COALESCE(p.cost_price, 0) as unitCost
    FROM products p
    LEFT JOIN inventory_totals inv ON inv.productId = p.id
    WHERE 1 = 1${productsScope.clause}
    ORDER BY p.name ASC
  `).all(...productsScope.params) as ProductBaseRow[];

  const salesAggRows = db.prepare(`
    SELECT
      si.product_id as productId,
      COALESCE(SUM(si.qty), 0) as soldQty,
      COALESCE(SUM(si.line_total), 0) as grossRevenue,
      MAX(s.${getRequiredDateColumn('sales')}) as lastSaleAt
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'posted'${salesDateFilter.clause}${salesStoreScope.clause}${salesProductScope.clause}
    GROUP BY si.product_id
  `).all(...salesDateFilter.params, ...salesStoreScope.params, ...salesProductScope.params) as ProductSalesAggRow[];

  const returnAggRows = db.prepare(`
    SELECT
      si.product_id as productId,
      COALESCE(SUM(ri.qty), 0) as returnedQty,
      COALESCE(SUM(ri.refund_total), 0) as refundTotal
    FROM return_items ri
    JOIN sale_items si ON si.id = ri.sale_item_id
    JOIN returns r ON r.id = ri.return_id
    JOIN sales sale_source ON sale_source.id = r.sale_id
    WHERE 1 = 1${returnsDateFilter.clause}${returnsStoreScope.clause}${returnsProductScope.clause}
    GROUP BY si.product_id
  `).all(...returnsDateFilter.params, ...returnsStoreScope.params, ...returnsProductScope.params) as ProductReturnAggRow[];

  const purchaseAggRows = db.prepare(`
    SELECT
      pi.product_id as productId,
      COALESCE(SUM(pi.qty), 0) as purchasedQty
    FROM purchase_items pi
    JOIN purchases p ON p.id = pi.purchase_id
    WHERE p.status = 'posted'${purchasesDateFilter.clause}${purchasesProductScope.clause}
    GROUP BY pi.product_id
  `).all(...purchasesDateFilter.params, ...purchasesProductScope.params) as ProductPurchaseAggRow[];

  const supplierReturnAggRows = db.prepare(`
    SELECT
      pi.product_id as productId,
      COALESCE(SUM(sri.qty), 0) as supplierReturnedQty
    FROM supplier_return_items sri
    JOIN purchase_items pi ON pi.id = sri.purchase_item_id
    JOIN supplier_returns sr ON sr.id = sri.supplier_return_id
    WHERE 1 = 1${supplierReturnsDateFilter.clause}${supplierReturnsProductScope.clause}
    GROUP BY pi.product_id
  `).all(...supplierReturnsDateFilter.params, ...supplierReturnsProductScope.params) as ProductSupplierReturnAggRow[];

  const salesAggMap = new Map(salesAggRows.map((row) => [row.productId, row]));
  const returnAggMap = new Map(returnAggRows.map((row) => [row.productId, row]));
  const purchaseAggMap = new Map(purchaseAggRows.map((row) => [row.productId, row]));
  const supplierReturnAggMap = new Map(supplierReturnAggRows.map((row) => [row.productId, row]));

  const profitabilityRows: ProductProfitabilityRow[] = products.map((product) => {
    const salesAgg = salesAggMap.get(product.productId);
    const returnAgg = returnAggMap.get(product.productId);
    const purchaseAgg = purchaseAggMap.get(product.productId);
    const supplierReturnAgg = supplierReturnAggMap.get(product.productId);
    const soldQty = Number(salesAgg?.soldQty ?? 0);
    const returnedQty = Number(returnAgg?.returnedQty ?? 0);
    const purchasedQty = Number(purchaseAgg?.purchasedQty ?? 0);
    const supplierReturnedQty = Number(supplierReturnAgg?.supplierReturnedQty ?? 0);
    const netSoldQty = roundMoney(Math.max(soldQty - returnedQty, 0));
    const unitPrice = Number(product.unitPrice ?? 0);
    const unitCost = Number(product.unitCost ?? 0);
    const unitProfit = roundMoney(unitPrice - unitCost);
    const marginPct = unitPrice > 0 ? roundMoney((unitProfit / unitPrice) * 100) : 0;
    const revenue = roundMoney(Number(salesAgg?.grossRevenue ?? 0) - Number(returnAgg?.refundTotal ?? 0));
    const cogs = roundMoney(netSoldQty * unitCost);
    const netProfit = roundMoney(revenue - cogs);
    const currentInventoryCostValue = roundMoney(Number(product.qtyOnHand ?? 0) * unitCost);
    const currentInventoryRetailValue = roundMoney(Number(product.qtyOnHand ?? 0) * unitPrice);
    const expectedStockProfit = roundMoney(Number(product.qtyOnHand ?? 0) * unitProfit);
    const estimatedOpeningQty = Math.max(roundMoney(Number(product.qtyOnHand ?? 0) + netSoldQty - purchasedQty + supplierReturnedQty), 0);
    const averageInventoryQty = roundMoney(Math.max((estimatedOpeningQty + Number(product.qtyOnHand ?? 0)) / 2, 0));
    const turnoverRate = averageInventoryQty > 0 ? roundMoney(netSoldQty / averageInventoryQty) : 0;
    const averageDailySales = roundMoney(netSoldQty / periodDays);
    const averageWeeklySales = roundMoney(averageDailySales * 7);
    const expectedSellThroughDays = averageDailySales > 0 ? roundMoney(Number(product.qtyOnHand ?? 0) / averageDailySales) : null;

    const row: ProductProfitabilityRow = {
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      isActive: Number(product.isActive ?? 1),
      qtyOnHand: roundMoney(Number(product.qtyOnHand ?? 0)),
      minStock: roundMoney(Number(product.minStock ?? 0)),
      unitPrice: roundMoney(unitPrice),
      unitCost: roundMoney(unitCost),
      unitProfit,
      marginPct,
      soldQty: roundMoney(soldQty),
      returnedQty: roundMoney(returnedQty),
      netSoldQty,
      purchasedQty: roundMoney(purchasedQty),
      supplierReturnedQty: roundMoney(supplierReturnedQty),
      revenue,
      cogs,
      netProfit,
      turnoverRate,
      averageInventoryQty,
      averageDailySales,
      averageWeeklySales,
      expectedSellThroughDays,
      currentInventoryCostValue,
      currentInventoryRetailValue,
      expectedStockProfit,
      lastSaleAt: salesAgg?.lastSaleAt ?? null,
      warnings: []
    };

    row.warnings = buildProductWarnings(row);
    return row;
  });

  const productFeasibility: ProductFeasibilityRow[] = profitabilityRows.map((row) => {
    const breakEvenUnits = row.unitProfit > 0 && row.currentInventoryCostValue > 0 ? roundMoney(row.currentInventoryCostValue / row.unitProfit) : null;
    return {
      ...row,
      breakEvenUnits,
      breakEvenSalesValue: breakEvenUnits !== null ? roundMoney(breakEvenUnits * row.unitPrice) : null,
      recommendedAction: recommendProductAction(row)
    };
  });

  const productCatalogSummary = {
    totalProducts: products.length,
    activeProducts: products.filter((product) => Number(product.isActive ?? 1) === 1).length,
    inactiveProducts: products.filter((product) => Number(product.isActive ?? 1) !== 1).length,
    totalQtyOnHand: roundMoney(products.reduce((sum, product) => sum + Number(product.qtyOnHand ?? 0), 0)),
    inventoryCostValue: roundMoney(products.reduce((sum, product) => sum + (Number(product.qtyOnHand ?? 0) * Number(product.unitCost ?? 0)), 0)),
    inventoryRetailValue: roundMoney(products.reduce((sum, product) => sum + (Number(product.qtyOnHand ?? 0) * Number(product.unitPrice ?? 0)), 0)),
    expectedValueSpread: roundMoney(products.reduce((sum, product) => sum + (Number(product.qtyOnHand ?? 0) * (Number(product.unitPrice ?? 0) - Number(product.unitCost ?? 0))), 0)),
    lowStockProducts: products.filter((product) => Number(product.qtyOnHand ?? 0) <= Number(product.minStock ?? 0)).length,
    noSalesProducts: profitabilityRows.filter((row) => row.netSoldQty <= 0).length
  };

  return {
    periodDays,
    profitabilityRows,
    productFeasibility,
    productCatalogSummary,
    lowStockRows: profitabilityRows.filter((row) => row.qtyOnHand <= row.minStock).sort((a, b) => a.qtyOnHand - b.qtyOnHand),
    noSalesProducts: profitabilityRows.filter((row) => row.netSoldQty <= 0).sort((a, b) => b.currentInventoryCostValue - a.currentInventoryCostValue),
    topSellingProducts: sortByNumberDesc(profitabilityRows, (row) => row.netSoldQty).slice(0, 20),
    highestProfitProducts: sortByNumberDesc(profitabilityRows, (row) => row.netProfit).slice(0, 20),
    lowestMarginProducts: sortByNumberAsc(profitabilityRows.filter((row) => row.unitPrice > 0), (row) => row.marginPct).slice(0, 20),
    lossMakingProducts: sortByNumberAsc(profitabilityRows.filter((row) => row.unitProfit < 0 || row.netProfit < 0), (row) => row.netProfit).slice(0, 20),
    stagnantProducts: sortByNumberDesc(profitabilityRows.filter((row) => row.qtyOnHand > 0 && row.netSoldQty <= 0), (row) => row.currentInventoryCostValue).slice(0, 20)
  };
}

export function getFinanceOverviewData(filters: ExtendedReportFilters = {}) {
  const salesDateColumn = getRequiredDateColumn('sales');
  const returnsDateColumn = getRequiredDateColumn('returns');
  const expensesDateColumn = getRequiredDateColumn('expenses');
  const cashboxTransactionsDateColumn = getRequiredDateColumn('cashbox_transactions');
  const salesStoreScope = buildStoreScopeClause('s', filters.branchId);
  const lineProductScope = buildProductScopeClause('si.product_id', filters.productId);
  const returnsLineProductScope = buildProductScopeClause('si.product_id', filters.productId);

  const salesDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'sales', alias: 's', filters });
  const returnsDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'returns', alias: 'r', filters });
  const purchasesDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'purchases', alias: 'p', filters });
  const purchasePaymentsDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'purchase_payments', alias: 'pp', filters });
  const supplierReturnsDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'supplier_returns', alias: 'sr', filters });
  const expensesDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'expenses', alias: 'e', filters });
  const commissionsDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'sales_staff_commissions', alias: 'ssc', filters });
  const cashboxTransactionsDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'cashbox_transactions', alias: 'ct', filters });
  const repairDateFilter = buildReportDateFilter({ reportName: 'finance_overview', tableName: 'repair_payments', alias: 'rp', filters });

  const productAnalytics = buildProductAnalytics(filters);
  const salesTotal = filters.productId
    ? ((db.prepare(`
        SELECT COALESCE(SUM(si.line_total), 0) as total
        FROM sale_items si
        JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'posted'${salesDateFilter.clause}${salesStoreScope.clause}${lineProductScope.clause}
      `).get(...salesDateFilter.params, ...salesStoreScope.params, ...lineProductScope.params) as { total: number }).total ?? 0)
    : ((db.prepare(`SELECT COALESCE(SUM(s.total), 0) as total FROM sales s WHERE s.status = 'posted'${salesDateFilter.clause}${salesStoreScope.clause}`).get(...salesDateFilter.params, ...salesStoreScope.params) as { total: number }).total ?? 0);
  const salesDiscountTotal = filters.productId
    ? ((db.prepare(`
        SELECT COALESCE(SUM(si.discount_total), 0) as total
        FROM sale_items si
        JOIN sales s ON s.id = si.sale_id
        WHERE s.status = 'posted'${salesDateFilter.clause}${salesStoreScope.clause}${lineProductScope.clause}
      `).get(...salesDateFilter.params, ...salesStoreScope.params, ...lineProductScope.params) as { total: number }).total ?? 0)
    : ((db.prepare(`SELECT COALESCE(SUM(s.discount_total), 0) as total FROM sales s WHERE s.status = 'posted'${salesDateFilter.clause}${salesStoreScope.clause}`).get(...salesDateFilter.params, ...salesStoreScope.params) as { total: number }).total ?? 0);
  const returnsTotal = filters.productId
    ? ((db.prepare(`
        SELECT COALESCE(SUM(ri.refund_total), 0) as total
        FROM return_items ri
        JOIN returns r ON r.id = ri.return_id
        JOIN sale_items si ON si.id = ri.sale_item_id
        JOIN sales s ON s.id = r.sale_id
        WHERE 1 = 1${returnsDateFilter.clause}${salesStoreScope.clause}${returnsLineProductScope.clause}
      `).get(...returnsDateFilter.params, ...salesStoreScope.params, ...returnsLineProductScope.params) as { total: number }).total ?? 0)
    : ((db.prepare(`SELECT COALESCE(SUM(r.total), 0) as total FROM returns r JOIN sales s ON s.id = r.sale_id WHERE 1 = 1${returnsDateFilter.clause}${salesStoreScope.clause}`).get(...returnsDateFilter.params, ...salesStoreScope.params) as { total: number }).total ?? 0);
  const purchasesTotal = (db.prepare(`SELECT COALESCE(SUM(p.total), 0) as total FROM purchases p WHERE p.status = 'posted'${purchasesDateFilter.clause}`).get(...purchasesDateFilter.params) as { total: number }).total ?? 0;
  const supplierReturnsTotal = (db.prepare(`SELECT COALESCE(SUM(sr.total), 0) as total FROM supplier_returns sr WHERE 1 = 1${supplierReturnsDateFilter.clause}`).get(...supplierReturnsDateFilter.params) as { total: number }).total ?? 0;
  const inventoryCostEstimate = roundMoney(productAnalytics.profitabilityRows.reduce((sum, row) => sum + row.cogs, 0));
  const customerReceivables = (db.prepare(`SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) as total FROM customers`).get() as { total: number }).total ?? 0;
  const supplierPayables = (db.prepare(`SELECT COALESCE(SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END), 0) as total FROM suppliers`).get() as { total: number }).total ?? 0;

  const grossSales = roundMoney(salesTotal - returnsTotal);
  const grossProfit = roundMoney(grossSales - inventoryCostEstimate);
  const expensesTotal = (db.prepare(`SELECT COALESCE(SUM(e.amount), 0) as total FROM expenses e WHERE 1 = 1${expensesDateFilter.clause}`).get(...expensesDateFilter.params) as { total: number }).total ?? 0;
  const commissionsTotal = (db.prepare(`SELECT COALESCE(SUM(ssc.commission_amount), 0) as total FROM sales_staff_commissions ssc WHERE 1 = 1${commissionsDateFilter.clause}`).get(...commissionsDateFilter.params) as { total: number }).total ?? 0;
  const netProfit = roundMoney(grossProfit - expensesTotal - commissionsTotal);

  const serviceMachineCashFlow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN direction = 'in' AND ref_type IN ('wallet_cash_transfer','wallet_cash_transfer_reversal','service_machine_sale') THEN amount ELSE 0 END), 0) as inflows,
      COALESCE(SUM(CASE WHEN direction = 'out' AND ref_type IN ('wallet_cash_transfer','wallet_cash_transfer_reversal','service_machine_topup','service_machine_settlement') THEN amount ELSE 0 END), 0) as outflows
    FROM cashbox_transactions ct
    WHERE 1 = 1${cashboxTransactionsDateFilter.clause}
  `).get(...cashboxTransactionsDateFilter.params) as { inflows: number; outflows: number };

  const salePaymentsTotals = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN sp.method = 'cash' THEN sp.amount ELSE 0 END), 0) as cash,
      COALESCE(SUM(CASE WHEN sp.method = 'card' THEN sp.amount ELSE 0 END), 0) as card,
      COALESCE(SUM(CASE WHEN sp.method = 'wallet' THEN sp.amount ELSE 0 END), 0) as wallet
    FROM sale_payments sp
    JOIN sales s ON s.id = sp.sale_id
    WHERE s.status = 'posted'${salesDateFilter.clause}
  `).get(...salesDateFilter.params) as { cash: number; card: number; wallet: number };

  const repairCashTotal = (db.prepare(`SELECT COALESCE(SUM(rp.amount), 0) as total FROM repair_payments rp WHERE 1 = 1${repairDateFilter.clause}`).get(...repairDateFilter.params) as { total: number }).total ?? 0;
  const repairCardTotal = (db.prepare(`SELECT COALESCE(SUM(rp.amount), 0) as total FROM repair_payments rp WHERE rp.method = 'card'${repairDateFilter.clause}`).get(...repairDateFilter.params) as { total: number }).total ?? 0;

  const purchasePaymentsCashTotal = (db.prepare(`SELECT COALESCE(SUM(CASE WHEN pp.method = 'cash' THEN pp.amount ELSE 0 END), 0) as total FROM purchase_payments pp WHERE 1 = 1${purchasePaymentsDateFilter.clause}`).get(...purchasePaymentsDateFilter.params) as { total: number }).total ?? 0;
  const purchasePaymentsCardTotal = (db.prepare(`SELECT COALESCE(SUM(CASE WHEN pp.method = 'card' THEN pp.amount ELSE 0 END), 0) as total FROM purchase_payments pp WHERE 1 = 1${purchasePaymentsDateFilter.clause}`).get(...purchasePaymentsDateFilter.params) as { total: number }).total ?? 0;

  const cashInflows = roundMoney(salePaymentsTotals.cash + salePaymentsTotals.card + repairCashTotal + repairCardTotal + Number(serviceMachineCashFlow.inflows ?? 0));
  const cashOutflows = roundMoney(expensesTotal + purchasePaymentsCashTotal + purchasePaymentsCardTotal + Number(serviceMachineCashFlow.outflows ?? 0));

  const expenseBreakdown = db.prepare(`
    SELECT ec.name as categoryName, COALESCE(SUM(e.amount), 0) as total
    FROM expense_categories ec
    LEFT JOIN expenses e ON e.category_id = ec.id AND 1 = 1${expensesDateFilter.clause}
    GROUP BY ec.id, ec.name
    HAVING total > 0
    ORDER BY total DESC, ec.name ASC
    LIMIT 20
  `).all(...expensesDateFilter.params);

  const salesByUser = db.prepare(`
    SELECT u.full_name as userName, COUNT(s.id) as invoices, COALESCE(SUM(s.total), 0) as total
    FROM users u
    LEFT JOIN sales s ON s.user_id = u.id AND s.status = 'posted'${salesDateFilter.clause}
    GROUP BY u.id, u.full_name
    HAVING invoices > 0 OR total > 0
    ORDER BY total DESC, u.full_name ASC
    LIMIT 20
  `).all(...salesDateFilter.params);

  const periodBreakdown = db.prepare(`
    SELECT substr(s.${salesDateColumn}, 1, 7) as period,
           COUNT(*) as invoices,
           COALESCE(SUM(s.total), 0) as salesTotal
    FROM sales s
    WHERE s.status = 'posted'${salesDateFilter.clause}
    GROUP BY substr(s.${salesDateColumn}, 1, 7)
    ORDER BY period DESC
    LIMIT 12
  `).all(...salesDateFilter.params) as Array<{ period: string; invoices: number; salesTotal: number }>;

  const monthlyExpensesRows = db.prepare(`
    SELECT substr(e.${expensesDateColumn}, 1, 7) as period, COALESCE(SUM(e.amount), 0) as total
    FROM expenses e
    WHERE 1 = 1${expensesDateFilter.clause}
    GROUP BY substr(e.${expensesDateColumn}, 1, 7)
  `).all(...expensesDateFilter.params) as Array<{ period: string; total: number }>;
  const monthlyReturnsRows = db.prepare(`
    SELECT substr(r.${returnsDateColumn}, 1, 7) as period, COALESCE(SUM(r.total), 0) as total
    FROM returns r
    WHERE 1 = 1${returnsDateFilter.clause}
    GROUP BY substr(r.${returnsDateColumn}, 1, 7)
  `).all(...returnsDateFilter.params) as Array<{ period: string; total: number }>;
  const salesCostRows = db.prepare(`
    SELECT substr(s.${salesDateColumn}, 1, 7) as period, COALESCE(SUM(si.qty * COALESCE(p.cost_price, 0)), 0) as total
    FROM sales s
    JOIN sale_items si ON si.sale_id = s.id
    LEFT JOIN products p ON p.id = si.product_id
    WHERE s.status = 'posted'${salesDateFilter.clause}
    GROUP BY substr(s.${salesDateColumn}, 1, 7)
  `).all(...salesDateFilter.params) as Array<{ period: string; total: number }>;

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

  const grossMarginRate = grossSales > 0 ? grossProfit / grossSales : 0;
  const breakEvenRevenueForPeriod = grossMarginRate > 0 ? roundMoney((expensesTotal + commissionsTotal) / grossMarginRate) : 0;
  const businessFeasibility = {
    capitalInInventory: roundMoney(productAnalytics.productCatalogSummary.inventoryCostValue),
    revenueTotal: grossSales,
    cogsTotal: inventoryCostEstimate,
    expensesTotal: roundMoney(expensesTotal + commissionsTotal),
    netProfit,
    profitMarginPct: netMarginPct,
    inventoryTurnoverRate: productAnalytics.productCatalogSummary.inventoryCostValue > 0 ? roundMoney(inventoryCostEstimate / productAnalytics.productCatalogSummary.inventoryCostValue) : 0,
    averageInvoice,
    dailyBreakEvenSales: roundMoney(breakEvenRevenueForPeriod / productAnalytics.periodDays),
    minimumDailySalesForExpenses: roundMoney((expensesTotal + commissionsTotal) / productAnalytics.periodDays),
    projectedMonthlyProfit: roundMoney((netProfit / productAnalytics.periodDays) * 30),
    periodDays: productAnalytics.periodDays
  };

  const generalSettings = readJsonSetting<Record<string, unknown>>('app.general', {});
  const companyProfile = readJsonSetting<Record<string, unknown>>('company.profile', {});
  const feasibilityProfile = readJsonSetting<Record<string, unknown>>('feasibility.profile', {});
  const startupCostsSettings = readJsonSetting<Record<string, unknown>>('feasibility.startup_costs', {});
  const operatingAssumptions = readJsonSetting<Record<string, unknown>>('feasibility.operating_assumptions', {});
  const storesCount = Number((db.prepare(`SELECT COUNT(*) as count FROM stores`).get() as { count: number } | undefined)?.count ?? 0);
  const employeesCount = Number((db.prepare(`SELECT COUNT(*) as count FROM staff WHERE status = 'active'`).get() as { count: number } | undefined)?.count ?? 0);
  const monthlySalaryCost = roundMoney((db.prepare(`
    SELECT COALESCE(SUM(COALESCE(cfg.base_salary, s.base_salary, 0)), 0) as total
    FROM staff s
    LEFT JOIN staff_salary_configs cfg ON cfg.staff_id = s.id
    WHERE s.status = 'active'
  `).get() as { total: number } | undefined)?.total ?? 0);
  const periodLabel = filters.from && filters.to ? `${filters.from} → ${filters.to}` : 'كل البيانات المتاحة';
  const workingDaysAssumption = Math.max(1, Number(operatingAssumptions.workingDays ?? productAnalytics.periodDays ?? 30));
  const purchaseCostMonthly = roundMoney((purchasesTotal / Math.max(productAnalytics.periodDays, 1)) * workingDaysAssumption);
  const feasibilityProjectBasics = {
    projectName: String(companyProfile.companyName ?? generalSettings.companyName ?? feasibilityProfile.projectName ?? 'DAMAN POS'),
    businessType: String(feasibilityProfile.businessType ?? 'غير محدد'),
    capital: roundMoney(Number(feasibilityProfile.capital ?? 0)),
    studyPeriodLabel: String(feasibilityProfile.studyPeriodLabel ?? periodLabel),
    currency: String(feasibilityProfile.currency ?? generalSettings.currency ?? 'EGP'),
    branchesCount: storesCount,
    employeesCount,
    capitalSource: Number(feasibilityProfile.capital ?? 0) > 0 ? 'assumption' as const : 'actual' as const,
    businessTypeSource: feasibilityProfile.businessType ? 'assumption' as const : 'actual' as const
  };
  const feasibilityStartupCosts = {
    equipment: roundMoney(Number(startupCostsSettings.equipment ?? 0)),
    devices: roundMoney(Number(startupCostsSettings.devices ?? 0)),
    licenses: roundMoney(Number(startupCostsSettings.licenses ?? 0)),
    decor: roundMoney(Number(startupCostsSettings.decor ?? 0)),
    openingStock: roundMoney(Number(startupCostsSettings.openingStock ?? 0)),
    other: roundMoney(Number(startupCostsSettings.other ?? 0)),
    total: 0,
    source: 'assumption' as const
  };
  feasibilityStartupCosts.total = roundMoney(
    feasibilityStartupCosts.equipment
    + feasibilityStartupCosts.devices
    + feasibilityStartupCosts.licenses
    + feasibilityStartupCosts.decor
    + feasibilityStartupCosts.openingStock
    + feasibilityStartupCosts.other
  );
  const feasibilityMonthlyCosts = {
    rent: roundMoney(Number(operatingAssumptions.rent ?? 0)),
    salaries: monthlySalaryCost,
    utilities: roundMoney(Number(operatingAssumptions.utilities ?? 0)),
    marketing: roundMoney(Number(operatingAssumptions.marketing ?? 0)),
    maintenance: roundMoney(Number(operatingAssumptions.maintenance ?? 0)),
    administrative: roundMoney(Number(operatingAssumptions.administrative ?? 0)),
    purchaseCost: purchaseCostMonthly,
    totalMonthlyCosts: 0,
    sources: {
      rent: 'assumption' as const,
      salaries: 'actual' as const,
      utilities: 'assumption' as const,
      marketing: 'assumption' as const,
      maintenance: 'assumption' as const,
      administrative: 'assumption' as const,
      purchaseCost: 'actual' as const
    }
  };
  feasibilityMonthlyCosts.totalMonthlyCosts = roundMoney(
    feasibilityMonthlyCosts.rent
    + feasibilityMonthlyCosts.salaries
    + feasibilityMonthlyCosts.utilities
    + feasibilityMonthlyCosts.marketing
    + feasibilityMonthlyCosts.maintenance
    + feasibilityMonthlyCosts.administrative
    + feasibilityMonthlyCosts.purchaseCost
  );
  const feasibilityRevenueProjection = {
    averageDailySales: roundMoney(grossSales / Math.max(productAnalytics.periodDays, 1)),
    workingDays: workingDaysAssumption,
    expectedMonthlyRevenue: roundMoney((grossSales / Math.max(productAnalytics.periodDays, 1)) * workingDaysAssumption),
    expectedAnnualRevenue: 0,
    averageDailySalesSource: 'actual' as const,
    workingDaysSource: operatingAssumptions.workingDays ? 'assumption' as const : 'actual' as const
  };
  feasibilityRevenueProjection.expectedAnnualRevenue = roundMoney(feasibilityRevenueProjection.expectedMonthlyRevenue * 12);
  const fixedCosts = roundMoney(
    feasibilityMonthlyCosts.rent
    + feasibilityMonthlyCosts.salaries
    + feasibilityMonthlyCosts.utilities
    + feasibilityMonthlyCosts.marketing
    + feasibilityMonthlyCosts.maintenance
    + feasibilityMonthlyCosts.administrative
  );
  const feasibilityBreakEven = {
    fixedCosts,
    averageMarginPct: grossMarginPct,
    requiredSalesValue: grossMarginRate > 0 ? roundMoney(fixedCosts / grossMarginRate) : 0,
    expectedDaysToBreakEven: feasibilityRevenueProjection.averageDailySales > 0
      ? roundMoney((grossMarginRate > 0 ? fixedCosts / grossMarginRate : 0) / feasibilityRevenueProjection.averageDailySales)
      : null
  };
  const feasibilityProfitLoss = {
    totalRevenue: grossSales,
    cogs: inventoryCostEstimate,
    grossProfit,
    expenses: roundMoney(expensesTotal + commissionsTotal),
    netProfit,
    netProfitPct: netMarginPct
  };
  const investedCapitalFallback = roundMoney(feasibilityStartupCosts.total + businessFeasibility.capitalInInventory);
  const explicitCapital = roundMoney(Number(feasibilityProfile.capital ?? 0));
  const feasibilityCapitalRecovery = {
    investedCapital: explicitCapital > 0 ? explicitCapital : investedCapitalFallback,
    averageMonthlyNetProfit: roundMoney((netProfit / Math.max(productAnalytics.periodDays, 1)) * workingDaysAssumption),
    recoveryMonths: null as number | null,
    investedCapitalSource: explicitCapital > 0
      ? ('assumption' as const)
      : feasibilityStartupCosts.total > 0
        ? ('mixed' as const)
        : ('actual' as const)
  };
  feasibilityCapitalRecovery.recoveryMonths = feasibilityCapitalRecovery.averageMonthlyNetProfit > 0
    ? roundMoney(feasibilityCapitalRecovery.investedCapital / feasibilityCapitalRecovery.averageMonthlyNetProfit)
    : null;
  const assessmentWarnings: string[] = [];
  if (expenseRatioPct >= grossMarginPct && grossSales > 0) assessmentWarnings.push('المصروفات الحالية تتجاوز أو تقترب جدًا من هامش الربح.');
  if ((productAnalytics.lossMakingProducts?.length ?? 0) > 0) assessmentWarnings.push('توجد أصناف خاسرة تحتاج تدخل سعري أو تشغيلي.');
  if (filters.branchId) assessmentWarnings.push('فلتر الفرع يطبق حاليًا على المبيعات والمرتجعات المرتبطة بالفرع، بينما بعض التكلفة التشغيلية لا تزال عامة لعدم وجود ربط فرعي كامل.');
  if (filters.productId) assessmentWarnings.push('فلتر الصنف يركز التحليل على الصنف المختار، بينما بعض مؤشرات المشروع العامة تظل على مستوى النشاط الأوسع.');
  const riskScorePct = Math.max(0, Math.min(100, roundMoney(
    (netProfit <= 0 ? 40 : 0)
    + (expenseRatioPct > 35 ? 20 : expenseRatioPct > 20 ? 10 : 0)
    + ((productAnalytics.stagnantProducts?.length ?? 0) > 5 ? 15 : 0)
    + ((productAnalytics.lossMakingProducts?.length ?? 0) > 0 ? 15 : 0)
    + (grossMarginPct < 10 ? 10 : 0)
  )));
  const feasibilityProjectAssessment = {
    rating: (netMarginPct >= 20 && grossMarginPct >= 25
      ? 'ممتاز'
      : netMarginPct >= 10 && grossMarginPct >= 18
        ? 'جيد'
        : netMarginPct > 0
          ? 'متوسط'
          : 'ضعيف') as 'ضعيف' | 'متوسط' | 'جيد' | 'ممتاز',
    riskLevel: (riskScorePct >= 60 ? 'مرتفعة' : riskScorePct >= 30 ? 'متوسطة' : 'منخفضة') as 'منخفضة' | 'متوسطة' | 'مرتفعة',
    riskScorePct,
    autoRecommendations: [
      feasibilityBreakEven.requiredSalesValue > 0 ? `ارفع المبيعات الشهرية إلى ${feasibilityBreakEven.requiredSalesValue.toFixed(2)} للوصول لتغطية التكاليف الثابتة.` : '',
      productAnalytics.topSellingProducts.find((row) => row.marginPct < 12) ? 'راجع تسعير الأصناف الأعلى حركة لأن هامش بعضها منخفض.' : '',
      productAnalytics.stagnantProducts[0] ? 'ابدأ بتصريف الأصناف الراكدة أو خفّض إعادة الشراء لها.' : ''
    ].filter(Boolean),
    warnings: assessmentWarnings,
    bestSellingSuggestions: productAnalytics.topSellingProducts.slice(0, 5).map((row) => row.name)
  };
  const availableBranches = db.prepare(`
    SELECT id, name
    FROM stores
    ORDER BY name ASC
  `).all() as Array<{ id: string; name: string }>;

  const feasibilityInsights = [
    productAnalytics.topSellingProducts.find((row) => row.netSoldQty > 0 && row.marginPct > 0 && row.marginPct < 10)
      ? {
          key: 'high_sales_low_margin',
          tone: 'warning' as const,
          text: `المنتج ${productAnalytics.topSellingProducts.find((row) => row.netSoldQty > 0 && row.marginPct > 0 && row.marginPct < 10)?.name} يحقق مبيعات جيدة لكن هامشه ضعيف.`,
          productId: productAnalytics.topSellingProducts.find((row) => row.netSoldQty > 0 && row.marginPct > 0 && row.marginPct < 10)?.productId ?? null
        }
      : null,
    productAnalytics.highestProfitProducts.find((row) => row.marginPct >= 25 && row.netSoldQty <= 1)
      ? {
          key: 'high_margin_low_movement',
          tone: 'neutral' as const,
          text: `المنتج ${productAnalytics.highestProfitProducts.find((row) => row.marginPct >= 25 && row.netSoldQty <= 1)?.name} هامشه قوي لكن حركته ضعيفة.`,
          productId: productAnalytics.highestProfitProducts.find((row) => row.marginPct >= 25 && row.netSoldQty <= 1)?.productId ?? null
        }
      : null,
    productAnalytics.stagnantProducts[0]
      ? {
          key: 'stagnant_capital',
          tone: 'warning' as const,
          text: `المنتج ${productAnalytics.stagnantProducts[0].name} يجمّد رأس مال بقيمة ${productAnalytics.stagnantProducts[0].currentInventoryCostValue.toFixed(2)}.`,
          productId: productAnalytics.stagnantProducts[0].productId
        }
      : null,
    productAnalytics.productFeasibility.find((row) => (row.expectedSellThroughDays ?? 0) > 90)
      ? {
          key: 'overstocked',
          tone: 'warning' as const,
          text: `المخزون الحالي لمنتج ${productAnalytics.productFeasibility.find((row) => (row.expectedSellThroughDays ?? 0) > 90)?.name} أعلى من معدل البيع المتوقع.`,
          productId: productAnalytics.productFeasibility.find((row) => (row.expectedSellThroughDays ?? 0) > 90)?.productId ?? null
        }
      : null,
    expenseRatioPct > grossMarginPct * 0.6
      ? {
          key: 'expenses_pressure',
          tone: 'warning' as const,
          text: 'المصروفات الحالية تستهلك نسبة مؤثرة من هامش الربح وتحتاج متابعة تشغيلية.',
          productId: null
        }
      : null,
    {
      key: 'daily_break_even',
      tone: businessFeasibility.dailyBreakEvenSales > 0 ? 'neutral' as const : 'success' as const,
      text: `المشروع يحتاج مبيعات يومية لا تقل عن ${businessFeasibility.dailyBreakEvenSales.toFixed(2)} ج.م للوصول لنقطة التعادل.`,
      productId: null
    }
  ].filter(Boolean);

  return {
    salesTotal,
    salesDiscountTotal,
    returnsTotal,
    expensesTotal,
    commissionsTotal,
    purchasesTotal,
    supplierReturnsTotal,
    inventoryCostEstimate,
    cogsTotal: inventoryCostEstimate,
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
    profitabilityByProduct: productAnalytics.profitabilityRows,
    productCatalogSummary: productAnalytics.productCatalogSummary,
    noSalesProducts: productAnalytics.noSalesProducts,
    topSellingProducts: productAnalytics.topSellingProducts,
    highestProfitProducts: productAnalytics.highestProfitProducts,
    lowestMarginProducts: productAnalytics.lowestMarginProducts,
    lossMakingProducts: productAnalytics.lossMakingProducts,
    stagnantProducts: productAnalytics.stagnantProducts,
    productFeasibility: productAnalytics.productFeasibility,
    businessFeasibility,
    feasibilityInsights,
    feasibilityProjectBasics,
    feasibilityStartupCosts,
    feasibilityMonthlyCosts,
    feasibilityRevenueProjection,
    feasibilityBreakEven,
    feasibilityProfitLoss,
    feasibilityCapitalRecovery,
    feasibilityProjectAssessment,
    availableBranches,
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

export function getReportsOverviewData(consistency: ConsistencyOverview, filters: DateRangeFilter = {}) {
  const salesDateFilter = buildReportDateFilter({ reportName: 'reports_overview', tableName: 'sales', alias: 's', filters });
  const returnsDateFilter = buildReportDateFilter({ reportName: 'reports_overview', tableName: 'returns', alias: 'r', filters });
  const commissionsDateFilter = buildReportDateFilter({ reportName: 'reports_overview', tableName: 'sales_staff_commissions', alias: 'ssc', filters });
  const repairPaymentsDateFilter = buildReportDateFilter({ reportName: 'reports_overview', tableName: 'repair_payments', alias: 'rp', filters });
  const repairsDateFilter = buildReportDateFilter({ reportName: 'reports_overview', tableName: 'repairs', alias: 'r', filters });
  const expensesDateFilter = buildReportDateFilter({ reportName: 'reports_overview', tableName: 'expenses', alias: 'e', filters });
  const productAnalytics = buildProductAnalytics(filters);

  const salesSummary = db.prepare(`
    SELECT COUNT(*) as salesCount, COALESCE(SUM(s.total), 0) as salesTotal
    FROM sales s
    WHERE s.status = 'posted'${salesDateFilter.clause}
  `).get(...salesDateFilter.params) as { salesCount: number; salesTotal: number };

  const returnsSummary = db.prepare(`
    SELECT COUNT(*) as returnsCount, COALESCE(SUM(r.total), 0) as returnsTotal
    FROM returns r
    WHERE 1 = 1${returnsDateFilter.clause}
  `).get(...returnsDateFilter.params) as { returnsCount: number; returnsTotal: number };

  const expensesSummary = {
    expensesTotal: (db.prepare(`SELECT COALESCE(SUM(e.amount), 0) as total FROM expenses e WHERE 1 = 1${expensesDateFilter.clause}`).get(...expensesDateFilter.params) as { total: number }).total ?? 0
  };
  const commissionsSummary = db.prepare(`SELECT COALESCE(SUM(ssc.commission_amount), 0) as commissionsTotal FROM sales_staff_commissions ssc WHERE 1 = 1${commissionsDateFilter.clause}`).get(...commissionsDateFilter.params) as { commissionsTotal: number };
  const repairPaymentsTotal = (db.prepare(`SELECT COALESCE(SUM(rp.amount), 0) as total FROM repair_payments rp WHERE 1 = 1${repairPaymentsDateFilter.clause}`).get(...repairPaymentsDateFilter.params) as { total: number }).total ?? 0;
  const repairPaymentsSummary = { repairPaymentsTotal: roundMoney(repairPaymentsTotal) };
  const repairPaymentMethods = db.prepare(`
    SELECT rp.method as method, COALESCE(SUM(rp.amount), 0) as total
    FROM repair_payments rp
    WHERE 1 = 1${repairPaymentsDateFilter.clause}
    GROUP BY rp.method
    ORDER BY total DESC
  `).all(...repairPaymentsDateFilter.params);
  const repairsSummary = db.prepare(`
    SELECT COUNT(*) as repairsCount,
           COALESCE(SUM(r.estimated_cost), 0) as repairsEstimatedTotal,
           COALESCE(SUM(r.estimated_cost), 0) - ? as repairsOutstandingTotal
    FROM repairs r
    WHERE 1 = 1${repairsDateFilter.clause}
  `).get(roundMoney(repairPaymentsTotal), ...repairsDateFilter.params) as { repairsCount: number; repairsEstimatedTotal: number; repairsOutstandingTotal: number };
  const customerSummary = db.prepare(`SELECT COALESCE(SUM(balance), 0) as customerBalanceTotal FROM customers`).get() as { customerBalanceTotal: number };
  const supplierSummary = db.prepare(`SELECT COALESCE(SUM(balance), 0) as supplierBalanceTotal FROM suppliers`).get() as { supplierBalanceTotal: number };
  const treasuryBalances = getPreferredTreasuryBalances();
  const ledgerCoverage = getLedgerCoverageSnapshot();
  const operationalLedgerCoverage = getOperationalLedgerCoverageSnapshot();
  const partnerLedgerCoverage = getPartnerLedgerCoverageSnapshot();
  const accountingMapSnapshot = getAccountingMapSnapshot();
  const financialControlSnapshot = getFinancialControlSnapshot();

  const paymentMethods = db.prepare(`
    SELECT sp.method as method, COALESCE(SUM(sp.amount), 0) as total
    FROM sale_payments sp
    JOIN sales s ON s.id = sp.sale_id AND s.status = 'posted'${salesDateFilter.clause}
    GROUP BY sp.method
  `).all(...salesDateFilter.params) as Array<{ method: string; total: number }>;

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
    topProducts: productAnalytics.topSellingProducts.slice(0, 5).map((row) => ({ productId: row.productId, name: row.name, qty: row.netSoldQty, total: row.revenue })),
    lowStock: productAnalytics.lowStockRows.slice(0, 10).map((row) => ({ productId: row.productId, name: row.name, sku: row.sku, qtyOnHand: row.qtyOnHand, minStock: row.minStock })),
    paymentMethods,
    repairPaymentMethods,
    consistency,
    ledgerCoverage,
    operationalLedgerCoverage,
    partnerLedgerCoverage,
    accountingMapSnapshot,
    netSales: (salesSummary.salesTotal ?? 0) - (returnsSummary.returnsTotal ?? 0),
    netOperational: ((salesSummary.salesTotal ?? 0) - (returnsSummary.returnsTotal ?? 0)) - (expensesSummary.expensesTotal ?? 0) - (commissionsSummary.commissionsTotal ?? 0),
    financialControlSnapshot
  };
}

export function getReportDrilldownData(metricKey: string, filters: DateRangeFilter = {}) {
  const salesDateColumn = getRequiredDateColumn('sales');
  const returnsDateColumn = getRequiredDateColumn('returns');
  const expensesDateColumn = getRequiredDateColumn('expenses');
  const salesDateFilter = buildReportDateFilter({ reportName: 'report_drilldown', tableName: 'sales', alias: 's', filters });
  const returnsDateFilter = buildReportDateFilter({ reportName: 'report_drilldown', tableName: 'returns', alias: 'r', filters });
  const expensesDateFilter = buildReportDateFilter({ reportName: 'report_drilldown', tableName: 'expenses', alias: 'e', filters });

  if (metricKey === 'sales' || metricKey === 'net_sales') {
    const rows = db.prepare(`
      SELECT s.id, s.invoice_no as title,
             CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as subtitle,
             s.total as amount, s.${salesDateColumn} as date, s.customer_id as referenceId
      FROM sales s
      LEFT JOIN customers c ON c.id = s.customer_id
      WHERE s.status = 'posted'${salesDateFilter.clause}
      ORDER BY s.${salesDateColumn} DESC
      LIMIT 150
    `).all(...salesDateFilter.params);
    const total = rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    return {
      metricKey: metricKey as any,
      title: metricKey === 'net_sales' ? 'صافي المبيعات' : 'المبيعات',
      summary: `${rows.length} سجلًا`,
      total: roundMoney(total),
      rows
    };
  }

  if (metricKey === 'expenses') {
    const rows = db.prepare(`
      SELECT e.id, e.note as title, e.amount as amount, ec.name as subtitle, e.${expensesDateColumn} as date, e.id as referenceId
      FROM expenses e
      LEFT JOIN expense_categories ec ON ec.id = e.category_id
      WHERE 1 = 1${expensesDateFilter.clause}
      ORDER BY e.${expensesDateColumn} DESC
      LIMIT 150
    `).all(...expensesDateFilter.params);
    const total = rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    return {
      metricKey: 'expenses',
      title: 'المصروفات',
      summary: `${rows.length} سجلًا`,
      total: roundMoney(total),
      rows
    };
  }

  if (metricKey === 'inventory') {
    const rows = db.prepare(`
      SELECT si.product_id as id, si.name_snapshot as title, SUM(si.qty) as amount, COALESCE(SUM(si.line_total), 0) as subtitle,
             MAX(s.${salesDateColumn}) as date, si.product_id as referenceId
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id AND s.status = 'posted'${salesDateFilter.clause}
      GROUP BY si.product_id, si.name_snapshot
      ORDER BY amount DESC
      LIMIT 150
    `).all(...salesDateFilter.params);
    const total = rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    return {
      metricKey: 'inventory',
      title: 'حركة المخزون',
      summary: `${rows.length} عنصرًا`,
      total: roundMoney(total),
      rows
    };
  }

  const rows = db.prepare(`
    SELECT r.id, r.return_no as title,
           CASE WHEN c.id IS NULL OR COALESCE(c.is_anonymous, 0) = 1 OR COALESCE(c.customer_mode, 'registered') = 'anonymous' THEN 'بيع سريع' ELSE c.name END as subtitle,
           r.total as amount, r.${returnsDateColumn} as date, r.id as referenceId
    FROM returns r
    LEFT JOIN customers c ON c.id = r.customer_id
    WHERE 1 = 1${returnsDateFilter.clause}
    ORDER BY r.${returnsDateColumn} DESC
    LIMIT 150
  `).all(...returnsDateFilter.params);
  const total = rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  return {
    metricKey: 'differences',
    title: 'المرتجعات والفروقات',
    summary: `${rows.length} سجلًا`,
    total: roundMoney(total),
    rows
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
