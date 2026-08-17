import type {
  CustomerIntelligenceProfile,
  MarketingAudienceSummary,
  MarketingCampaignForecast,
  MarketingConfidenceLevel,
  MarketingCouponGoal,
  MarketingCouponRecommendation,
  MarketingGrowthOverview,
  MarketingGrowthOpportunity,
  MarketingRecommendationFeedItem
} from '../../../shared/types/marketing.js';
import { CouponEngineService } from './coupon-engine.service.js';
import { AudienceSummaryService } from './audience-summary.service.js';

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function average(values: number[]) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return 0;
  return clean.reduce((sum, value) => sum + value, 0) / clean.length;
}

function toConfidenceLevel(score: number): MarketingConfidenceLevel {
  if (score >= 80) return 'high';
  if (score >= 60) return 'medium';
  return 'low';
}

function forecastGoalFromCouponGoal(goal?: MarketingCouponGoal): MarketingCampaignForecast['goal'] {
  if (goal === 'winback') return 'retention';
  if (goal === 'basket_expansion' || goal === 'premium_upgrade') return 'basket_growth';
  if (goal === 'inventory_flush') return 'inventory_flush';
  return 'revenue';
}

export class MarketingOpportunityService {
  constructor(
    private readonly couponEngineService = new CouponEngineService(),
    private readonly audienceSummaryService = new AudienceSummaryService()
  ) {}

  private buildCustomerRecommendations(profiles: CustomerIntelligenceProfile[]): MarketingRecommendationFeedItem[] {
    return profiles.flatMap((profile) =>
      profile.insights.map((insight) => ({
        id: `${profile.customerId}-${insight.title}`,
        priority: insight.severity === 'critical' ? 'high' : insight.severity === 'warning' ? 'medium' : 'low',
        title: `${profile.memory.name}: ${insight.title}`,
        reason: insight.reason,
        expectedImpact: insight.expectedImpact,
        expectedProfit: round(profile.behavioralScore.profitContribution),
        confidenceScore: insight.confidenceScore,
        confidenceLevel: insight.confidenceLevel,
        action: insight.recommendedAction
      }))
    );
  }

  private buildOpportunityFromCoupon(
    recommendation: MarketingCouponRecommendation,
    targetCustomerName: string | null
  ): MarketingGrowthOpportunity {
    const riskLevel = recommendation.riskScore >= 65 ? 'high' : recommendation.riskScore >= 35 ? 'medium' : 'low';
    const type =
      recommendation.couponType === 'winback_coupon'
        ? 'winback'
        : recommendation.couponType === 'inventory_flush_coupon'
          ? 'inventory_flush'
          : recommendation.couponType === 'premium_upgrade_coupon'
            ? 'upsell'
            : recommendation.couponType === 'basket_expansion_coupon'
              ? 'cross_sell'
              : 'margin_protection';

    return {
      id: `opportunity-${recommendation.couponType}-${recommendation.customerId ?? recommendation.productIds?.[0] ?? 'generic'}`,
      type,
      title:
        recommendation.couponType === 'winback_coupon'
          ? 'استرجاع عميل راكد'
          : recommendation.couponType === 'inventory_flush_coupon'
            ? 'تصفية مخزون راكد'
            : recommendation.couponType === 'premium_upgrade_coupon'
              ? 'ترقية ذكية'
              : recommendation.couponType === 'basket_expansion_coupon'
                ? 'رفع متوسط السلة'
                : 'حماية الهامش',
      audienceLabel: targetCustomerName ?? recommendation.targetReason,
      reason: recommendation.reason,
      expectedRevenue: recommendation.expectedRevenue,
      expectedProfit: recommendation.expectedProfitImpact,
      confidenceScore: recommendation.confidenceScore,
      confidenceLevel: recommendation.confidenceLevel,
      riskLevel,
      recommendedAction: recommendation.recommendedMessage,
      couponGoal:
        recommendation.couponType === 'winback_coupon'
          ? 'winback'
          : recommendation.couponType === 'inventory_flush_coupon'
            ? 'inventory_flush'
            : recommendation.couponType === 'premium_upgrade_coupon'
              ? 'premium_upgrade'
              : recommendation.couponType === 'basket_expansion_coupon'
                ? 'basket_expansion'
                : 'margin_safe'
    };
  }

  getGrowthOpportunity(profiles: CustomerIntelligenceProfile[], coupon?: MarketingCouponRecommendation | null) {
    if (coupon) {
      const targetCustomerName =
        profiles.find((item) => item.customerId === coupon.customerId)?.memory.name ?? null;
      return this.buildOpportunityFromCoupon(coupon, targetCustomerName);
    }

    const winbackTarget =
      profiles.find((item) => item.memory.inactivityRisk.level === 'critical' || item.memory.inactivityRisk.level === 'high') ?? null;
    const preferredTarget =
      winbackTarget ??
      profiles.find((item) => item.memory.marketingEligibility.status === 'eligible') ??
      profiles[0] ??
      null;
    if (!preferredTarget) return null;

    const goal: MarketingCouponGoal = winbackTarget ? 'winback' : 'basket_expansion';
    const generatedCoupon = this.couponEngineService.generateCouponForCustomer({ customerId: preferredTarget.customerId, goal });
    return this.buildOpportunityFromCoupon(generatedCoupon, preferredTarget.memory.name);
  }

  getRecommendationFeed(profiles: CustomerIntelligenceProfile[], coupon?: MarketingCouponRecommendation | null) {
    const collected = this.buildCustomerRecommendations(profiles);
    if (coupon) {
      collected.push({
        id: `coupon-${coupon.couponType}`,
        priority: coupon.riskScore <= 30 ? 'high' : coupon.riskScore <= 60 ? 'medium' : 'low',
        title: `فرصة ${coupon.couponType}`,
        reason: coupon.reason,
        expectedImpact: `إيراد متوقع ${coupon.expectedRevenue} وربح متوقع ${coupon.expectedProfitImpact}.`,
        expectedProfit: coupon.expectedProfitImpact,
        confidenceScore: coupon.confidenceScore,
        confidenceLevel: coupon.confidenceLevel,
        action: coupon.recommendedMessage
      });
    }

    const priorityOrder = { high: 0, medium: 1, low: 2 } as const;
    return collected
      .sort((a, b) => {
        const priorityDelta = priorityOrder[a.priority] - priorityOrder[b.priority];
        if (priorityDelta !== 0) return priorityDelta;
        return b.expectedProfit - a.expectedProfit || b.confidenceScore - a.confidenceScore;
      })
      .slice(0, 3);
  }

  buildForecast(input: {
    profiles: CustomerIntelligenceProfile[];
    audienceCount: number;
    opportunity: MarketingGrowthOpportunity | null;
  }): MarketingCampaignForecast | null {
    if (!input.opportunity || !input.audienceCount) return null;
    const profiles = input.profiles;
    const avgConfidence = average(profiles.map((item) => item.memory.confidenceScore)) / 100;
    const avgEngagement = average(profiles.map((item) => item.behavioralScore.engagementScore)) / 100;
    const repeatHistoryRate =
      profiles.length > 0 ? profiles.filter((item) => item.memory.totalOrders > 1).length / profiles.length : 0;
    const churnPenalty =
      profiles.length > 0
        ? profiles.filter((item) => item.memory.inactivityRisk.level === 'high' || item.memory.inactivityRisk.level === 'critical').length /
          profiles.length
        : 0;

    const expectedConversionRate = round(
      Math.max(2, Math.min(65, ((avgConfidence * 0.4) + (avgEngagement * 0.35) + (repeatHistoryRate * 0.25) - (churnPenalty * 0.15)) * 100)),
      1
    );
    const expectedReach = input.audienceCount;
    const convertedCustomers = expectedReach * (expectedConversionRate / 100);
    const baseRevenuePerCustomer = input.opportunity.expectedRevenue || average(profiles.map((item) => item.memory.averageOrderValue));
    const baseProfitPerCustomer =
      input.opportunity.expectedProfit > 0 ? input.opportunity.expectedProfit : average(profiles.map((item) => item.behavioralScore.profitContribution));
    const expectedRevenue = round(convertedCustomers * baseRevenuePerCustomer, 2);
    const expectedProfit = round(convertedCustomers * baseProfitPerCustomer, 2);
    const confidenceScore = round(Math.min(92, Math.max(35, average(profiles.map((item) => item.memory.confidenceScore)))), 0);

    return {
      goal: forecastGoalFromCouponGoal(input.opportunity.couponGoal),
      expectedReach,
      expectedConversionRate,
      expectedRevenue,
      expectedProfit,
      confidenceScore,
      confidenceLevel: toConfidenceLevel(confidenceScore),
      riskLevel: input.opportunity.riskLevel
    };
  }

  buildGrowthOverview(input: {
    profiles: CustomerIntelligenceProfile[];
    audienceProfiles?: CustomerIntelligenceProfile[];
    audienceCount: number;
    audienceReason: string;
    couponCustomerId?: string | null;
    couponGoal?: MarketingCouponGoal;
  }): MarketingGrowthOverview {
    const profiles = input.profiles;
    const audienceProfiles = input.audienceProfiles?.length ? input.audienceProfiles : profiles;
    const coupon =
      input.couponCustomerId && input.couponGoal
        ? this.couponEngineService.generateCouponForCustomer({
            customerId: input.couponCustomerId,
            goal: input.couponGoal
          })
        : null;
    const audienceSummary: MarketingAudienceSummary = this.audienceSummaryService.buildSummary({
      profiles: audienceProfiles,
      audienceCount: input.audienceCount,
      reason: input.audienceReason
    });
    const growthOpportunity = this.getGrowthOpportunity(audienceProfiles, coupon);
    const recommendations = this.getRecommendationFeed(audienceProfiles, coupon);
    const forecast = this.buildForecast({
      profiles: audienceProfiles,
      audienceCount: audienceSummary.customerCount,
      opportunity: growthOpportunity
    });

    return {
      audienceSummary,
      growthOpportunity,
      recommendations,
      forecast
    };
  }
}
