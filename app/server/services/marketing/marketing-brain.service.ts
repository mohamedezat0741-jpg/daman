import type { CustomerIntelligenceProfile } from '../../../shared/types/marketing.js';

export interface GrowthOpportunity {
  id: string;
  title: string;
  recommendedAction: string;
  reason: string;
  audienceLabel: string;
  expectedRevenue: number;
  expectedProfit: number;
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low';
  riskLevel: 'high' | 'medium' | 'low';
  couponGoal?: string;
}

export interface AudienceSummary {
  customerCount: number;
  audienceStateLabel: string;
  averageConfidenceScore: number;
  averageConfidenceLevel: 'high' | 'medium' | 'low';
  dataQualityScore: number;
  dataQualityLabel: 'strong' | 'fair' | 'weak';
  averageCustomerValue: number;
  averagePurchaseFrequencyPerMonth: number;
  churnRiskRate: number;
  bestProfitOpportunity: string;
  reason: string;
}

export interface RecommendationItem {
  id: string;
  title: string;
  reason: string;
  impact: string;
  action: string;
  priority: 'high' | 'medium' | 'low';
  confidenceScore: number;
  confidenceLevel: 'high' | 'medium' | 'low';
}

export interface CampaignForecast {
  expectedAudienceReach: number;
  estimatedOpenRate: number;
  estimatedConversionRate: number;
  expectedOrders: number;
  expectedRevenue: number;
  expectedGrossProfit: number;
  expectedNetImpact: number;
  confidenceLevel: 'high' | 'medium' | 'low';
  riskLevel: 'high' | 'medium' | 'low';
}

export interface MarketingGrowthOverview {
  growthOpportunity: GrowthOpportunity | null;
  audienceSummary: AudienceSummary | null;
  recommendations: RecommendationItem[];
  forecast: CampaignForecast | null;
}

export class MarketingBrainService {
  analyzeGrowthOpportunities(profiles: CustomerIntelligenceProfile[]): GrowthOpportunity | null {
    if (!profiles.length) return null;

    // Find the best opportunity by profit potential
    let bestOpportunity: GrowthOpportunity | null = null;
    let highestScore = 0;

    for (const profile of profiles) {
      const scoreValue = profile.behavioralScore.lifetimeValue * 0.6 + profile.behavioralScore.profitContribution * 0.4;

      if (scoreValue > highestScore) {
        highestScore = scoreValue;
        bestOpportunity = {
          id: `opportunity-${profile.customerId}`,
          title: this.determineOpportunityTitle(profile),
          recommendedAction: profile.nextBestAction,
          reason: this.buildOpportunityReason(profile),
          audienceLabel: this.buildAudienceLabel(profile),
          expectedRevenue: profile.behavioralScore.lifetimeValue * 1.15,
          expectedProfit: profile.behavioralScore.profitContribution * 1.2,
          confidenceScore: profile.memory.confidenceScore,
          confidenceLevel: profile.memory.confidenceLevel,
          riskLevel: profile.riskLevel,
          couponGoal: this.suggestCouponGoal(profile)
        };
      }
    }

    return bestOpportunity;
  }

  buildAudienceSummary(profiles: CustomerIntelligenceProfile[]): AudienceSummary | null {
    if (!profiles.length) return null;

    const totalValue = profiles.reduce((sum, p) => sum + p.behavioralScore.lifetimeValue, 0);
    const avgValue = totalValue / profiles.length;
    const avgConfidence = profiles.reduce((sum, p) => sum + p.memory.confidenceScore, 0) / profiles.length;
    const avgFrequency = profiles.reduce((sum, p) => sum + p.behavioralScore.purchaseFrequency, 0) / profiles.length;
    const churnRiskCount = profiles.filter((p) => p.riskLevel === 'high').length;
    const churnRiskRate = Math.round((churnRiskCount / profiles.length) * 100);

    return {
      customerCount: profiles.length,
      audienceStateLabel: this.buildAudienceStateLabel(profiles),
      averageConfidenceScore: avgConfidence,
      averageConfidenceLevel: avgConfidence >= 80 ? 'high' : avgConfidence >= 60 ? 'medium' : 'low',
      dataQualityScore: Math.min(100, avgConfidence),
      dataQualityLabel: avgConfidence >= 80 ? 'strong' : avgConfidence >= 60 ? 'fair' : 'weak',
      averageCustomerValue: avgValue,
      averagePurchaseFrequencyPerMonth: avgFrequency,
      churnRiskRate,
      bestProfitOpportunity: this.findBestProfitOpportunity(profiles),
      reason: 'بناءً على تحليل السلوك والبيانات المتوفرة'
    };
  }

  generateRecommendations(profiles: CustomerIntelligenceProfile[]): RecommendationItem[] {
    if (!profiles.length) return [];

    const recommendations: RecommendationItem[] = [];

    // Check for high-value retention
    const champions = profiles.filter((p) => p.behavioralScore.segment === 'champion');
    if (champions.length) {
      recommendations.push({
        id: 'rec-retention',
        title: 'استبقاء العملاء البطل',
        reason: `${champions.length} عميل من فئة البطل بحاجة لعروض خاصة`,
        impact: `الحفاظ على ${Math.round(champions.reduce((sum, p) => sum + p.behavioralScore.profitContribution, 0))} جنيه من الربح`,
        action: 'برنامج ولاء VIP مع عروض حصرية',
        priority: 'high',
        confidenceScore: 85,
        confidenceLevel: 'high'
      });
    }

    // Check for reactivation opportunities
    const atRisk = profiles.filter((p) => p.riskLevel === 'high');
    if (atRisk.length) {
      recommendations.push({
        id: 'rec-reactivation',
        title: 'إعادة تنشيط عملاء معرضين للخطر',
        reason: `${atRisk.length} عميل قد يتركون في الأيام القادمة`,
        impact: `استرجاع ${Math.round(atRisk.length * 500)} جنيه متوقع`,
        action: 'حملة استرجاع سريعة مع خصومات آمنة',
        priority: 'high',
        confidenceScore: 75,
        confidenceLevel: 'high'
      });
    }

    // Check for basket expansion
    const loyal = profiles.filter((p) => p.behavioralScore.segment === 'loyal');
    if (loyal.length) {
      recommendations.push({
        id: 'rec-expansion',
        title: 'توسيع السلة للعملاء المخلصين',
        reason: `${loyal.length} عميل مخلص يمكن زيادة متوسط طلبهم`,
        impact: `زيادة متوسطة في الإيرادات بـ 10-15%`,
        action: 'عروض طبيعية لمنتجات كاملة بدون فرض خصم',
        priority: 'medium',
        confidenceScore: 70,
        confidenceLevel: 'medium'
      });
    }

    return recommendations.slice(0, 3);
  }

  generateForecast(
    audienceCount: number,
    avgCustomerValue: number,
    avgPurchaseFrequency: number
  ): CampaignForecast {
    const openRate = 0.25; // 25% email/whatsapp open rate
    const conversionRate = 0.05; // 5% conversion rate for engaged audience
    const expectedOrders = Math.round(audienceCount * openRate * conversionRate);
    const expectedRevenue = expectedOrders * avgCustomerValue;
    const expectedGrossProfit = expectedRevenue * 0.3; // 30% gross margin

    return {
      expectedAudienceReach: audienceCount,
      estimatedOpenRate: Math.round(openRate * 100),
      estimatedConversionRate: Math.round(conversionRate * 100),
      expectedOrders,
      expectedRevenue,
      expectedGrossProfit,
      expectedNetImpact: expectedGrossProfit * 0.7, // Account for operational costs
      confidenceLevel: audienceCount > 100 ? 'high' : 'medium',
      riskLevel: 'low'
    };
  }

  // Private helpers
  private determineOpportunityTitle(profile: CustomerIntelligenceProfile): string {
    if (profile.riskLevel === 'high') return 'فرصة استرجاع عميل مهم';
    if (profile.behavioralScore.segment === 'champion') return 'فرصة الحفاظ على عميل بطل';
    if (profile.valueSegment === 'high') return 'فرصة توسيع قيمة العميل';
    return 'فرصة نمو عام';
  }

  private buildOpportunityReason(profile: CustomerIntelligenceProfile): string {
    const reasons: string[] = [];
    if (profile.behavioralScore.lifetimeValue > 5000)
      reasons.push(`قيمة العمر الحياتي ${Math.round(profile.behavioralScore.lifetimeValue)} جنيه`);
    if (profile.riskLevel === 'high') reasons.push('معرض لخطر الفقدان');
    if (profile.behavioralScore.segment === 'champion') reasons.push('من أفضل العملاء');
    return reasons.join(' • ') || 'عميل مهم يستحق الاهتمام';
  }

  private buildAudienceLabel(profile: CustomerIntelligenceProfile): string {
    const parts: string[] = [];
    if (profile.memory.engagementStatus === 'active') parts.push('نشط');
    else if (profile.memory.engagementStatus === 'warming') parts.push('دافئ');
    else if (profile.memory.engagementStatus === 'inactive') parts.push('غير نشط');

    if (profile.behavioralScore.segment === 'champion') parts.push('بطل');
    else if (profile.behavioralScore.segment === 'loyal') parts.push('مخلص');

    return parts.length ? parts.join(' / ') : 'عام';
  }

  private suggestCouponGoal(profile: CustomerIntelligenceProfile): string {
    if (profile.riskLevel === 'high') return 'winback';
    if (profile.behavioralScore.segment === 'champion') return 'premium_upgrade';
    return 'basket_expansion';
  }

  private buildAudienceStateLabel(profiles: CustomerIntelligenceProfile[]): string {
    const active = profiles.filter((p) => p.memory.engagementStatus === 'active').length;
    const inactive = profiles.filter((p) => p.memory.engagementStatus === 'inactive').length;
    const percentage = profiles.length > 0 ? Math.round((active / profiles.length) * 100) : 0;
    return `${percentage}% نشط, ${Math.round(((profiles.length - active) / profiles.length) * 100)}% غير نشط`;
  }

  private findBestProfitOpportunity(profiles: CustomerIntelligenceProfile[]): string {
    const bestByMargin = profiles
      .filter((p) => p.behavioralScore.profitContribution > 0)
      .sort((a, b) => b.behavioralScore.profitContribution - a.behavioralScore.profitContribution)[0];

    if (!bestByMargin) return 'لا توجد فرص واضحة';
    return `${bestByMargin.memory.name} بربح ${Math.round(bestByMargin.behavioralScore.profitContribution)} جنيه`;
  }
}
