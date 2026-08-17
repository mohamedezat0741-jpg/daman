import type {
  CustomerIntelligenceProfile,
  MarketingAudienceSummary,
  MarketingConfidenceLevel
} from '../../../shared/types/marketing.js';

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

function determineAudienceState(profiles: CustomerIntelligenceProfile[]) {
  const inactiveOrAtRisk = profiles.filter(
    (item) => item.memory.inactivityRisk.level === 'high' || item.memory.inactivityRisk.level === 'critical'
  ).length;
  const strongCustomers = profiles.filter(
    (item) => item.behavioralScore.segment === 'champion' || item.behavioralScore.segment === 'loyal'
  ).length;
  const inactiveCustomers = profiles.filter((item) => item.memory.engagementStatus === 'inactive').length;

  if (inactiveOrAtRisk >= Math.max(1, Math.ceil(profiles.length * 0.35))) {
    return { key: 'risk_of_loss' as const, label: 'خطر فقد' };
  }
  if (inactiveCustomers >= Math.max(1, Math.ceil(profiles.length * 0.3))) {
    return { key: 'inactive_customers' as const, label: 'عملاء غير نشطين' };
  }
  if (strongCustomers >= Math.max(1, Math.ceil(profiles.length * 0.3))) {
    return { key: 'strong_customers' as const, label: 'عملاء أقوياء' };
  }
  return { key: 'growth' as const, label: 'نمو' };
}

export class AudienceSummaryService {
  buildSummary(input: {
    profiles: CustomerIntelligenceProfile[];
    audienceCount?: number;
    reason: string;
  }): MarketingAudienceSummary {
    const profiles = input.profiles;
    const state = determineAudienceState(profiles);
    const averageConfidenceScore = round(average(profiles.map((item) => item.memory.confidenceScore)), 0);
    const averageCustomerValue = round(average(profiles.map((item) => item.behavioralScore.lifetimeValue)));
    const averagePurchaseFrequencyPerMonth = round(average(profiles.map((item) => item.behavioralScore.purchaseFrequency)));
    const churnRiskRate = profiles.length
      ? round(
          (profiles.filter((item) => item.memory.inactivityRisk.level === 'high' || item.memory.inactivityRisk.level === 'critical').length /
            profiles.length) *
            100,
          0
        )
      : 0;
    const bestProfitCustomer = [...profiles].sort(
      (a, b) => b.behavioralScore.profitContribution - a.behavioralScore.profitContribution
    )[0];
    const dataQualityScore = round(average(profiles.map((item) => item.memory.dataQuality.completenessScore)), 0);
    const dataQualityLabel =
      dataQualityScore >= 80 ? 'strong' : dataQualityScore >= 60 ? 'fair' : 'weak';

    return {
      customerCount: Math.max(input.audienceCount ?? profiles.length, profiles.length),
      audienceState: state.key,
      audienceStateLabel: state.label,
      averageConfidenceScore,
      averageConfidenceLevel: toConfidenceLevel(averageConfidenceScore),
      averageCustomerValue,
      averagePurchaseFrequencyPerMonth,
      churnRiskRate,
      bestProfitOpportunity: bestProfitCustomer
        ? `${bestProfitCustomer.memory.name} يملك أعلى ربح فعلي داخل هذه الشريحة.`
        : 'لا توجد فرصة ربح كافية بعد.',
      reason: input.reason,
      dataQualityLabel,
      dataQualityScore
    };
  }
}
