import type {
  FeasibilityProductRow,
  ProductHealthScore,
  ProductHealthStatus,
  ProductHealthSummary
} from '../../../shared/types/ipc.js';

export interface ProductHealthConfig {
  healthyMarginPct: number;
  excellentMarginPct: number;
  weakMarginPct: number;
  lowVelocityUnitsPerDay: number;
  healthyVelocityUnitsPerDay: number;
  excellentVelocityUnitsPerDay: number;
  recentSaleDays: number;
  stagnantSaleDays: number;
  nearStockoutCoverageDays: number;
  slowCoverageDays: number;
  stagnantCoverageDays: number;
  healthyTurnoverRate: number;
  excellentTurnoverRate: number;
  healthyCapitalReturnPct: number;
  excellentCapitalReturnPct: number;
  lowCostConfidenceScore: number;
  mediumCostConfidenceScore: number;
  highCostConfidenceScore: number;
  stableScoreThreshold: number;
  profitableScoreThreshold: number;
  excellentScoreThreshold: number;
}

export const DEFAULT_PRODUCT_HEALTH_CONFIG: ProductHealthConfig = {
  healthyMarginPct: 12,
  excellentMarginPct: 24,
  weakMarginPct: 6,
  lowVelocityUnitsPerDay: 0.1,
  healthyVelocityUnitsPerDay: 1,
  excellentVelocityUnitsPerDay: 3,
  recentSaleDays: 14,
  stagnantSaleDays: 45,
  nearStockoutCoverageDays: 10,
  slowCoverageDays: 45,
  stagnantCoverageDays: 90,
  healthyTurnoverRate: 1,
  excellentTurnoverRate: 2,
  healthyCapitalReturnPct: 8,
  excellentCapitalReturnPct: 20,
  lowCostConfidenceScore: 45,
  mediumCostConfidenceScore: 65,
  highCostConfidenceScore: 85,
  stableScoreThreshold: 55,
  profitableScoreThreshold: 70,
  excellentScoreThreshold: 85
};

function daysSince(dateValue: string | null | undefined) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
}

function clampScore(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function statusLabel(status: ProductHealthStatus) {
  const labels: Record<ProductHealthStatus, string> = {
    excellent: 'ممتاز',
    profitable: 'مربح',
    stable: 'مستقر',
    weak: 'ضعيف',
    stagnant: 'راكد',
    risk: 'خطر',
    loss: 'خاسر',
    review: 'يحتاج مراجعة'
  };
  return labels[status];
}

export function calculateProductHealth(
  product: FeasibilityProductRow,
  config: ProductHealthConfig = DEFAULT_PRODUCT_HEALTH_CONFIG
): ProductHealthScore {
  const reasons: string[] = [];
  const daysWithoutSale = product.daysSinceLastSale ?? daysSince(product.lastSaleAt);
  const profitToCapitalPct = product.profitToCapitalPct ?? (
    product.stockCostValue > 0
      ? Number((((product.netProfit || 0) / product.stockCostValue) * 100).toFixed(2))
      : null
  );

  let profitMarginScore = 0;
  if (product.profitMarginPct >= config.excellentMarginPct) {
    profitMarginScore = 18;
    reasons.push(`هامش الربح ${product.profitMarginPct.toFixed(1)}% ضمن الشريحة الممتازة.`);
  } else if (product.profitMarginPct >= config.healthyMarginPct) {
    profitMarginScore = 14;
    reasons.push(`هامش الربح ${product.profitMarginPct.toFixed(1)}% ضمن النطاق الصحي.`);
  } else if (product.profitMarginPct >= config.weakMarginPct) {
    profitMarginScore = 8;
    reasons.push(`هامش الربح ${product.profitMarginPct.toFixed(1)}% ضعيف ويحتاج متابعة.`);
  } else if (product.profitMarginPct >= 0) {
    profitMarginScore = 4;
    reasons.push(`هامش الربح ${product.profitMarginPct.toFixed(1)}% قريب من منطقة الخطر.`);
  } else {
    reasons.push(`المنتج يحقق هامشًا سلبيًا ${product.profitMarginPct.toFixed(1)}%.`);
  }

  let salesVelocityScore = 0;
  if (product.averageDailySales >= config.excellentVelocityUnitsPerDay) {
    salesVelocityScore = 14;
    reasons.push(`معدل الحركة اليومية ${product.averageDailySales.toFixed(2)} وحدة سريع.`);
  } else if (product.averageDailySales >= config.healthyVelocityUnitsPerDay) {
    salesVelocityScore = 10;
    reasons.push(`معدل الحركة اليومية ${product.averageDailySales.toFixed(2)} وحدة جيد.`);
  } else if (product.averageDailySales >= config.lowVelocityUnitsPerDay) {
    salesVelocityScore = 6;
    reasons.push(`الحركة اليومية ${product.averageDailySales.toFixed(2)} وحدة محدودة.`);
  } else {
    reasons.push('لا توجد حركة بيع في الفترة المحددة.');
  }

  let turnoverScore = 0;
  if (product.turnoverRate >= config.excellentTurnoverRate) {
    turnoverScore = 14;
    reasons.push(`معدل الدوران ${product.turnoverRate.toFixed(2)} ممتاز.`);
  } else if (product.turnoverRate >= config.healthyTurnoverRate) {
    turnoverScore = 10;
    reasons.push(`معدل الدوران ${product.turnoverRate.toFixed(2)} صحي.`);
  } else if (product.turnoverRate > 0) {
    turnoverScore = 6;
    reasons.push(`معدل الدوران ${product.turnoverRate.toFixed(2)} منخفض.`);
  }

  let capitalEfficiencyScore = 0;
  if (profitToCapitalPct !== null && profitToCapitalPct >= config.excellentCapitalReturnPct) {
    capitalEfficiencyScore = 14;
    reasons.push(`العائد على رأس المال ${profitToCapitalPct.toFixed(1)}% ممتاز.`);
  } else if (profitToCapitalPct !== null && profitToCapitalPct >= config.healthyCapitalReturnPct) {
    capitalEfficiencyScore = 10;
    reasons.push(`العائد على رأس المال ${profitToCapitalPct.toFixed(1)}% جيد.`);
  } else if (profitToCapitalPct !== null && profitToCapitalPct > 0) {
    capitalEfficiencyScore = 6;
    reasons.push(`العائد على رأس المال ${profitToCapitalPct.toFixed(1)}% محدود.`);
  } else if (product.stockCostValue > 0) {
    reasons.push('رأس المال المرتبط بالمخزون لا يولد عائدًا كافيًا.');
  }

  let recencyScore = 0;
  if (daysWithoutSale === null) {
    reasons.push('لا توجد حركة بيع حديثة قابلة للتحقق.');
  } else if (daysWithoutSale <= config.recentSaleDays) {
    recencyScore = 14;
    reasons.push(`آخر بيع منذ ${daysWithoutSale} يوم.`);
  } else if (daysWithoutSale <= config.stagnantSaleDays) {
    recencyScore = 10;
    reasons.push(`آخر بيع منذ ${daysWithoutSale} يوم ويحتاج متابعة.`);
  } else {
    recencyScore = 6;
    reasons.push(`آخر بيع منذ ${daysWithoutSale} يوم، ما يشير إلى ركود واضح.`);
  }

  const costStabilityScore = (() => {
    if (product.costAccuracy?.confidenceScore === undefined) return 0;
    const confidence = product.costAccuracy.confidenceScore;
    if (confidence >= config.highCostConfidenceScore) return 12;
    if (confidence >= config.mediumCostConfidenceScore) return 8;
    if (confidence >= config.lowCostConfidenceScore) return 4;
    return 1;
  })();
  if (product.costAccuracy) {
    reasons.push(`ثقة التكلفة ${product.costAccuracy.confidenceLevel} (${product.costAccuracy.confidenceScore}%).`);
  }

  const demandScore = (() => {
    if (
      product.averageDailySales >= config.excellentVelocityUnitsPerDay &&
      product.inventoryCoverageDays !== null &&
      product.inventoryCoverageDays <= config.slowCoverageDays
    ) return 8;
    if (product.averageDailySales >= config.healthyVelocityUnitsPerDay) return 6;
    if (product.averageDailySales >= config.lowVelocityUnitsPerDay) return 4;
    return 0;
  })();
  if (product.averageDailySales > 0) {
    reasons.push(`الطلب واضح مع ${product.averageDailySales.toFixed(2)} وحدة يوميًا.`);
  }

  const stockRiskScore = (() => {
    if (product.inventoryCoverageDays === null) return product.stockQty > 0 ? 2 : 4;
    if (product.inventoryCoverageDays <= config.nearStockoutCoverageDays) return 8;
    if (product.inventoryCoverageDays <= config.slowCoverageDays) return 6;
    if (product.inventoryCoverageDays <= config.stagnantCoverageDays) return 4;
    return 1;
  })();
  if (product.inventoryCoverageDays !== null) {
    reasons.push(`تغطية المخزون ${product.inventoryCoverageDays.toFixed(1)} يوم.`);
  }

  const hasCostWarning = product.warnings.some((warning) => warning.includes('تكلفة') || warning.includes('cost'));
  const totalScore = profitMarginScore
    + salesVelocityScore
    + turnoverScore
    + capitalEfficiencyScore
    + recencyScore
    + costStabilityScore
    + demandScore
    + stockRiskScore;

  let status: ProductHealthStatus = 'weak';
  if (hasCostWarning || product.salePrice <= 0) {
    status = 'review';
    reasons.unshift('البيانات المحاسبية غير مكتملة بما يكفي لإعطاء حكم نهائي.');
  } else if (product.netProfit < 0 || product.unitProfit < 0) {
    status = 'loss';
  } else if (
    product.stockQty > 0 &&
    (
      product.netSoldQty <= 0 ||
      (product.inventoryCoverageDays !== null && product.inventoryCoverageDays >= config.stagnantCoverageDays) ||
      (daysWithoutSale !== null && daysWithoutSale >= config.stagnantSaleDays)
    )
  ) {
    status = 'stagnant';
  } else if (
    product.profitMarginPct < config.weakMarginPct ||
    (product.inventoryCoverageDays !== null && product.inventoryCoverageDays <= config.nearStockoutCoverageDays && product.averageDailySales > 0)
  ) {
    status = 'risk';
  } else if (totalScore >= config.excellentScoreThreshold) {
    status = 'excellent';
  } else if (totalScore >= config.profitableScoreThreshold) {
    status = 'profitable';
  } else if (totalScore >= config.stableScoreThreshold) {
    status = 'stable';
  }

  return {
    productId: product.productId,
    status,
    statusLabel: statusLabel(status),
    score: clampScore(totalScore),
    marginScore: profitMarginScore,
    profitMarginScore,
    salesVelocityScore,
    turnoverScore,
    capitalEfficiencyScore,
    recencyScore,
    costStabilityScore,
    demandScore,
    stockRiskScore,
    daysSinceLastSale: daysWithoutSale,
    profitToCapitalPct,
    reasons
  };
}

export function summarizeProductHealth(rows: ProductHealthScore[]): ProductHealthSummary {
  return rows.reduce<ProductHealthSummary>((summary, row) => {
    if (row.status === 'excellent') summary.excellentCount += 1;
    if (row.status === 'profitable') summary.profitableCount += 1;
    if (row.status === 'stable') summary.stableCount += 1;
    if (row.status === 'weak') summary.weakCount += 1;
    if (row.status === 'stagnant') summary.stagnantCount += 1;
    if (row.status === 'risk') summary.riskCount += 1;
    if (row.status === 'loss') summary.lossCount += 1;
    if (row.status === 'review') summary.reviewCount += 1;
    return summary;
  }, {
    excellentCount: 0,
    profitableCount: 0,
    stableCount: 0,
    weakCount: 0,
    stagnantCount: 0,
    riskCount: 0,
    lossCount: 0,
    reviewCount: 0
  });
}
