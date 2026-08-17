import type { BehavioralScore, CustomerMemoryProfile } from '../../../shared/types/marketing.js';
import { CustomerMemoryService } from './customer-memory.service.js';
import { MARKETING_CONFIG } from './marketing-config.js';

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function normalizeAgainstPopulation(value: number, values: number[], options?: { inverse?: boolean; fallback?: number }) {
  const cleanValues = values.filter((item) => Number.isFinite(item));
  if (!cleanValues.length) return options?.fallback ?? 0;
  const min = Math.min(...cleanValues);
  const max = Math.max(...cleanValues);
  if (Math.abs(max - min) < Number.EPSILON) return options?.fallback ?? 50;
  const normalized = ((value - min) / (max - min)) * 100;
  const score = options?.inverse ? 100 - normalized : normalized;
  return Math.max(0, Math.min(100, round(score, 1)));
}

function purchaseFrequencyPerMonth(profile: CustomerMemoryProfile) {
  if (profile.purchaseFrequencyDays && profile.purchaseFrequencyDays > 0) {
    return round(30 / profile.purchaseFrequencyDays, 2);
  }
  return profile.totalOrders > 0 ? round(Math.min(profile.totalOrders, 1), 2) : 0;
}

function determineSegment(score: number): BehavioralScore['segment'] {
  const thresholds = MARKETING_CONFIG.behavioral.segmentThresholds;
  if (score >= thresholds.champion) return 'champion';
  if (score >= thresholds.loyal) return 'loyal';
  if (score >= thresholds.potential) return 'potential';
  if (score >= thresholds.new) return 'new';
  if (score >= thresholds.atRisk) return 'at_risk';
  return 'lost';
}

function determineRiskLevel(score: number): BehavioralScore['riskLevel'] {
  const thresholds = MARKETING_CONFIG.behavioral.riskThresholds;
  if (score >= thresholds.high) return 'high';
  if (score >= thresholds.medium) return 'medium';
  return 'low';
}

export class BehavioralScoringService {
  constructor(private readonly customerMemoryService = new CustomerMemoryService()) {}

  private buildPopulationScores(profiles: CustomerMemoryProfile[]): BehavioralScore[] {
    const revenueValues = profiles.map((profile) => profile.lifetimeValue);
    const aovValues = profiles.map((profile) => profile.averageOrderValue);
    const profitValues = profiles.map((profile) => profile.totalProfit);
    const frequencyValues = profiles.map((profile) => purchaseFrequencyPerMonth(profile));
    const recencyValues = profiles.map((profile) =>
      profile.daysSinceLastPurchase == null ? MARKETING_CONFIG.churn.defaultInactiveDays * 2 : profile.daysSinceLastPurchase
    );

    return profiles.map((profile) => {
      const purchaseFrequency = purchaseFrequencyPerMonth(profile);
      const recencyBasis =
        profile.daysSinceLastPurchase == null ? MARKETING_CONFIG.churn.defaultInactiveDays * 2 : profile.daysSinceLastPurchase;
      const recencyScore = profile.totalOrders > 0
        ? normalizeAgainstPopulation(recencyBasis, recencyValues, { inverse: true, fallback: 40 })
        : 12;
      const frequencyScore = profile.totalOrders > 0
        ? normalizeAgainstPopulation(purchaseFrequency, frequencyValues, { fallback: 35 })
        : 10;
      const monetaryScore = profile.totalOrders > 0
        ? normalizeAgainstPopulation(profile.averageOrderValue, aovValues, { fallback: 35 })
        : 8;
      const profitScore = profile.totalOrders > 0
        ? normalizeAgainstPopulation(profile.totalProfit, profitValues, { fallback: 35 })
        : 8;

      const weights = MARKETING_CONFIG.behavioral.weights;
      const overallRFMScore = round(
        (recencyScore * weights.recency) +
          (frequencyScore * weights.frequency) +
          (monetaryScore * weights.monetary) +
          (profitScore * weights.profit),
        1
      );
      const engagementScore = round((recencyScore * 0.55) + (frequencyScore * 0.45), 1);
      const riskScore = round(
        (profile.inactivityRisk.score * 0.6) +
          (Math.min(100, profile.returnRate * 2.2) * 0.2) +
          ((100 - profile.confidenceScore) * 0.2),
        1
      );

      const lifetimeValue = round(profile.lifetimeValue);
      const profitContribution = round(profile.totalProfit);
      const confidenceScore = round(profile.confidenceScore, 0);

      return {
        customerId: profile.customerId,
        lifetimeValue,
        profitContribution,
        purchaseFrequency,
        averageOrderValue: round(profile.averageOrderValue),
        recencyScore,
        frequencyScore,
        monetaryScore: normalizeAgainstPopulation(lifetimeValue, revenueValues, { fallback: monetaryScore }),
        profitScore,
        engagementScore,
        riskScore,
        riskLevel: determineRiskLevel(riskScore),
        overallRFMScore,
        segment: determineSegment(overallRFMScore),
        confidenceScore
      };
    });
  }

  calculateBehavioralScore(customerId: string): BehavioralScore | null {
    const profiles = this.customerMemoryService.getCustomerMemoryList({ page: 1, pageSize: 500 }).items;
    const scores = this.buildPopulationScores(profiles);
    return scores.find((score) => score.customerId === customerId) ?? null;
  }

  calculateAllBehavioralScores(): BehavioralScore[] {
    const profiles = this.customerMemoryService.getCustomerMemoryList({ page: 1, pageSize: 500 }).items;
    return this.buildPopulationScores(profiles);
  }
}
