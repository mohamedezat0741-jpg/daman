import type { CustomerRuntimeMode } from './domain.js';

export type MarketingConfidenceLevel = 'high' | 'medium' | 'low';
export type MarketingEligibilityStatus = 'eligible' | 'limited' | 'blocked';
export type CustomerEngagementStatus = 'new' | 'active' | 'warming' | 'at_risk' | 'inactive';
export type CustomerInactivityRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type DiscountSensitivityLevel = 'low' | 'medium' | 'high' | 'unknown';
export type RefundBehaviorLevel = 'minimal' | 'moderate' | 'heavy' | 'unknown';

export interface MarketingEvidenceItem {
  label: string;
  value: string;
}

export interface MarketingRecommendation {
  reason: string;
  evidence: MarketingEvidenceItem[];
  expectedImpact: string;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  recommendedAction: string;
}

export interface MarketingDataQualityWarning {
  code: string;
  message: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface MarketingDataQuality {
  completenessScore: number;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  warnings: MarketingDataQualityWarning[];
}

export interface CustomerFavoriteItem {
  id: string;
  name: string;
  sku?: string | null;
  quantity: number;
  revenue: number;
}

export interface CustomerFavoriteCategory {
  id: string;
  name: string;
  quantity: number;
  revenue: number;
}

export interface CustomerPredictedReturnWindow {
  expectedDate: string | null;
  daysUntilExpected: number | null;
  cadenceDays: number | null;
  windowSizeDays: number | null;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
}

export interface CustomerRiskSnapshot {
  level: CustomerInactivityRiskLevel;
  score: number;
  reason: string;
}

export interface CustomerMarketingEligibility {
  status: MarketingEligibilityStatus;
  reason: string;
}

export interface BehavioralScore {
  customerId: string;
  lifetimeValue: number;
  profitContribution: number;
  purchaseFrequency: number;
  averageOrderValue: number;
  recencyScore: number;
  frequencyScore: number;
  monetaryScore: number;
  profitScore: number;
  engagementScore: number;
  riskScore: number;
  riskLevel: 'low' | 'medium' | 'high';
  overallRFMScore: number;
  segment: 'champion' | 'loyal' | 'potential' | 'new' | 'at_risk' | 'lost';
  confidenceScore: number;
}

export interface CustomerInsight {
  customerId: string;
  title: string;
  description: string;
  severity: 'info' | 'warning' | 'critical';
  impact: string;
  expectedImpact: string;
  expectedOutcome: string;
  action: string;
  recommendedAction: string;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  reason: string;
  evidence: string[];
}

export interface CustomerIntelligenceProfile {
  customerId: string;
  memory: CustomerMemoryProfile;
  behavioralScore: BehavioralScore;
  insights: CustomerInsight[];
  nextBestAction: string;
  riskLevel: 'low' | 'medium' | 'high';
  valueSegment: 'low' | 'medium' | 'high';
}

export interface CustomerMemoryProfile {
  customerId: string;
  code: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  customerType: string;
  customerMode?: CustomerRuntimeMode;
  isQuickCustomer?: boolean;
  isActive: boolean;
  createdAt: string;
  firstPurchaseAt: string | null;
  lastPurchaseAt: string | null;
  totalOrders: number;
  totalRevenue: number;
  totalProfit: number;
  averageOrderValue: number;
  purchaseFrequencyDays: number | null;
  daysSinceLastPurchase: number | null;
  totalUnitsSold: number;
  totalReturnedUnits: number;
  totalReturnAmount: number;
  returnRate: number;
  refundBehavior: RefundBehaviorLevel;
  discountSensitivity: DiscountSensitivityLevel;
  lifetimeValue: number;
  profitContribution: number;
  preferredPaymentMethod: string | null;
  preferredBuyingTime: string | null;
  inactivityRisk: CustomerRiskSnapshot;
  predictedReturnWindow: CustomerPredictedReturnWindow;
  favoriteProducts: CustomerFavoriteItem[];
  favoriteCategories: CustomerFavoriteCategory[];
  engagementStatus: CustomerEngagementStatus;
  marketingEligibility: CustomerMarketingEligibility;
  dataQuality: MarketingDataQuality;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  recommendedAction: MarketingRecommendation;
}

export interface CustomerMemoryListFilters {
  search?: string;
  engagementStatus?: CustomerEngagementStatus | 'all';
  inactivityRisk?: CustomerInactivityRiskLevel | 'all';
  marketingEligibility?: MarketingEligibilityStatus | 'all';
  page?: number;
  pageSize?: number;
}

export interface CustomerMemoryListSummary {
  customersCount: number;
  activeCustomers: number;
  inactiveCustomers: number;
  eligibleCustomers: number;
  blockedCustomers: number;
  highRiskCustomers: number;
  averageConfidenceScore: number;
}

export interface CustomerMemoryListResponse {
  items: CustomerMemoryProfile[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: CustomerMemoryListSummary;
}

export interface CustomerMemoryRefreshResult {
  mode: 'live';
  refreshedCustomers: number;
  generatedAt: string;
  warnings: MarketingDataQualityWarning[];
}

export type MarketingCouponGoal =
  | 'winback'
  | 'basket_expansion'
  | 'inventory_flush'
  | 'premium_upgrade'
  | 'margin_safe'
  | 'time_limited';

export type MarketingCouponType =
  | 'winback_coupon'
  | 'margin_safe_coupon'
  | 'inventory_flush_coupon'
  | 'basket_expansion_coupon'
  | 'premium_upgrade_coupon'
  | 'time_limited_coupon';

export interface MarketingCouponRecommendation {
  couponType: MarketingCouponType;
  customerId?: string | null;
  productIds?: string[];
  discountType: 'percent' | 'fixed_amount';
  discountValue: number;
  minBasketValue: number;
  expiresAt?: string | null;
  reason: string;
  evidence: MarketingEvidenceItem[];
  expectedRevenue: number;
  expectedMargin: number;
  expectedProfitImpact: number;
  riskScore: number;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  safetyLevel: 'safe' | 'moderate' | 'risky';
  marginSafety: string;
  inventoryImpact: string;
  targetReason: string;
  recommendedMessage: string;
  warnings: MarketingDataQualityWarning[];
}

export interface MarketingPersistedCoupon extends MarketingCouponRecommendation {
  id: string;
  couponCode: string;
  goal: MarketingCouponGoal;
  status: 'draft' | 'suggested' | 'active' | 'used' | 'expired' | 'cancelled';
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  campaignId?: string | null;
  usedSaleId?: string | null;
  usedAt?: string | null;
}

export interface MarketingCouponRecommendationFilters {
  customerId?: string;
  goal?: MarketingCouponGoal;
}

export interface MarketingAudienceSummary {
  customerCount: number;
  audienceState: 'growth' | 'risk_of_loss' | 'strong_customers' | 'inactive_customers';
  audienceStateLabel: string;
  averageConfidenceScore: number;
  averageConfidenceLevel: MarketingConfidenceLevel;
  averageCustomerValue: number;
  averagePurchaseFrequencyPerMonth: number;
  churnRiskRate: number;
  bestProfitOpportunity: string;
  reason: string;
  dataQualityLabel: 'strong' | 'fair' | 'weak';
  dataQualityScore: number;
}

export interface MarketingGrowthOpportunity {
  id: string;
  type: 'winback' | 'basket_growth' | 'inventory_flush' | 'upsell' | 'cross_sell' | 'margin_protection';
  title: string;
  audienceLabel: string;
  reason: string;
  expectedRevenue: number;
  expectedProfit: number;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  riskLevel: 'low' | 'medium' | 'high';
  recommendedAction: string;
  couponGoal?: MarketingCouponGoal;
}

export interface MarketingRecommendationFeedItem {
  id: string;
  priority: 'high' | 'medium' | 'low';
  title: string;
  reason: string;
  expectedImpact: string;
  expectedProfit: number;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  action: string;
}

export interface MarketingCampaignForecast {
  goal: 'revenue' | 'retention' | 'basket_growth' | 'inventory_flush';
  expectedReach: number;
  expectedConversionRate: number;
  expectedRevenue: number;
  expectedProfit: number;
  confidenceScore: number;
  confidenceLevel: MarketingConfidenceLevel;
  riskLevel: 'low' | 'medium' | 'high';
}

export interface MarketingGrowthOverview {
  audienceSummary: MarketingAudienceSummary;
  growthOpportunity: MarketingGrowthOpportunity | null;
  recommendations: MarketingRecommendationFeedItem[];
  forecast: MarketingCampaignForecast | null;
}
