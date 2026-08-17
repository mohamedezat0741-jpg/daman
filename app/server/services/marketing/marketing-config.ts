export const MARKETING_CONFIG = {
  churn: {
    defaultWarmDays: 14,
    defaultAtRiskDays: 30,
    defaultInactiveDays: 60,
    highRatio: 1.35,
    criticalRatio: 2
  },
  behavioral: {
    weights: {
      recency: 0.34,
      frequency: 0.26,
      monetary: 0.2,
      profit: 0.2
    },
    segmentThresholds: {
      champion: 82,
      loyal: 68,
      potential: 54,
      new: 40,
      atRisk: 26
    },
    riskThresholds: {
      low: 35,
      medium: 60,
      high: 80
    }
  },
  returns: {
    moderateRatePct: 8,
    heavyRatePct: 18
  },
  discounts: {
    mediumRatePct: 4,
    highRatePct: 10
  },
  confidence: {
    high: 80,
    medium: 60
  },
  cadence: {
    minOrdersForPrediction: 2,
    defaultWindowDays: 7
  },
  coupons: {
    marginFloorPct: 8,
    maxRiskScore: 90,
    goals: {
      winback: { baseDiscountPct: 8, maxDiscountPct: 12, expiryDays: 10 },
      basket_expansion: { baseDiscountPct: 5, maxDiscountPct: 8, expiryDays: 7 },
      inventory_flush: { baseDiscountPct: 10, maxDiscountPct: 15, expiryDays: 5 },
      premium_upgrade: { baseDiscountPct: 4, maxDiscountPct: 6, expiryDays: 6 },
      margin_safe: { baseDiscountPct: 3, maxDiscountPct: 5, expiryDays: 5 },
      time_limited: { baseDiscountPct: 6, maxDiscountPct: 9, expiryDays: 3 }
    }
  }
} as const;
