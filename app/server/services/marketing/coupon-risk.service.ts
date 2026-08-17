import type { CustomerMemoryProfile, MarketingCouponRecommendation } from '../../../shared/types/marketing.js';

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export class CouponRiskService {
  evaluate(input: {
    customer?: CustomerMemoryProfile | null;
    expectedMargin: number;
    discountValue: number;
    costMissing: boolean;
    returnRate: number;
    inventoryCoverageDays: number | null;
  }) {
    let riskScore = 18;
    if (input.expectedMargin < 12) riskScore += 24;
    if (input.expectedMargin < 6) riskScore += 18;
    if (input.discountValue >= 10) riskScore += 12;
    if (input.returnRate >= 10) riskScore += 16;
    if (input.costMissing) riskScore += 18;
    if ((input.inventoryCoverageDays ?? 0) <= 0) riskScore += 10;
    if ((input.inventoryCoverageDays ?? 0) > 120) riskScore -= 8;
    if (input.customer?.confidenceScore != null && input.customer.confidenceScore < 60) riskScore += 10;
    return Math.max(5, Math.min(90, round(riskScore, 0)));
  }

  annotate<T extends MarketingCouponRecommendation>(recommendation: T) {
    const normalizedRisk = Math.max(5, Math.min(90, round(recommendation.riskScore, 0)));
    const safetyLevel = normalizedRisk <= 30 ? 'safe' : normalizedRisk <= 60 ? 'moderate' : 'risky';
    return {
      ...recommendation,
      riskScore: normalizedRisk,
      safetyLevel
    };
  }
}
