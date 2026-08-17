import { db } from '../../db/database.js';
import {
  buildReportDateFilter,
  roundMoney,
  type DateRangeFilter
} from '../query/shared.js';
import {
  calculateProductHealth,
  summarizeProductHealth
} from './product-health.service.js';
import {
  calculateProductInventoryIntelligence,
  summarizeInventoryIntelligence
} from './inventory-intelligence.service.js';
import { generateProductRecommendations } from './product-recommendations.service.js';
import {
  calculateCostAccuracy,
  summarizeCostAccuracy
} from './cost-accuracy.service.js';
import { FeasibilityInsightsService } from './feasibility-insights.service.js';
import {
  calculateScenarioResult,
  confidenceLevelFromScore,
  safePct as sharedSafePct
} from '../../../shared/utils/feasibility.js';
import type {
  CostAccuracyAnalysis,
  FeasibilityAnalysis,
  FeasibilityAnalysisFilters,
  FeasibilityConfidenceBadge,
  FeasibilityCostSource,
  FeasibilityDataWarning,
  FeasibilityExpenseRow,
  FeasibilityInsightItem,
  FeasibilityOverview,
  FeasibilityProductDecision,
  FeasibilityProductProfitabilityRow,
  FeasibilityProductRow,
  FeasibilityProductStatus,
  FeasibilityScenarioInput,
  FeasibilityScenarioResult
} from '../../../shared/types/ipc.js';

type ProductBaseRow = {
  productId: string;
  sku: string;
  name: string;
  isActive: number;
  categoryName: string | null;
  supplierName: string | null;
  stockQty: number;
  minStock: number;
  reorderQty: number;
  salePrice: number;
  productCost: number;
  avgPurchaseCost: number | null;
  unitCost: number;
  costSource: FeasibilityCostSource;
  updatedAt: string | null;
};

type ProductAggRow = {
  productId: string;
  qty: number;
  total: number;
  lastSaleAt?: string | null;
};

type ProductTimelineRow = {
  productId: string;
  lastPurchaseAt?: string | null;
  lastReturnAt?: string | null;
  lastStockMovementAt?: string | null;
  lastCostChangeAt?: string | null;
  purchaseHistoryCount?: number;
  purchaseCostSpreadPct?: number | null;
  supplierName?: string | null;
  primarySupplierSharePct?: number | null;
};

type ExpenseSummary = {
  rows: FeasibilityExpenseRow[];
  directExpenses: number;
  payrollExpenses: number;
  commissionExpenses: number;
  total: number;
  count: number;
};

function formatDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function cleanDate(value: unknown) {
  const text = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  return text;
}

function defaultFilters() {
  const now = new Date();
  const from = new Date(now);
  from.setDate(now.getDate() - 29);
  return { from: formatDate(from), to: formatDate(now) };
}

function normalizeFilters(filters: FeasibilityAnalysisFilters = {}) {
  const fallback = defaultFilters();
  const from = cleanDate(filters.from) || fallback.from;
  const to = cleanDate(filters.to) || fallback.to;
  if (new Date(`${from}T00:00:00.000Z`).getTime() > new Date(`${to}T00:00:00.000Z`).getTime()) {
    return fallback;
  }
  return { from, to };
}

function periodDays(filters: DateRangeFilter) {
  const from = cleanDate(filters.from);
  const to = cleanDate(filters.to);
  if (!from || !to) return 30;
  const diff = new Date(`${to}T00:00:00.000Z`).getTime() - new Date(`${from}T00:00:00.000Z`).getTime();
  return Math.max(1, Math.floor(diff / 86400000) + 1);
}

function safePct(value: number, total: number) {
  return total > 0 ? roundMoney((value / total) * 100) : 0;
}

function safeDiv(value: number, total: number) {
  return total > 0 ? value / total : 0;
}

function confidenceLabel(level: FeasibilityConfidenceBadge['level']) {
  if (level === 'high') return 'ثقة عالية';
  if (level === 'medium') return 'ثقة متوسطة';
  if (level === 'low') return 'ثقة منخفضة';
  return 'ثقة حرجة';
}

function buildProductConfidence(input: {
  product: FeasibilityProductRow;
  timeline?: { purchaseHistoryCount?: number } | null | unknown;
  costAccuracy?: CostAccuracyAnalysis;
}): FeasibilityConfidenceBadge {
  const timeline = (input.timeline ?? {}) as { purchaseHistoryCount?: number };
  let score = input.costAccuracy?.confidenceScore ?? 60;
  if ((input.product.soldQty ?? 0) <= 0) score -= 15;
  if ((timeline.purchaseHistoryCount ?? 0) <= 0) score -= 10;
  if ((input.product.daysSinceLastSale ?? 0) >= 90 && input.product.stockQty > 0) score -= 10;
  if ((input.product.warnings?.length ?? 0) >= 3) score -= 10;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = confidenceLevelFromScore(score);
  const reason = input.costAccuracy?.marginWarning
    ?? ((timeline.purchaseHistoryCount ?? 0) <= 0
      ? 'الثقة متأثرة بضعف سجل الشراء.'
      : 'الثقة مبنية على جودة التكلفة وحجم الحركة في الفترة.');
  return {
    score,
    level,
    label: `${confidenceLabel(level)} (${score}%)`,
    reason
  };
}

function clampNumber(value: unknown, fallback: number, min: number, max: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, numeric));
}

function daysSince(dateValue: string | null | undefined) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
}

function tableExists(tableName: string) {
  const row = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function mapByProduct<T extends { productId: string }>(rows: T[]) {
  return new Map(rows.map((row) => [row.productId, row]));
}

function classifyStatus(input: {
  unitCost: number;
  salePrice: number;
  netProfit: number;
  marginPct: number;
  stockQty: number;
  netSoldQty: number;
  coverageDays: number | null;
  missingCost: boolean;
}) {
  if (input.missingCost || input.salePrice <= 0) return 'risk' satisfies FeasibilityProductStatus;
  if (input.netProfit < 0) return 'loss' satisfies FeasibilityProductStatus;
  if (input.stockQty > 0 && (input.netSoldQty <= 0 || (input.coverageDays !== null && input.coverageDays >= 90))) return 'stagnant' satisfies FeasibilityProductStatus;
  if (input.marginPct < 12) return 'weak' satisfies FeasibilityProductStatus;
  return 'profitable' satisfies FeasibilityProductStatus;
}

function statusLabel(status: FeasibilityProductStatus) {
  const labels = {
    profitable: 'مربح',
    weak: 'ضعيف',
    stagnant: 'راكد',
    loss: 'خاسر',
    risk: 'خطر'
  };
  return labels[status as keyof typeof labels] ?? 'يحتاج مراجعة';
}

function classifyDecision(row: {
  status: FeasibilityProductStatus;
  marginPct: number;
  coverageDays: number | null;
  stockQty: number;
  netSoldQty: number;
  missingCost: boolean;
}) {
  if (row.missingCost) return 'complete_data' satisfies FeasibilityProductDecision;
  if (row.status === 'loss' || row.marginPct < 8) return 'adjust_price' satisfies FeasibilityProductDecision;
  if (row.status === 'stagnant') return 'liquidate' satisfies FeasibilityProductDecision;
  if (row.netSoldQty > 0 && (row.stockQty <= 0 || (row.coverageDays !== null && row.coverageDays <= 10))) return 'reorder' satisfies FeasibilityProductDecision;
  return 'keep' satisfies FeasibilityProductDecision;
}

function decisionLabel(decision: FeasibilityProductDecision) {
  const labels: Record<FeasibilityProductDecision, string> = {
    keep: 'استمر',
    reorder: 'إعادة شراء',
    liquidate: 'تصفية',
    stop: 'إيقاف',
    adjust_price: 'تعديل سعر',
    complete_data: 'استكمال البيانات'
  };
  return labels[decision];
}

function buildCostWarnings(row: {
  costSource: FeasibilityCostSource;
  unitCost: number;
  productCost: number | null;
  avgPurchaseCost: number | null;
  costVariancePct: number | null;
  soldQty: number;
  marginPct: number;
  coverageDays: number | null;
  stockQty: number;
}) {
  const warnings: string[] = [];
  if (row.costSource === 'missing') warnings.push('لا توجد تكلفة معتمدة للمنتج.');
  if (row.unitCost <= 0) warnings.push('التكلفة الحالية صفرية أو غير صالحة.');
  if (row.soldQty > 0 && row.unitCost <= 0) warnings.push('تمت مبيعات بدون تكلفة قابلة للاعتماد.');
  if (row.productCost !== null && row.avgPurchaseCost !== null && row.costVariancePct !== null && Math.abs(row.costVariancePct) >= 20) {
    warnings.push(`يوجد فرق ${row.costVariancePct}% بين تكلفة المنتج ومتوسط الشراء.`);
  }
  if (row.marginPct < 8 && row.soldQty > 0) warnings.push('هامش الربح منخفض قياسًا بحركة المنتج.');
  if (row.coverageDays !== null && row.coverageDays >= 90 && row.stockQty > 0) warnings.push('المخزون الحالي يغطي فترة طويلة بشكل مقلق.');
  return warnings;
}

function fetchExpenseSummary(filters: { from: string; to: string }): ExpenseSummary {
  const expenseDateFilter = buildReportDateFilter({ reportName: 'feasibility.expenses', tableName: 'expenses', alias: 'e', filters });
  const rows = db.prepare(`
    SELECT COALESCE(ec.name, 'غير مصنف') as categoryName, COALESCE(SUM(e.amount), 0) as total, COUNT(e.id) as count
    FROM expenses e
    LEFT JOIN expense_categories ec ON ec.id = e.category_id
    WHERE 1 = 1${expenseDateFilter.clause}
    GROUP BY COALESCE(ec.name, 'غير مصنف')
    ORDER BY total DESC
  `).all(...expenseDateFilter.params) as Array<{ categoryName: string; total: number; count: number }>;

  const directExpenses = roundMoney(rows.reduce((sum, row) => sum + Number(row.total ?? 0), 0));
  const expenseRows: FeasibilityExpenseRow[] = rows.map((row) => ({
    categoryName: row.categoryName,
    amount: roundMoney(Number(row.total ?? 0)),
    sharePct: 0,
    source: 'expenses'
  }));

  let payrollExpenses = 0;
  if (tableExists('staff_payroll_payment_events')) {
    const payrollFilter = buildReportDateFilter({ reportName: 'feasibility.payroll_payments', tableName: 'staff_payroll_payment_events', alias: 'spe', filters });
    const row = db.prepare(`
      SELECT COALESCE(SUM(spe.amount), 0) as total
      FROM staff_payroll_payment_events spe
      WHERE 1 = 1${payrollFilter.clause}
    `).get(...payrollFilter.params) as { total: number } | undefined;
    payrollExpenses = roundMoney(Number(row?.total ?? 0));
  } else if (tableExists('staff_payroll_runs')) {
    const payrollFilter = buildReportDateFilter({ reportName: 'feasibility.payroll_runs', tableName: 'staff_payroll_runs', alias: 'spr', filters });
    const row = db.prepare(`
      SELECT COALESCE(SUM(COALESCE(spr.payment_amount, spr.net_total, 0)), 0) as total
      FROM staff_payroll_runs spr
      WHERE spr.status = 'paid'${payrollFilter.clause}
    `).get(...payrollFilter.params) as { total: number } | undefined;
    payrollExpenses = roundMoney(Number(row?.total ?? 0));
  }

  let commissionExpenses = 0;
  if (tableExists('sales_staff_commissions')) {
    const commissionFilter = buildReportDateFilter({ reportName: 'feasibility.sales_staff_commissions', tableName: 'sales_staff_commissions', alias: 'ssc', filters });
    const row = db.prepare(`
      SELECT COALESCE(SUM(ssc.commission_amount), 0) as total
      FROM sales_staff_commissions ssc
      WHERE 1 = 1${commissionFilter.clause}
    `).get(...commissionFilter.params) as { total: number } | undefined;
    commissionExpenses = roundMoney(Number(row?.total ?? 0));
  }

  if (payrollExpenses > 0) expenseRows.push({ categoryName: 'مرتبات مدفوعة', amount: payrollExpenses, sharePct: 0, source: 'payroll' });
  if (commissionExpenses > 0) expenseRows.push({ categoryName: 'عمولات بيع', amount: commissionExpenses, sharePct: 0, source: 'commission' });

  const total = roundMoney(directExpenses + payrollExpenses + commissionExpenses);
  return {
    rows: expenseRows.map((row) => ({ ...row, sharePct: safePct(row.amount, total) })),
    directExpenses,
    payrollExpenses,
    commissionExpenses,
    total,
    count: rows.reduce((sum, row) => sum + Number(row.count ?? 0), 0)
  };
}

function fetchProducts(filters: { from: string; to: string }) {
  const salesDateFilter = buildReportDateFilter({ reportName: 'feasibility.product_sales', tableName: 'sales', alias: 's', filters });
  const returnsDateFilter = buildReportDateFilter({ reportName: 'feasibility.product_returns', tableName: 'returns', alias: 'r', filters });
  const days = periodDays(filters);

  const products = db.prepare(`
    WITH inventory_totals AS (
      SELECT product_id as productId, COALESCE(SUM(qty_on_hand), 0) as stockQty
      FROM inventory_balances
      GROUP BY product_id
    ),
    purchase_base AS (
      SELECT pi.product_id as productId, COALESCE(SUM(pi.qty), 0) as purchasedQty, COALESCE(SUM(pi.qty * pi.cost), 0) as purchasedCost
      FROM purchase_items pi
      JOIN purchases p ON p.id = pi.purchase_id
      WHERE p.status = 'posted'
      GROUP BY pi.product_id
    ),
    supplier_return_base AS (
      SELECT pi.product_id as productId, COALESCE(SUM(sri.qty), 0) as returnedQty, COALESCE(SUM(sri.qty * pi.cost), 0) as returnedCost
      FROM supplier_return_items sri
      JOIN purchase_items pi ON pi.id = sri.purchase_item_id
      JOIN supplier_returns sr ON sr.id = sri.supplier_return_id
      GROUP BY pi.product_id
    ),
    purchase_costs AS (
      SELECT
        pb.productId,
        CASE
          WHEN (pb.purchasedQty - COALESCE(srb.returnedQty, 0)) > 0
          THEN (pb.purchasedCost - COALESCE(srb.returnedCost, 0)) / (pb.purchasedQty - COALESCE(srb.returnedQty, 0))
          ELSE NULL
        END as avgPurchaseCost
      FROM purchase_base pb
      LEFT JOIN supplier_return_base srb ON srb.productId = pb.productId
    )
    SELECT
      p.id as productId,
      p.sku,
      p.name,
      COALESCE(p.is_active, 1) as isActive,
      c.name as categoryName,
      COALESCE(NULLIF(TRIM(COALESCE(p.supplier_name, '')), ''), NULL) as supplierName,
      COALESCE(inv.stockQty, 0) as stockQty,
      COALESCE(p.min_stock, 0) as minStock,
      COALESCE(p.reorder_qty, 0) as reorderQty,
      COALESCE(p.price_retail, 0) as salePrice,
      COALESCE(p.cost_price, 0) as productCost,
      pc.avgPurchaseCost as avgPurchaseCost,
      COALESCE(NULLIF(pc.avgPurchaseCost, 0), NULLIF(p.cost_price, 0), 0) as unitCost,
      p.updated_at as updatedAt,
      CASE
        WHEN pc.avgPurchaseCost IS NOT NULL AND pc.avgPurchaseCost > 0 THEN 'actual_purchase'
        WHEN COALESCE(p.cost_price, 0) > 0 THEN 'product_cost'
        ELSE 'missing'
      END as costSource
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN inventory_totals inv ON inv.productId = p.id
    LEFT JOIN purchase_costs pc ON pc.productId = p.id
    ORDER BY p.name ASC
  `).all() as ProductBaseRow[];

  const salesRows = db.prepare(`
    SELECT si.product_id as productId, COALESCE(SUM(si.qty), 0) as qty, COALESCE(SUM(si.line_total), 0) as total
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'posted'${salesDateFilter.clause}
    GROUP BY si.product_id
  `).all(...salesDateFilter.params) as ProductAggRow[];

  const returnRows = db.prepare(`
    SELECT si.product_id as productId, COALESCE(SUM(ri.qty), 0) as qty, COALESCE(SUM(ri.refund_total), 0) as total
    FROM return_items ri
    JOIN sale_items si ON si.id = ri.sale_item_id
    JOIN returns r ON r.id = ri.return_id
    WHERE 1 = 1${returnsDateFilter.clause}
    GROUP BY si.product_id
  `).all(...returnsDateFilter.params) as ProductAggRow[];

  const lastSaleRows = db.prepare(`
    SELECT si.product_id as productId, MAX(s.created_at) as lastSaleAt, 0 as qty, 0 as total
    FROM sale_items si
    JOIN sales s ON s.id = si.sale_id
    WHERE s.status = 'posted'
    GROUP BY si.product_id
  `).all() as ProductAggRow[];

  const lastReturnRows = db.prepare(`
    SELECT si.product_id as productId, MAX(r.created_at) as lastReturnAt
    FROM return_items ri
    JOIN sale_items si ON si.id = ri.sale_item_id
    JOIN returns r ON r.id = ri.return_id
    GROUP BY si.product_id
  `).all() as ProductTimelineRow[];

  const purchaseTimelineRows = db.prepare(`
    WITH purchase_cost_stats AS (
      SELECT
        pi.product_id as productId,
        COUNT(*) as purchaseHistoryCount,
        MAX(COALESCE(p.posted_at, p.created_at)) as lastPurchaseAt,
        CASE
          WHEN AVG(NULLIF(pi.cost, 0)) > 0 THEN ((MAX(pi.cost) - MIN(pi.cost)) / AVG(NULLIF(pi.cost, 0))) * 100
          ELSE NULL
        END as purchaseCostSpreadPct
      FROM purchase_items pi
      JOIN purchases p ON p.id = pi.purchase_id
      WHERE p.status = 'posted'
      GROUP BY pi.product_id
    ),
    ranked_suppliers AS (
      SELECT
        pi.product_id as productId,
        s.name as supplierName,
        COUNT(*) as purchaseLines,
        MAX(COALESCE(p.posted_at, p.created_at)) as latestPurchaseAt,
        ROW_NUMBER() OVER (
          PARTITION BY pi.product_id
          ORDER BY COUNT(*) DESC, MAX(COALESCE(p.posted_at, p.created_at)) DESC
        ) as rn
      FROM purchase_items pi
      JOIN purchases p ON p.id = pi.purchase_id
      JOIN suppliers s ON s.id = p.supplier_id
      WHERE p.status = 'posted'
      GROUP BY pi.product_id, s.name
    ),
    supplier_totals AS (
      SELECT productId, SUM(purchaseLines) as totalLines
      FROM ranked_suppliers
      GROUP BY productId
    )
    SELECT
      pcs.productId,
      pcs.lastPurchaseAt,
      pcs.lastPurchaseAt as lastCostChangeAt,
      ROUND(pcs.purchaseCostSpreadPct, 1) as purchaseCostSpreadPct,
      pcs.purchaseHistoryCount,
      rs.supplierName,
      CASE
        WHEN st.totalLines > 0 THEN ROUND((rs.purchaseLines * 100.0) / st.totalLines, 1)
        ELSE NULL
      END as primarySupplierSharePct
    FROM purchase_cost_stats pcs
    LEFT JOIN ranked_suppliers rs ON rs.productId = pcs.productId AND rs.rn = 1
    LEFT JOIN supplier_totals st ON st.productId = pcs.productId
  `).all() as ProductTimelineRow[];

  const lastStockMovementRows = tableExists('inventory_movements')
    ? db.prepare(`
      SELECT product_id as productId, MAX(created_at) as lastStockMovementAt
      FROM inventory_movements
      GROUP BY product_id
    `).all() as ProductTimelineRow[]
    : [];

  const salesMap = mapByProduct(salesRows);
  const returnMap = mapByProduct(returnRows);
  const lastSaleMap = mapByProduct(lastSaleRows);
  const lastReturnMap = mapByProduct(lastReturnRows);
  const purchaseTimelineMap = mapByProduct(purchaseTimelineRows);
  const lastStockMovementMap = mapByProduct(lastStockMovementRows);

  const rows: FeasibilityProductRow[] = products.map((product) => {
    const sales = salesMap.get(product.productId);
    const returns = returnMap.get(product.productId);
    const purchaseTimeline = purchaseTimelineMap.get(product.productId);
    const soldQty = roundMoney(Number(sales?.qty ?? 0));
    const returnedQty = roundMoney(Number(returns?.qty ?? 0));
    const netSoldQty = roundMoney(soldQty - returnedQty);
    const revenue = roundMoney(Number(sales?.total ?? 0) - Number(returns?.total ?? 0));
    const unitCost = roundMoney(Number(product.unitCost ?? 0));
    const salePrice = roundMoney(Number(product.salePrice ?? 0));
    const unitProfit = roundMoney(salePrice - unitCost);
    const profitMarginPct = safePct(unitProfit, salePrice);
    const cost = roundMoney(Math.max(0, netSoldQty) * unitCost);
    const netProfit = roundMoney(revenue - cost);
    const averageDailySales = roundMoney(Math.max(0, netSoldQty) / days);
    const inventoryCoverageDays = averageDailySales > 0 ? roundMoney(Number(product.stockQty ?? 0) / averageDailySales) : null;
    const stockQty = roundMoney(Number(product.stockQty ?? 0));
    const stockCostValue = roundMoney(stockQty * unitCost);
    const avgPurchaseCost = product.avgPurchaseCost === null || product.avgPurchaseCost === undefined ? null : roundMoney(Number(product.avgPurchaseCost));
    const productCost = Number(product.productCost ?? 0) > 0 ? roundMoney(Number(product.productCost ?? 0)) : null;
    const costVariancePct = avgPurchaseCost !== null && productCost !== null && productCost > 0
      ? roundMoney(((avgPurchaseCost - productCost) / productCost) * 100)
      : null;
    const lastSaleAt = lastSaleMap.get(product.productId)?.lastSaleAt ?? null;
    const lastPurchaseAt = purchaseTimeline?.lastPurchaseAt ?? null;
    const lastReturnAt = lastReturnMap.get(product.productId)?.lastReturnAt ?? null;
    const lastStockMovementAt = lastStockMovementMap.get(product.productId)?.lastStockMovementAt ?? null;
    const lastCostChangeAt = purchaseTimeline?.lastCostChangeAt ?? product.updatedAt ?? null;
    const currentDaysSinceLastSale = daysSince(lastSaleAt);
    const profitToCapitalPct = stockCostValue > 0 ? roundMoney((netProfit / stockCostValue) * 100) : null;
    const averageSellingPrice = netSoldQty > 0 ? roundMoney(revenue / netSoldQty) : salePrice;
    const averageCost = netSoldQty > 0 ? roundMoney(cost / netSoldQty) : unitCost;
    const roiPct = cost > 0 ? roundMoney(sharedSafePct(netProfit, cost)) : null;
    const warnings = buildCostWarnings({
      costSource: product.costSource,
      unitCost,
      productCost,
      avgPurchaseCost,
      costVariancePct,
      soldQty,
      marginPct: profitMarginPct,
      coverageDays: inventoryCoverageDays,
      stockQty
    });
    const status = classifyStatus({
      unitCost,
      salePrice,
      netProfit,
      marginPct: profitMarginPct,
      stockQty,
      netSoldQty,
      coverageDays: inventoryCoverageDays,
      missingCost: product.costSource === 'missing' || unitCost <= 0
    });
    const decision = classifyDecision({
      status,
      marginPct: profitMarginPct,
      coverageDays: inventoryCoverageDays,
      stockQty,
      netSoldQty,
      missingCost: product.costSource === 'missing' || unitCost <= 0
    });

    return {
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      isActive: product.isActive,
      categoryName: product.categoryName ?? null,
      supplierName: product.supplierName ?? purchaseTimeline?.supplierName ?? null,
      purchaseHistoryCount: purchaseTimeline?.purchaseHistoryCount ?? 0,
      purchaseCostSpreadPct: purchaseTimeline?.purchaseCostSpreadPct ?? null,
      primarySupplierSharePct: purchaseTimeline?.primarySupplierSharePct ?? null,
      unitCost,
      costSource: product.costSource,
      productCost,
      avgPurchaseCost,
      costVariancePct,
      salePrice,
      unitProfit,
      profitMarginPct,
      soldQty,
      returnedQty,
      netSoldQty,
      revenue,
      cost,
      netProfit,
      averageSellingPrice,
      averageCost,
      roiPct,
      revenueContributionPct: 0,
      turnoverRate: stockQty > 0 ? roundMoney(Math.max(0, netSoldQty) / stockQty) : 0,
      averageDailySales,
      inventoryCoverageDays,
      stockQty,
      minStock: roundMoney(product.minStock),
      reorderQty: roundMoney(product.reorderQty),
      stockCostValue,
      stockRetailValue: roundMoney(stockQty * salePrice),
      lastSaleAt,
      lastPurchaseAt,
      lastReturnAt,
      lastCostChangeAt,
      lastStockMovementAt,
      daysSinceLastSale: currentDaysSinceLastSale,
      profitToCapitalPct,
      status,
      statusLabel: statusLabel(status),
      decision,
      decisionLabel: decisionLabel(decision),
      warnings,
      timeline: {
        lastSaleAt,
        lastPurchaseAt,
        lastCostChangeAt,
        lastReturnAt,
        lastStockMovementAt
      }
    };
  });

  return { rows, days };
}

function toLegacyInsight(item: FeasibilityAnalysis['insightsReport']['insights'][number]): FeasibilityInsightItem {
  return {
    key: item.id,
    title: item.title,
    message: item.description,
    tone: item.severity === 'critical' ? 'danger' : item.severity === 'warning' ? 'warning' : 'neutral',
    impactAmount: item.metric ?? undefined,
    productId: item.productId ?? null,
    action: item.recommendation
  };
}

export class FeasibilityService {
  getAnalysis(input: FeasibilityAnalysisFilters = {}): FeasibilityAnalysis {
    const filters = normalizeFilters(input);
    const days = periodDays(filters);
    const generatedAt = new Date().toISOString();
    const warnings: FeasibilityDataWarning[] = [];

    const salesDateFilter = buildReportDateFilter({ reportName: 'feasibility.sales', tableName: 'sales', alias: 's', filters });
    const returnsDateFilter = buildReportDateFilter({ reportName: 'feasibility.returns', tableName: 'returns', alias: 'r', filters });
    const productsResult = fetchProducts(filters);
    const productRows = productsResult.rows;
    const expenseSummary = fetchExpenseSummary(filters);

    const salesSummary = db.prepare(`
      SELECT COUNT(s.id) as invoicesCount, COALESCE(SUM(s.total), 0) as invoiceTotal
      FROM sales s
      WHERE s.status = 'posted'${salesDateFilter.clause}
    `).get(...salesDateFilter.params) as { invoicesCount: number; invoiceTotal: number } | undefined;

    const returnsSummary = db.prepare(`
      SELECT COUNT(r.id) as returnsCount, COALESCE(SUM(r.total), 0) as returnsTotal
      FROM returns r
      WHERE 1 = 1${returnsDateFilter.clause}
    `).get(...returnsDateFilter.params) as { returnsCount: number; returnsTotal: number } | undefined;

    const revenue = roundMoney(productRows.reduce((sum, row) => sum + row.revenue, 0));
    const cogs = roundMoney(productRows.reduce((sum, row) => sum + row.cost, 0));
    const grossProfit = roundMoney(revenue - cogs);
    const expenses = expenseSummary.total;
    const netProfit = roundMoney(grossProfit - expenses);
    const grossMarginPct = safePct(grossProfit, revenue);
    const netMarginPct = safePct(netProfit, revenue);
    const expenseRatioPct = safePct(expenses, revenue);
    const cogsRatioPct = safePct(cogs, revenue);
    const averageInvoice = Number(salesSummary?.invoicesCount ?? 0) > 0
      ? roundMoney(Number(salesSummary?.invoiceTotal ?? 0) / Number(salesSummary?.invoicesCount ?? 1))
      : 0;

    const productsMissingCost = productRows.filter((row) => row.costSource === 'missing' || row.unitCost <= 0).length;
    const productsUsingPurchaseCost = productRows.filter((row) => row.costSource === 'actual_purchase').length;
    const productsUsingProductCost = productRows.filter((row) => row.costSource === 'product_cost').length;
    if (Number(salesSummary?.invoicesCount ?? 0) === 0) warnings.push({ code: 'no_sales', severity: 'warning', message: 'لا توجد مبيعات مرحلة في الفترة المحددة.' });
    if (expenseSummary.total <= 0) warnings.push({ code: 'no_expenses', severity: 'warning', message: 'لا توجد مصروفات مسجلة في الفترة، وقد يكون صافي الربح مضللًا.' });
    if (productsMissingCost > 0) warnings.push({ code: 'missing_costs', severity: 'danger', message: `${productsMissingCost} منتجًا يحتاج إلى تكلفة أو مراجعة تكلفة.` });

    const stockCostValue = roundMoney(productRows.reduce((sum, row) => sum + row.stockCostValue, 0));
    const stockRetailValue = roundMoney(productRows.reduce((sum, row) => sum + row.stockRetailValue, 0));
    const totalStockQty = roundMoney(productRows.reduce((sum, row) => sum + row.stockQty, 0));
    const inventoryCoverageDays = productRows.reduce((sum, row) => sum + row.averageDailySales, 0) > 0
      ? roundMoney(totalStockQty / productRows.reduce((sum, row) => sum + row.averageDailySales, 0))
      : null;
    const deadStockRows = productRows.filter((row) => row.stockQty > 0 && ((row.daysSinceLastSale ?? 999) >= 45 || row.netSoldQty <= 0));
    const reorderCandidates = productRows.filter((row) => row.decision === 'reorder');
    const liquidationCandidates = productRows.filter((row) => row.decision === 'liquidate');
    const lossMakingProducts = productRows.filter((row) => row.status === 'loss');
    const weakMarginProducts = productRows.filter((row) => row.status === 'weak');
    const topProfitProducts = [...productRows].sort((a, b) => b.netProfit - a.netProfit).slice(0, 10);
    const topSellingProducts = [...productRows].sort((a, b) => b.netSoldQty - a.netSoldQty).slice(0, 10);

    const breakEvenSales = grossMarginPct > 0 ? roundMoney(expenses / (grossMarginPct / 100)) : null;
    const requiredDailySales = breakEvenSales !== null ? roundMoney(breakEvenSales / days) : null;
    const actualDailySales = roundMoney(revenue / days);
    const breakEvenGap = breakEvenSales !== null ? roundMoney(revenue - breakEvenSales) : null;
    const monthlyNetProfit = roundMoney((netProfit / days) * 30);
    const capitalRecoveryMonths = monthlyNetProfit > 0 ? roundMoney(stockCostValue / monthlyNetProfit) : null;

    const inventoryRows = productRows.map((row) => calculateProductInventoryIntelligence(row));
    const inventoryByProduct = new Map(inventoryRows.map((row) => [row.productId, row]));
    const inventorySummary = summarizeInventoryIntelligence(inventoryRows);

    const costAccuracyAnalyses = productRows.map((row) => calculateCostAccuracy(row));
    const costAccuracyByProduct = new Map(costAccuracyAnalyses.map((row) => [row.productId, row]));
    const costAccuracySummary = summarizeCostAccuracy(costAccuracyAnalyses);

    const seededProducts = productRows.map((row) => ({
      ...row,
      revenueContributionPct: revenue > 0 ? roundMoney(sharedSafePct(row.revenue, revenue)) : 0,
      inventory: inventoryByProduct.get(row.productId),
      costAccuracy: costAccuracyByProduct.get(row.productId)
    }));

    const healthRows = seededProducts.map((row) => calculateProductHealth(row));
    const healthByProduct = new Map(healthRows.map((row) => [row.productId, row]));
    const seededProductsWithDecision = seededProducts.map((row) => ({
      ...row,
      health: healthByProduct.get(row.productId),
      confidence: buildProductConfidence({
        product: { ...row, health: healthByProduct.get(row.productId) },
        timeline: row.timeline,
        costAccuracy: row.costAccuracy
      }),
      recommendations: generateProductRecommendations({ ...row, health: healthByProduct.get(row.productId) })
    }));

    const draft: FeasibilityAnalysis = {
      generatedAt,
      filters,
      period: {
        from: filters.from,
        to: filters.to,
        days,
        label: `من ${filters.from} إلى ${filters.to}`
      },
      executiveOverview: {
        verdict: netProfit > 0 ? (netMarginPct >= 15 ? 'مربح' : 'مربح بهامش ضعيف') : (revenue > 0 ? 'خاسر' : 'غير كاف للحكم'),
        revenue,
        cogs,
        grossProfit,
        expenses,
        netProfit,
        profitMarginPct: netMarginPct,
        averageDailyRevenue: actualDailySales,
        requiredDailyRevenue: requiredDailySales,
        breakEvenGap,
        topAction: reorderCandidates[0] ? 'راجع أولويات إعادة الشراء' : 'راجع الهامش والمصروفات'
      },
      financialHealth: {
        invoicesCount: Number(salesSummary?.invoicesCount ?? 0),
        returnsCount: Number(returnsSummary?.returnsCount ?? 0),
        returnsTotal: roundMoney(Number(returnsSummary?.returnsTotal ?? 0)),
        averageInvoice,
        grossMarginPct,
        netMarginPct,
        cogsRatioPct,
        expenseRatioPct,
        dailyNetProfit: roundMoney(netProfit / days),
        payrollExpenses: expenseSummary.payrollExpenses,
        commissionExpenses: expenseSummary.commissionExpenses
      },
      productProfitability: {
        productsCount: seededProductsWithDecision.length,
        profitableCount: seededProductsWithDecision.filter((row) => row.status === 'profitable').length,
        weakCount: seededProductsWithDecision.filter((row) => row.status === 'weak').length,
        stagnantCount: seededProductsWithDecision.filter((row) => row.status === 'stagnant').length,
        lossCount: seededProductsWithDecision.filter((row) => row.status === 'loss').length,
        riskCount: seededProductsWithDecision.filter((row) => row.status === 'risk').length,
        topProfitProducts,
        topSellingProducts,
        weakMarginProducts: weakMarginProducts.slice(0, 10),
        lossMakingProducts: lossMakingProducts.slice(0, 10),
        reorderCandidates: reorderCandidates.slice(0, 10),
        priceAdjustmentCandidates: seededProductsWithDecision.filter((row) => row.decision === 'adjust_price').slice(0, 10)
      },
      inventoryCapital: {
        totalStockQty,
        stockCostValue,
        stockRetailValue,
        expectedGrossProfitInStock: roundMoney(stockRetailValue - stockCostValue),
        inventoryCoverageDays,
        lowStockCount: inventoryRows.filter((row) => row.isNearDepletion).length,
        deadStockCapital: roundMoney(deadStockRows.reduce((sum, row) => sum + row.stockCostValue, 0)),
        reorderCandidates: reorderCandidates.slice(0, 10)
      },
      expenseAnalysis: {
        totalExpenses: expenses,
        directExpenses: expenseSummary.directExpenses,
        payrollExpenses: expenseSummary.payrollExpenses,
        commissionExpenses: expenseSummary.commissionExpenses,
        dailyAverage: roundMoney(expenses / days),
        ratioToRevenuePct: expenseRatioPct,
        rows: expenseSummary.rows
      },
      breakEvenAnalysis: {
        fixedExpenses: expenses,
        averageMarginPct: grossMarginPct,
        breakEvenSales,
        requiredDailySales,
        actualDailySales,
        safetyGap: breakEvenGap,
        status: breakEvenGap === null ? 'لا يمكن حسابها' : breakEvenGap >= 0 ? 'فوق نقطة التعادل' : 'تحت نقطة التعادل',
        capitalToRecover: stockCostValue,
        monthlyNetProfit,
        capitalRecoveryMonths
      },
      deadStock: {
        rows: deadStockRows.slice(0, 20),
        capitalValue: roundMoney(deadStockRows.reduce((sum, row) => sum + row.stockCostValue, 0)),
        productsCount: deadStockRows.length,
        liquidationCandidates: liquidationCandidates.slice(0, 10)
      },
      smartInsights: [],
      scenarioBase: {
        revenue,
        cogs,
        expenses,
        soldQty: roundMoney(seededProductsWithDecision.reduce((sum, row) => sum + Math.max(0, row.netSoldQty), 0)),
        averageUnitPrice: roundMoney(safeDiv(revenue, seededProductsWithDecision.reduce((sum, row) => sum + Math.max(0, row.netSoldQty), 0))),
        averageUnitCost: roundMoney(safeDiv(cogs, seededProductsWithDecision.reduce((sum, row) => sum + Math.max(0, row.netSoldQty), 0))),
        grossMarginPct,
        capitalToRecover: stockCostValue
      },
      productHealth: {
        summary: summarizeProductHealth(healthRows),
        rows: healthRows
      },
      healthDashboard: {
        totalProducts: seededProductsWithDecision.length,
        excellentCount: healthRows.filter((row) => row.status === 'excellent').length,
        profitableCount: healthRows.filter((row) => row.status === 'profitable').length,
        stableCount: healthRows.filter((row) => row.status === 'stable').length,
        weakCount: healthRows.filter((row) => row.status === 'weak').length,
        stagnantCount: healthRows.filter((row) => row.status === 'stagnant').length,
        riskCount: healthRows.filter((row) => row.status === 'risk').length,
        lossCount: healthRows.filter((row) => row.status === 'loss').length,
        dangerousCount: healthRows.filter((row) => row.status === 'risk' || row.status === 'loss' || row.status === 'review').length,
        frozenCapitalValue: inventorySummary.frozenCapitalValue,
        estimatedLossExposure: roundMoney(seededProductsWithDecision
          .filter((row) => row.status === 'loss' || row.status === 'risk' || row.status === 'stagnant')
          .reduce((sum, row) => sum + Math.max(0, row.stockCostValue), 0)),
        inventoryRiskPct: seededProductsWithDecision.length > 0
          ? roundMoney((healthRows.filter((row) => row.status === 'risk' || row.status === 'loss' || row.status === 'review').length / seededProductsWithDecision.length) * 100)
          : 0,
        topRiskProducts: seededProductsWithDecision
          .filter((row) => row.health?.status === 'risk' || row.health?.status === 'loss' || row.health?.status === 'stagnant' || row.health?.status === 'review')
          .sort((a, b) => (b.stockCostValue + Math.max(0, -b.netProfit)) - (a.stockCostValue + Math.max(0, -a.netProfit)))
          .slice(0, 6)
      },
      inventoryIntelligence: {
        summary: inventorySummary,
        rows: inventoryRows
      },
      insightsReport: { insights: [], summary: { criticalCount: 0, warningCount: 0, infoCount: 0, totalScore: 100 } },
      productDetails: seededProductsWithDecision,
      dataQuality: {
        salesRows: Number(salesSummary?.invoicesCount ?? 0),
        expenseRows: expenseSummary.count,
        productRows: seededProductsWithDecision.length,
        productsUsingActualPurchaseCost: productsUsingPurchaseCost,
        productsUsingProductCost,
        productsMissingCost,
        warnings,
        costAccuracySummary
      }
    };

    const insightsReport = FeasibilityInsightsService.generate({
      analysis: draft,
      products: draft.productDetails,
      healthRows,
      inventoryRows,
      inventorySummary
    });
    const insightsByProduct = new Map<string, typeof insightsReport.insights>();
    for (const insight of insightsReport.insights) {
      if (!insight.productId) continue;
      const current = insightsByProduct.get(insight.productId) ?? [];
      current.push(insight);
      insightsByProduct.set(insight.productId, current);
    }

    return {
      ...draft,
      insightsReport,
      smartInsights: insightsReport.insights.slice(0, 6).map(toLegacyInsight),
      productDetails: draft.productDetails.map((row) => ({
        ...row,
        insights: insightsByProduct.get(row.productId) ?? []
      }))
    };
  }

  simulateScenario(input: FeasibilityScenarioInput = {}): FeasibilityScenarioResult {
    return this.simulateScenarioEnhanced(input);
    /*
    const analysis = this.getAnalysis(input);
    const base = analysis.scenarioBase;
    const priceFactor = 1 + clampNumber(input.priceChangePct, 0, -95, 500) / 100;
    const costFactor = 1 + clampNumber(input.costChangePct, 0, -95, 500) / 100;
    const expenseFactor = 1 + clampNumber(input.expensesChangePct, 0, -95, 500) / 100;
    const qtyFactor = 1 + clampNumber(input.expectedQtyChangePct, 0, -95, 500) / 100;
    const explicitQty = input.expectedSoldQty === undefined || input.expectedSoldQty === null ? null : Math.max(0, Number(input.expectedSoldQty));
    const soldQty = roundMoney(explicitQty !== null && Number.isFinite(explicitQty) ? explicitQty : base.soldQty * qtyFactor);
    const revenue = roundMoney(base.averageUnitPrice * priceFactor * soldQty);
    const cogs = roundMoney(base.averageUnitCost * costFactor * soldQty);
    const expenses = roundMoney(base.expenses * expenseFactor);
    const grossProfit = roundMoney(revenue - cogs);
    const netProfit = roundMoney(grossProfit - expenses);
    const profitMarginPct = safePct(netProfit, revenue);
    const breakEvenSales = grossProfit > 0 && revenue > 0 ? roundMoney(expenses / (grossProfit / revenue)) : null;
    const monthlyNetProfit = roundMoney((netProfit / analysis.period.days) * 30);
    const capitalRecoveryMonths = monthlyNetProfit > 0 ? roundMoney(base.capitalToRecover / monthlyNetProfit) : null;
    const warnings: string[] = [];
    if (base.soldQty <= 0 || base.averageUnitPrice <= 0) warnings.push('لا توجد بيانات بيع كافية لبناء محاكاة موثوقة.');

    return {
      filters: analysis.filters,
      inputs: {
        priceChangePct: clampNumber(input.priceChangePct, 0, -95, 500),
        costChangePct: clampNumber(input.costChangePct, 0, -95, 500),
        expensesChangePct: clampNumber(input.expensesChangePct, 0, -95, 500),
        expectedQtyChangePct: clampNumber(input.expectedQtyChangePct, 0, -95, 500),
        expectedSoldQty: soldQty
      },
      revenue,
      cogs,
      expenses,
      grossProfit,
      netProfit,
      profitMarginPct,
      breakEvenSales,
      capitalRecoveryMonths,
      delta: {
        revenue: roundMoney(revenue - base.revenue),
        cogs: roundMoney(cogs - base.cogs),
        expenses: roundMoney(expenses - base.expenses),
        netProfit: roundMoney(netProfit - analysis.executiveOverview.netProfit),
        profitMarginPct: roundMoney(profitMarginPct - analysis.executiveOverview.profitMarginPct)
      },
      warnings
    };
    */
  }

  private simulateScenarioEnhanced(input: FeasibilityScenarioInput = {}): FeasibilityScenarioResult {
    const analysis = this.getAnalysis(input);
    const selectedProduct = input.productId
      ? analysis.productDetails.find((product) => product.productId === input.productId) ?? null
      : null;

    if (input.productId && !selectedProduct) {
      throw new Error('تعذر العثور على المنتج المطلوب للمحاكاة.');
    }

    if (!selectedProduct) {
      const result = calculateScenarioResult(
        {
          ...analysis.scenarioBase,
          healthStatus: 'unknown',
          healthScore: null,
          confidenceScore: analysis.dataQuality.costAccuracySummary?.averageConfidenceScore ?? 80
        },
        input,
        'unknown',
        {
          originalHealthScore: null,
          originalConfidenceScore: analysis.dataQuality.costAccuracySummary?.averageConfidenceScore ?? 80
        }
      );
      return {
        filters: analysis.filters,
        productId: null,
        subject: null,
        ...result
      };
    }

    const allocatedExpenses = analysis.executiveOverview.revenue > 0
      ? roundMoney(analysis.executiveOverview.expenses * (selectedProduct.revenue / analysis.executiveOverview.revenue))
      : 0;
    const base = {
      revenue: selectedProduct.revenue,
      cogs: selectedProduct.cost,
      expenses: allocatedExpenses,
      soldQty: Math.max(0, selectedProduct.netSoldQty),
      averageUnitPrice: selectedProduct.averageSellingPrice || selectedProduct.salePrice,
      averageUnitCost: selectedProduct.averageCost || selectedProduct.unitCost,
      grossMarginPct: safePct(selectedProduct.revenue - selectedProduct.cost, selectedProduct.revenue),
      capitalToRecover: selectedProduct.stockCostValue,
      healthStatus: selectedProduct.health?.status ?? selectedProduct.status,
      healthScore: selectedProduct.health?.score ?? null,
      confidenceScore: selectedProduct.confidence?.score ?? selectedProduct.costAccuracy?.confidenceScore ?? 60,
      confidenceLevel: selectedProduct.confidence?.level ?? confidenceLevelFromScore(selectedProduct.costAccuracy?.confidenceScore ?? 60)
    };
    const scenarioInput: FeasibilityScenarioInput = {
      ...input,
      quantity: input.quantity ?? Math.max(0, selectedProduct.netSoldQty),
      sellingPrice: input.sellingPrice ?? selectedProduct.salePrice,
      unitCost: input.unitCost ?? selectedProduct.unitCost,
      expectedReturnQty: input.expectedReturnQty ?? Math.max(0, selectedProduct.returnedQty)
    };
    const provisional = calculateScenarioResult(
      base,
      scenarioInput,
      selectedProduct.health?.status ?? selectedProduct.status,
      {
        originalHealthScore: selectedProduct.health?.score ?? null,
        originalConfidenceScore: selectedProduct.confidence?.score ?? selectedProduct.costAccuracy?.confidenceScore ?? 60
      }
    );
    const hasSameScenarioAsCurrent =
      roundMoney(scenarioInput.sellingPrice ?? selectedProduct.averageSellingPrice) === roundMoney(selectedProduct.averageSellingPrice)
      && roundMoney(scenarioInput.unitCost ?? selectedProduct.averageCost) === roundMoney(selectedProduct.averageCost)
      && roundMoney(scenarioInput.quantity ?? selectedProduct.netSoldQty) === roundMoney(selectedProduct.netSoldQty)
      && roundMoney(scenarioInput.expectedReturnQty ?? selectedProduct.returnedQty) === roundMoney(selectedProduct.returnedQty)
      && roundMoney(scenarioInput.discountPct ?? 0) === 0;
    const projectedAverageDailySales = roundMoney(Math.max(0, provisional.inputs.expectedSoldQty) / analysis.period.days);
    const projectedCoverageDays = projectedAverageDailySales > 0
      ? roundMoney(selectedProduct.stockQty / projectedAverageDailySales)
      : null;
    const projectedUnitPrice = provisional.inputs.sellingPrice ?? selectedProduct.salePrice;
    const projectedUnitCost = provisional.inputs.unitCost ?? selectedProduct.unitCost;
    const projectedUnitMarginPct = safePct(projectedUnitPrice - projectedUnitCost, projectedUnitPrice);
    const projectedGrossProfit = roundMoney(provisional.after.revenue - provisional.after.cogs);
    const projectedRoiPct = provisional.after.cogs > 0 ? roundMoney(sharedSafePct(projectedGrossProfit, provisional.after.cogs)) : 0;
    const projectedWarnings = buildCostWarnings({
      costSource: selectedProduct.costSource,
      unitCost: projectedUnitCost,
      productCost: selectedProduct.productCost,
      avgPurchaseCost: selectedProduct.avgPurchaseCost,
      costVariancePct: selectedProduct.costVariancePct,
      soldQty: provisional.inputs.expectedSoldQty,
      marginPct: projectedUnitMarginPct,
      coverageDays: projectedCoverageDays,
      stockQty: selectedProduct.stockQty
    });
    const projectedRow: FeasibilityProductRow = {
      ...selectedProduct,
      salePrice: projectedUnitPrice,
      unitCost: projectedUnitCost,
      unitProfit: roundMoney(projectedUnitPrice - projectedUnitCost),
      profitMarginPct: projectedUnitMarginPct,
      soldQty: provisional.inputs.quantity ?? selectedProduct.soldQty,
      returnedQty: provisional.inputs.expectedReturnQty,
      netSoldQty: provisional.inputs.expectedSoldQty,
      revenue: provisional.after.revenue,
      cost: provisional.after.cogs,
      netProfit: projectedGrossProfit,
      averageSellingPrice: projectedUnitPrice,
      averageCost: projectedUnitCost,
      roiPct: projectedRoiPct,
      averageDailySales: projectedAverageDailySales,
      inventoryCoverageDays: projectedCoverageDays,
      turnoverRate: selectedProduct.stockQty > 0 ? roundMoney(Math.max(0, provisional.inputs.expectedSoldQty) / selectedProduct.stockQty) : 0,
      profitToCapitalPct: selectedProduct.stockCostValue > 0 ? roundMoney((projectedGrossProfit / selectedProduct.stockCostValue) * 100) : null,
      warnings: projectedWarnings
    };
    const projectedCostAccuracy = calculateCostAccuracy(projectedRow);
    const projectedHealth = calculateProductHealth({
      ...projectedRow,
      costAccuracy: projectedCostAccuracy
    });
    const projectedConfidence = buildProductConfidence({
      product: {
        ...projectedRow,
        health: projectedHealth,
        costAccuracy: projectedCostAccuracy
      },
      timeline: selectedProduct.timeline ?? undefined,
      costAccuracy: projectedCostAccuracy
    });
    const result = calculateScenarioResult(
      base,
      scenarioInput,
      selectedProduct.health?.status ?? selectedProduct.status,
      {
        projectedStatus: projectedHealth.status,
        projectedHealthScore: projectedHealth.score,
        originalHealthScore: selectedProduct.health?.score ?? null,
        originalConfidenceScore: selectedProduct.confidence?.score ?? selectedProduct.costAccuracy?.confidenceScore ?? 60,
        projectedConfidenceScore: projectedConfidence.score
      }
    );

    return {
      filters: analysis.filters,
      productId: selectedProduct.productId,
      subject: {
        productId: selectedProduct.productId,
        sku: selectedProduct.sku,
        name: selectedProduct.name,
        currentStatus: selectedProduct.health?.status ?? selectedProduct.status,
        currentHealthScore: selectedProduct.health?.score ?? null
      },
      ...result,
      before: {
        ...result.before,
        revenue: selectedProduct.revenue,
        cogs: selectedProduct.cost,
        grossProfit: selectedProduct.netProfit,
        netProfit: selectedProduct.netProfit,
        profitMarginPct: selectedProduct.profitMarginPct,
        roiPct: selectedProduct.roiPct ?? 0
      },
      after: {
        ...result.after,
        revenue: hasSameScenarioAsCurrent ? selectedProduct.revenue : projectedRow.revenue,
        cogs: hasSameScenarioAsCurrent ? selectedProduct.cost : projectedRow.cost,
        grossProfit: hasSameScenarioAsCurrent ? selectedProduct.netProfit : projectedRow.netProfit,
        netProfit: hasSameScenarioAsCurrent ? selectedProduct.netProfit : projectedRow.netProfit,
        profitMarginPct: hasSameScenarioAsCurrent ? selectedProduct.profitMarginPct : projectedRow.profitMarginPct,
        roiPct: hasSameScenarioAsCurrent ? (selectedProduct.roiPct ?? 0) : (projectedRow.roiPct ?? 0)
      },
      revenue: hasSameScenarioAsCurrent ? selectedProduct.revenue : projectedRow.revenue,
      cogs: hasSameScenarioAsCurrent ? selectedProduct.cost : projectedRow.cost,
      grossProfit: hasSameScenarioAsCurrent ? selectedProduct.netProfit : projectedRow.netProfit,
      netProfit: hasSameScenarioAsCurrent ? selectedProduct.netProfit : projectedRow.netProfit,
      profitMarginPct: hasSameScenarioAsCurrent ? selectedProduct.profitMarginPct : projectedRow.profitMarginPct,
      roiPct: hasSameScenarioAsCurrent ? (selectedProduct.roiPct ?? 0) : (projectedRow.roiPct ?? 0),
      delta: {
        ...result.delta,
        revenue: roundMoney((hasSameScenarioAsCurrent ? selectedProduct.revenue : projectedRow.revenue) - selectedProduct.revenue),
        cogs: roundMoney((hasSameScenarioAsCurrent ? selectedProduct.cost : projectedRow.cost) - selectedProduct.cost),
        netProfit: roundMoney((hasSameScenarioAsCurrent ? selectedProduct.netProfit : projectedRow.netProfit) - selectedProduct.netProfit),
        profitMarginPct: roundMoney((hasSameScenarioAsCurrent ? selectedProduct.profitMarginPct : projectedRow.profitMarginPct) - selectedProduct.profitMarginPct),
        roiPct: roundMoney((hasSameScenarioAsCurrent ? (selectedProduct.roiPct ?? 0) : (projectedRow.roiPct ?? 0)) - (selectedProduct.roiPct ?? 0))
      },
      warnings: [
        ...result.warnings,
        'نقطة التعادل تعتمد على توزيع تقديري للمصروفات المشتركة، بينما ربح المنتج يعرض على أساس أداء المنتج نفسه.',
        ...(projectedCostAccuracy.marginWarning ? [projectedCostAccuracy.marginWarning] : [])
      ]
    };
  }

  getOverview(filters: FeasibilityAnalysisFilters = {}): FeasibilityOverview {
    const analysis = this.getAnalysis(filters);
    return {
      totalRevenue: analysis.executiveOverview.revenue,
      cogs: analysis.executiveOverview.cogs,
      totalExpenses: analysis.executiveOverview.expenses,
      netProfit: analysis.executiveOverview.netProfit,
      profitMarginPct: analysis.executiveOverview.profitMarginPct,
      inventoryCapital: analysis.inventoryCapital.stockCostValue
    };
  }

  getProductProfitability(filters: FeasibilityAnalysisFilters = {}): FeasibilityProductProfitabilityRow[] {
    return this.getAnalysis(filters).productDetails.map((row) => ({
      productId: row.productId,
      sku: row.sku,
      name: row.name,
      unitCost: row.unitCost,
      productCost: row.productCost,
      avgPurchaseCost: row.avgPurchaseCost,
      costVariancePct: row.costVariancePct,
      salePrice: row.salePrice,
      soldQty: row.soldQty,
      netSoldQty: row.netSoldQty,
      stockQty: row.stockQty,
      turnoverRate: row.turnoverRate,
      inventoryCoverageDays: row.inventoryCoverageDays,
      lastSaleAt: row.lastSaleAt,
      daysSinceLastSale: row.daysSinceLastSale,
      revenue: row.revenue,
      cost: row.cost,
      profit: row.netProfit,
      profitMarginPct: row.profitMarginPct,
      profitToCapitalPct: row.profitToCapitalPct,
      warnings: row.warnings
    }));
  }
}
