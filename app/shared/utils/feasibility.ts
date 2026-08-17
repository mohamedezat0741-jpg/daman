import type {
  FeasibilityProductStatus,
  FeasibilityScenarioInput,
  FeasibilityScenarioResult,
  FeasibilityScenarioSnapshot
} from '../types/ipc.js';

type ScenarioBase = {
  revenue: number;
  cogs: number;
  expenses: number;
  soldQty: number;
  averageUnitPrice: number;
  averageUnitCost: number;
  grossMarginPct: number;
  capitalToRecover: number;
  healthStatus?: FeasibilityProductStatus | 'unknown';
  healthScore?: number | null;
  confidenceScore?: number;
  confidenceLevel?: FeasibilityScenarioSnapshot['confidenceLevel'];
};

type ScenarioComputation = {
  quantity: number;
  soldQty: number;
  returnedQty: number;
  sellingPrice: number;
  unitCost: number;
  discountPct: number;
  expenses: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  netProfit: number;
  profitMarginPct: number;
  breakEvenSales: number | null;
  capitalRecoveryMonths: number | null;
  roiPct: number;
};

export function clampNumber(value: unknown, fallback: number, min: number, max: number) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(min, Math.min(max, numeric));
}

export function roundMoney(value: number) {
  return Math.round(value);
}

export function safePct(value: number, total: number) {
  return total > 0 ? (value / total) * 100 : 0;
}

export function confidenceLevelFromScore(score: number): FeasibilityScenarioSnapshot['confidenceLevel'] {
  if (score >= 80) return 'high';
  if (score >= 55) return 'medium';
  if (score >= 30) return 'low';
  return 'critical';
}

export function calculateProjectedStatus(profitMarginPct: number, netProfit: number): FeasibilityProductStatus | 'unknown' {
  if (netProfit < 0) return 'loss';
  if (profitMarginPct < 8) return 'risk';
  if (profitMarginPct < 12) return 'weak';
  if (profitMarginPct < 18) return 'stable';
  if (profitMarginPct < 25) return 'profitable';
  return 'excellent';
}

export function calculateScenarioConfidence(
  input: FeasibilityScenarioInput,
  base: Pick<ScenarioBase, 'revenue' | 'cogs' | 'soldQty' | 'averageUnitPrice' | 'averageUnitCost'>,
  computed?: Partial<ScenarioComputation>
) {
  let score = 100;
  if (base.soldQty <= 0 || base.averageUnitPrice <= 0) score -= 40;
  if (input.costChangePct !== undefined && Math.abs(input.costChangePct) >= 20) score -= 10;
  if (input.priceChangePct !== undefined && Math.abs(input.priceChangePct) >= 20) score -= 5;
  if (input.expensesChangePct !== undefined && Math.abs(input.expensesChangePct) >= 20) score -= 5;
  if (input.expectedQtyChangePct !== undefined && Math.abs(input.expectedQtyChangePct) >= 30) score -= 10;
  if (input.discountPct !== undefined && Math.abs(input.discountPct) >= 20) score -= 8;
  if (input.expectedReturnQty !== undefined && base.soldQty > 0) {
    const returnShare = Math.max(0, Number(input.expectedReturnQty ?? 0)) / Math.max(1, Number(computed?.quantity ?? base.soldQty));
    if (returnShare >= 0.25) score -= 15;
    else if (returnShare >= 0.1) score -= 8;
  }
  if (input.sellingPrice !== undefined && input.sellingPrice !== null && base.averageUnitPrice > 0) {
    const diff = Math.abs((Number(input.sellingPrice) - base.averageUnitPrice) / base.averageUnitPrice) * 100;
    if (diff >= 25) score -= 12;
    else if (diff >= 10) score -= 6;
  }
  if (input.unitCost !== undefined && input.unitCost !== null && base.averageUnitCost > 0) {
    const diff = Math.abs((Number(input.unitCost) - base.averageUnitCost) / base.averageUnitCost) * 100;
    if (diff >= 25) score -= 12;
    else if (diff >= 10) score -= 6;
  }
  if (score < 0) score = 0;
  return Math.round(score);
}

export function computeScenario(base: ScenarioBase, input: FeasibilityScenarioInput): ScenarioComputation {
  const priceFactor = 1 + clampNumber(input.priceChangePct, 0, -95, 500) / 100;
  const costFactor = 1 + clampNumber(input.costChangePct, 0, -95, 500) / 100;
  const expenseFactor = 1 + clampNumber(input.expensesChangePct, 0, -95, 500) / 100;
  const qtyFactor = 1 + clampNumber(input.expectedQtyChangePct, 0, -95, 500) / 100;
  const explicitQty = input.quantity === undefined || input.quantity === null
    ? (input.expectedSoldQty === undefined || input.expectedSoldQty === null ? null : Math.max(0, Number(input.expectedSoldQty)))
    : Math.max(0, Number(input.quantity));
  const quantity = roundMoney(explicitQty !== null && Number.isFinite(explicitQty) ? explicitQty : base.soldQty * qtyFactor);
  const returnedQty = roundMoney(Math.max(0, Math.min(quantity, Number(input.expectedReturnQty ?? 0))));
  const soldQty = roundMoney(Math.max(0, quantity - returnedQty));
  const sellingPrice = roundMoney(
    input.sellingPrice === undefined || input.sellingPrice === null
      ? base.averageUnitPrice * priceFactor
      : Number(input.sellingPrice)
  );
  const unitCost = roundMoney(
    input.unitCost === undefined || input.unitCost === null
      ? base.averageUnitCost * costFactor
      : Number(input.unitCost)
  );
  const discountPct = clampNumber(input.discountPct, 0, 0, 95);
  const expenses = roundMoney(base.expenses * expenseFactor);
  const grossRevenue = sellingPrice * soldQty;
  const revenue = roundMoney(grossRevenue * (1 - (discountPct / 100)));
  const cogs = roundMoney(unitCost * soldQty);
  const grossProfit = roundMoney(revenue - cogs);
  const netProfit = roundMoney(grossProfit - expenses);
  const profitMarginPct = safePct(netProfit, revenue);
  const breakEvenSales = grossProfit > 0 && revenue > 0 ? roundMoney(expenses / (grossProfit / revenue)) : null;
  const capitalRecoveryMonths = netProfit > 0 ? roundMoney(base.capitalToRecover / Math.max(1, netProfit)) : null;
  const roiPct = safePct(netProfit, cogs);
  return {
    quantity,
    soldQty,
    returnedQty,
    sellingPrice,
    unitCost,
    discountPct,
    expenses,
    revenue,
    cogs,
    grossProfit,
    netProfit,
    profitMarginPct,
    breakEvenSales,
    capitalRecoveryMonths,
    roiPct
  };
}

export function createScenarioSnapshot(
  base: ScenarioBase,
  computed: ScenarioComputation,
  overrides?: Partial<FeasibilityScenarioSnapshot>
): FeasibilityScenarioSnapshot {
  const confidenceScore = Math.max(0, Math.min(100, Math.round(overrides?.confidenceScore ?? base.confidenceScore ?? 100)));
  return {
    revenue: computed.revenue,
    cogs: computed.cogs,
    expenses: computed.expenses,
    grossProfit: computed.grossProfit,
    netProfit: computed.netProfit,
    profitMarginPct: computed.profitMarginPct,
    breakEvenSales: computed.breakEvenSales,
    capitalRecoveryMonths: computed.capitalRecoveryMonths,
    roiPct: computed.roiPct,
    healthStatus: overrides?.healthStatus ?? base.healthStatus ?? 'unknown',
    healthScore: overrides?.healthScore ?? base.healthScore ?? null,
    confidenceScore,
    confidenceLevel: overrides?.confidenceLevel ?? confidenceLevelFromScore(confidenceScore)
  };
}

export function calculateScenarioResult(
  base: ScenarioBase,
  input: FeasibilityScenarioInput,
  originalStatus: FeasibilityProductStatus | 'unknown',
  overrides?: {
    projectedStatus?: FeasibilityProductStatus | 'unknown';
    projectedHealthScore?: number | null;
    originalHealthScore?: number | null;
    originalConfidenceScore?: number;
    projectedConfidenceScore?: number;
  }
): Pick<FeasibilityScenarioResult, 'before' | 'after' | 'revenue' | 'cogs' | 'expenses' | 'grossProfit' | 'netProfit' | 'profitMarginPct' | 'breakEvenSales' | 'capitalRecoveryMonths' | 'roiPct' | 'healthImpact' | 'confidenceScore' | 'delta' | 'warnings' | 'inputs'> {
  const beforeComputed = computeScenario(base, {
    priceChangePct: 0,
    costChangePct: 0,
    expensesChangePct: 0,
    expectedQtyChangePct: 0,
    expectedSoldQty: base.soldQty,
    quantity: base.soldQty,
    sellingPrice: base.averageUnitPrice,
    unitCost: base.averageUnitCost,
    discountPct: 0,
    expectedReturnQty: 0
  });
  const afterComputed = computeScenario(base, input);
  const warningReasons: string[] = [];
  if (base.soldQty <= 0 || base.averageUnitPrice <= 0) {
    warningReasons.push('Base sales data is not sufficient for a highly reliable scenario.');
  }

  const originalConfidenceScore = Math.max(0, Math.min(100, Math.round(overrides?.originalConfidenceScore ?? base.confidenceScore ?? 100)));
  const projectedConfidenceScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(overrides?.projectedConfidenceScore ?? calculateScenarioConfidence(input, base, afterComputed))
    )
  );
  const projectedStatus = overrides?.projectedStatus ?? calculateProjectedStatus(afterComputed.profitMarginPct, afterComputed.netProfit);
  const before = createScenarioSnapshot(base, beforeComputed, {
    healthStatus: originalStatus,
    healthScore: overrides?.originalHealthScore ?? base.healthScore ?? null,
    confidenceScore: originalConfidenceScore
  });
  const after = createScenarioSnapshot(base, afterComputed, {
    healthStatus: projectedStatus,
    healthScore: overrides?.projectedHealthScore ?? null,
    confidenceScore: projectedConfidenceScore
  });

  return {
    inputs: {
      priceChangePct: clampNumber(input.priceChangePct, 0, -95, 500),
      costChangePct: clampNumber(input.costChangePct, 0, -95, 500),
      expensesChangePct: clampNumber(input.expensesChangePct, 0, -95, 500),
      expectedQtyChangePct: clampNumber(input.expectedQtyChangePct, 0, -95, 500),
      expectedSoldQty: afterComputed.soldQty,
      sellingPrice: input.sellingPrice === undefined ? null : roundMoney(Number(input.sellingPrice ?? 0)),
      unitCost: input.unitCost === undefined ? null : roundMoney(Number(input.unitCost ?? 0)),
      quantity: input.quantity === undefined ? null : roundMoney(Number(input.quantity ?? 0)),
      discountPct: clampNumber(input.discountPct, 0, 0, 95),
      expectedReturnQty: roundMoney(Math.max(0, Number(input.expectedReturnQty ?? 0)))
    },
    before,
    after,
    revenue: after.revenue,
    cogs: after.cogs,
    expenses: after.expenses,
    grossProfit: after.grossProfit,
    netProfit: after.netProfit,
    profitMarginPct: after.profitMarginPct,
    breakEvenSales: after.breakEvenSales,
    capitalRecoveryMonths: after.capitalRecoveryMonths,
    roiPct: after.roiPct,
    healthImpact: {
      originalStatus,
      projectedStatus,
      deltaScore: after.healthScore === null || before.healthScore === null ? null : Math.round(after.healthScore - before.healthScore)
    },
    confidenceScore: after.confidenceScore,
    delta: {
      revenue: roundMoney(after.revenue - before.revenue),
      cogs: roundMoney(after.cogs - before.cogs),
      expenses: roundMoney(after.expenses - before.expenses),
      netProfit: roundMoney(after.netProfit - before.netProfit),
      profitMarginPct: roundMoney(after.profitMarginPct - before.profitMarginPct),
      roiPct: roundMoney(after.roiPct - before.roiPct),
      healthScore: after.healthScore === null || before.healthScore === null ? null : Math.round(after.healthScore - before.healthScore),
      confidenceScore: after.confidenceScore - before.confidenceScore
    },
    warnings: warningReasons
  };
}
