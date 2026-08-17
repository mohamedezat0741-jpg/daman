import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from '../assistant/assistant-planning.service.js';
import type { CustomerIntelligenceService } from '../customer/customer-intelligence.service.js';

export type MarketingPriority = 'critical' | 'high' | 'medium' | 'low';
export type MarketingOpportunityStatus = 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
export type MarketingRecommendationStatus = 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
export type MarketingAlertStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';
export type MarketingDecisionStatus = 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface MarketingAudienceSegmentRecord {
  id: string;
  segmentKey: string;
  segmentName: string;
  customerCount: number;
  estimatedValue: number;
  avgCustomerValue: number;
  churnRiskAvg: number;
  vipScoreAvg: number;
  loyaltyScoreAvg: number;
  dataQualityScore: number;
  confidenceScore: number;
  summary: Record<string, unknown>;
  updatedAt: string;
}

export interface MarketingOpportunityRecord {
  id: string;
  opportunityType: string;
  segmentKey: string;
  title: string;
  summary: string;
  estimatedReach: number;
  estimatedValue: number;
  expectedConversionRate: number;
  confidenceScore: number;
  priority: MarketingPriority;
  reason: Record<string, unknown>;
  suggestedOffer: Record<string, unknown>;
  status: MarketingOpportunityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingRecommendationRecord {
  id: string;
  recommendationType: string;
  segmentKey: string;
  title: string;
  summary: string;
  priority: MarketingPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  status: MarketingRecommendationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingAlertRecord {
  id: string;
  alertType: string;
  segmentKey: string | null;
  severity: MarketingPriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: MarketingAlertStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingDecisionRecord {
  id: string;
  decisionType: string;
  segmentKey: string | null;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  status: MarketingDecisionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MarketingDataQualitySummary {
  customer_count: number;
  customers_with_sales: number;
  active_30d: number;
  active_90d: number;
  dormant_count: number;
  vip_count: number;
  average_confidence: number;
  data_quality_score: number;
  confidence_cap: number;
  warnings: string[];
}

export interface MarketingSummary {
  updatedAt: string | null;
  audienceCount: number;
  audienceSegmentsCount: number;
  bestAudience: MarketingAudienceSegmentRecord | null;
  dormantSegment: MarketingAudienceSegmentRecord | null;
  vipSegment: MarketingAudienceSegmentRecord | null;
  opportunitiesCount: number;
  recommendationsCount: number;
  alertsCount: number;
  decisionsCount: number;
  dataQualitySummary: MarketingDataQualitySummary;
  dataQualityWarning: string | null;
  topOpportunity: MarketingOpportunityRecord | null;
  topDecision: MarketingDecisionRecord | null;
  safetyNote: string;
}

export interface MarketingRebuildResult {
  audienceRows: number;
  opportunityRows: number;
  recommendationRows: number;
  alertRows: number;
  decisionRows: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface MarketingListFilters {
  status?: string | null;
  type?: string | null;
  priority?: string | null;
  severity?: string | null;
  segmentKey?: string | null;
  limit?: number;
  offset?: number;
}

export interface MarketingOpportunityToPlanResult {
  opportunity: MarketingOpportunityRecord;
  plan: AssistantPlanRecord;
}

export interface MarketingDecisionToPlanResult {
  decision: MarketingDecisionRecord;
  plan: AssistantPlanRecord;
}

type Row = Record<string, unknown>;

type CustomerSignal = {
  customerId: string;
  customerName: string;
  createdAt: string | null;
  totalSales: number;
  invoicesCount: number;
  avgInvoiceValue: number;
  lastPurchaseAt: string | null;
  daysSinceLastPurchase: number | null;
  sales30d: number;
  sales90d: number;
  lifetimeValue: number;
  loyaltyScore: number;
  vipScore: number;
  churnScore: number;
  growthScore: number;
  riskScore: number;
};

type AudienceBuildContext = {
  customers: CustomerSignal[];
  segments: MarketingAudienceSegmentRecord[];
  quality: MarketingDataQualitySummary;
  avgLifetimeValue: number;
  highValueThreshold: number;
  lowValueThreshold: number;
};

type OpportunityCandidate = Omit<MarketingOpportunityRecord, 'id' | 'status' | 'createdAt' | 'updatedAt'>;
type RecommendationCandidate = Omit<MarketingRecommendationRecord, 'id' | 'status' | 'createdAt' | 'updatedAt'>;
type AlertCandidate = Omit<MarketingAlertRecord, 'id' | 'status' | 'createdAt' | 'updatedAt'>;
type DecisionCandidate = Omit<MarketingDecisionRecord, 'id' | 'status' | 'createdAt' | 'updatedAt'>;

const SAFETY_NOTE = 'لا يتم إنشاء أو إرسال أي حملة تلقائيًا.';
const LOW_DATA_WARNING = 'بيانات العملاء قليلة، النتائج إرشادية وليست حاسمة.';

const SEGMENT_NAMES: Record<string, string> = {
  vip_customers: 'عملاء VIP',
  dormant_customers: 'عملاء خاملون',
  churn_risk_customers: 'عملاء معرضون للتوقف',
  active_customers: 'عملاء نشطون',
  high_value_customers: 'عملاء عالي القيمة',
  low_value_customers: 'عملاء منخفضو القيمة',
  new_customers: 'عملاء جدد',
  loyalty_candidates: 'مرشحون للولاء',
  reactivation_candidates: 'مرشحون لإعادة التنشيط'
};

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round(value: unknown, digits = 2) {
  const numeric = safeNumber(value, 0);
  const factor = 10 ** digits;
  return Math.round((numeric + Number.EPSILON) * factor) / factor;
}

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseRecordArray(value: unknown): Array<Record<string, unknown>> {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) as Array<Record<string, unknown>>;
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) as Array<Record<string, unknown>> : [];
  } catch {
    return [];
  }
}

function average(rows: number[]) {
  if (!rows.length) return 0;
  return rows.reduce((sum, item) => sum + safeNumber(item, 0), 0) / rows.length;
}

function daysSince(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
}

function isWithinDays(value: string | null, days: number) {
  const diff = daysSince(value);
  return diff !== null && diff <= days;
}

function expectedConversionRate(base: number, confidenceScore: number) {
  const adjusted = base * (0.55 + clamp(confidenceScore) / 200);
  return round(Math.max(0.01, Math.min(0.35, adjusted)), 4);
}

export class MarketingIntelligenceService {
  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly assistantPlanningService: AssistantPlanningService,
    private readonly customerIntelligenceService?: CustomerIntelligenceService
  ) {}

  rebuildMarketingIntelligence(): MarketingRebuildResult {
    this.recordEvent('marketing_intelligence.rebuild_started', { scope: 'all' });
    this.emitRuntimeEvent('marketing_intelligence.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const audienceRows = this.rebuildAudienceMemory();
        const opportunityRows = this.rebuildMarketingOpportunities();
        const recommendationRows = this.rebuildMarketingRecommendations();
        const alertRows = this.rebuildMarketingAlerts();
        const decisionRows = this.rebuildMarketingDecisions();
        const summary = this.getMarketingSummary();
        const snapshot = this.recordSnapshot('all', {
          audienceRows,
          opportunityRows,
          recommendationRows,
          alertRows,
          decisionRows,
          audienceCount: summary.audienceCount,
          opportunitiesCount: summary.opportunitiesCount,
          recommendationsCount: summary.recommendationsCount,
          alertsCount: summary.alertsCount,
          decisionsCount: summary.decisionsCount,
          dataQualitySummary: summary.dataQualitySummary,
          safetyNote: SAFETY_NOTE
        });
        return {
          audienceRows,
          opportunityRows,
          recommendationRows,
          alertRows,
          decisionRows,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.recordEvent('marketing_intelligence.rebuild_completed', result);
      this.emitRuntimeEvent('marketing_intelligence.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      const payload = { scope: 'all', error: error instanceof Error ? error.message : String(error) };
      this.recordEvent('marketing_intelligence.rebuild_failed', payload);
      this.emitRuntimeEvent('marketing_intelligence.rebuild_failed', 'warning', payload);
      throw error;
    }
  }

  rebuildAudienceMemory(): number {
    if (!this.tableExists('marketing_audience_memory')) return 0;
    this.ensureCustomerIntelligenceBaseline();
    const context = this.buildAudienceContext();
    const now = new Date().toISOString();
    for (const segment of context.segments) {
      this.upsertAudienceSegment(segment, now);
    }
    this.recordEvent('marketing_intelligence.audience_memory_rebuilt', {
      count: context.segments.length,
      customerCount: context.quality.customer_count,
      dataQualityScore: context.quality.data_quality_score,
      warnings: context.quality.warnings
    });
    return context.segments.length;
  }

  rebuildMarketingOpportunities(): number {
    if (!this.tableExists('marketing_opportunities')) return 0;
    this.ensureAudienceRows();
    const candidates = this.opportunityCandidates();
    const now = new Date().toISOString();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertOpportunity(candidate, now).id);
    this.expireUntouched('marketing_opportunities', 'active', touched, now);
    this.recordEvent('marketing_intelligence.opportunities_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildMarketingRecommendations(): number {
    if (!this.tableExists('marketing_recommendations')) return 0;
    this.ensureAudienceRows();
    const candidates = this.recommendationCandidates();
    const now = new Date().toISOString();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertRecommendation(candidate, now).id);
    this.expireUntouched('marketing_recommendations', 'active', touched, now);
    this.recordEvent('marketing_intelligence.recommendations_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildMarketingAlerts(): number {
    if (!this.tableExists('marketing_alerts')) return 0;
    this.ensureAudienceRows();
    const candidates = this.alertCandidates();
    const now = new Date().toISOString();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertAlert(candidate, now).id);
    this.expireUntouched('marketing_alerts', 'active', touched, now);
    this.recordEvent('marketing_intelligence.alerts_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildMarketingDecisions(): number {
    if (!this.tableExists('marketing_decisions')) return 0;
    this.ensureAudienceRows();
    const candidates = this.decisionCandidates();
    const now = new Date().toISOString();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertDecision(candidate, now).id);
    this.expireUntouched('marketing_decisions', 'recommended', touched, now);
    this.recordEvent('marketing_intelligence.decisions_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  getMarketingSummary(): MarketingSummary {
    const audiences = this.listAudienceSegments({ limit: 100 });
    const bestAudience = this.bestAudience(audiences);
    const quality = this.qualityFromAudience(audiences);
    return {
      updatedAt: this.stringValue(`SELECT MAX(updated_at) as value FROM marketing_audience_memory`),
      audienceCount: audiences.filter((item) => item.customerCount > 0).length,
      audienceSegmentsCount: audiences.length,
      bestAudience,
      dormantSegment: audiences.find((item) => item.segmentKey === 'dormant_customers') ?? null,
      vipSegment: audiences.find((item) => item.segmentKey === 'vip_customers') ?? null,
      opportunitiesCount: this.countWhere('marketing_opportunities', `status = 'active'`),
      recommendationsCount: this.countWhere('marketing_recommendations', `status = 'active'`),
      alertsCount: this.countWhere('marketing_alerts', `status = 'active'`),
      decisionsCount: this.countWhere('marketing_decisions', `status = 'recommended'`),
      dataQualitySummary: quality,
      dataQualityWarning: quality.warnings[0] ?? null,
      topOpportunity: this.listMarketingOpportunities({ status: 'active', limit: 1 })[0] ?? null,
      topDecision: this.listMarketingDecisions({ status: 'recommended', limit: 1 })[0] ?? null,
      safetyNote: SAFETY_NOTE
    };
  }

  listAudienceSegments(filters: MarketingListFilters = {}): MarketingAudienceSegmentRecord[] {
    if (!this.tableExists('marketing_audience_memory')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.segmentKey) {
      clauses.push('segment_key = ?');
      params.push(filters.segmentKey);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, segment_key as segmentKey, segment_name as segmentName,
             customer_count as customerCount, estimated_value as estimatedValue,
             avg_customer_value as avgCustomerValue, churn_risk_avg as churnRiskAvg,
             vip_score_avg as vipScoreAvg, loyalty_score_avg as loyaltyScoreAvg,
             data_quality_score as dataQualityScore, confidence_score as confidenceScore,
             summary_json as summaryJson, updated_at as updatedAt
      FROM marketing_audience_memory
      ${where}
      ORDER BY customer_count DESC, confidence_score DESC, estimated_value DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 50, 1000), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapAudience(row));
  }

  listMarketingOpportunities(filters: MarketingListFilters = {}): MarketingOpportunityRecord[] {
    if (!this.tableExists('marketing_opportunities')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('opportunity_type = ?');
      params.push(filters.type);
    }
    if (filters.priority) {
      clauses.push('priority = ?');
      params.push(filters.priority);
    }
    if (filters.segmentKey) {
      clauses.push('segment_key = ?');
      params.push(filters.segmentKey);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT ${this.opportunityColumns()}
      FROM marketing_opportunities
      ${where}
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               confidence_score DESC, estimated_value DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20, 100), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapOpportunity(row));
  }

  listMarketingRecommendations(filters: MarketingListFilters = {}): MarketingRecommendationRecord[] {
    if (!this.tableExists('marketing_recommendations')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('recommendation_type = ?');
      params.push(filters.type);
    }
    if (filters.priority) {
      clauses.push('priority = ?');
      params.push(filters.priority);
    }
    if (filters.segmentKey) {
      clauses.push('segment_key = ?');
      params.push(filters.segmentKey);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT ${this.recommendationColumns()}
      FROM marketing_recommendations
      ${where}
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               impact_score DESC, urgency_score DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20, 100), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapRecommendation(row));
  }

  listMarketingAlerts(filters: MarketingListFilters = {}): MarketingAlertRecord[] {
    if (!this.tableExists('marketing_alerts')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('alert_type = ?');
      params.push(filters.type);
    }
    if (filters.severity ?? filters.priority) {
      clauses.push('severity = ?');
      params.push(String(filters.severity ?? filters.priority));
    }
    if (filters.segmentKey) {
      clauses.push('segment_key = ?');
      params.push(filters.segmentKey);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT ${this.alertColumns()}
      FROM marketing_alerts
      ${where}
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20, 100), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapAlert(row));
  }

  listMarketingDecisions(filters: MarketingListFilters = {}): MarketingDecisionRecord[] {
    if (!this.tableExists('marketing_decisions')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.type) {
      clauses.push('decision_type = ?');
      params.push(filters.type);
    }
    if (filters.segmentKey) {
      clauses.push('segment_key = ?');
      params.push(filters.segmentKey);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT ${this.decisionColumns()}
      FROM marketing_decisions
      ${where}
      ORDER BY impact_score DESC, confidence_score DESC, risk_score ASC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20, 100), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapDecision(row));
  }

  listVipOpportunities(): MarketingOpportunityRecord[] {
    return this.listMarketingOpportunities({ status: 'active', type: 'vip_offer_opportunity', limit: 20 });
  }

  listDormantOpportunities(): MarketingOpportunityRecord[] {
    return this.listMarketingOpportunities({ status: 'active', type: 'reactivation_opportunity', limit: 20 });
  }

  listRetentionOpportunities(): MarketingOpportunityRecord[] {
    return this.listMarketingOpportunities({ status: 'active', type: 'retention_opportunity', limit: 20 });
  }

  convertOpportunityToAssistantPlan(id: string): MarketingOpportunityToPlanResult {
    return withTransaction(() => {
      const opportunity = this.findOpportunityByPrefix(id);
      if (!opportunity) throw new Error(`Marketing opportunity not found: ${id}`);
      const plan = this.assistantPlanningService.createPlan({
        planType: 'marketing.plan_campaign',
        text: [
          opportunity.title,
          opportunity.summary,
          `segment=${opportunity.segmentKey}`,
          `offer=${String(opportunity.suggestedOffer.offerName ?? opportunity.suggestedOffer.offerType ?? 'manual review offer')}`
        ].join('\n'),
        channel: 'in_app',
        userId: null,
        chatId: null,
        context: {
          source: 'marketing_opportunity',
          opportunityId: opportunity.id,
          opportunityType: opportunity.opportunityType,
          segmentKey: opportunity.segmentKey,
          reason: opportunity.reason,
          suggestedOffer: opportunity.suggestedOffer,
          noDraftInMKT1: true,
          noApproval: true,
          noCampaign: true,
          noCoupon: true,
          noWhatsapp: true,
          noSales: true,
          noCustomerMutation: true,
          noBalanceChange: true,
          noBusinessExecution: true
        }
      });
      const now = new Date().toISOString();
      db.prepare(`UPDATE marketing_opportunities SET status = 'converted_to_plan', updated_at = ? WHERE id = ?`).run(now, opportunity.id);
      this.recordEvent('marketing_intelligence.opportunity_converted_to_plan', { opportunityId: opportunity.id, planId: plan.id, planType: plan.planType });
      this.emitRuntimeEvent('marketing_intelligence.opportunity_converted_to_plan', 'info', { opportunityId: opportunity.id, planId: plan.id }, opportunity.id);
      const updated = this.findOpportunityByPrefix(opportunity.id);
      if (!updated) throw new Error(`Marketing opportunity could not be loaded after conversion: ${opportunity.id}`);
      return { opportunity: updated, plan };
    });
  }

  convertDecisionToAssistantPlan(id: string): MarketingDecisionToPlanResult {
    return withTransaction(() => {
      const decision = this.findDecisionByPrefix(id);
      if (!decision) throw new Error(`Marketing decision not found: ${id}`);
      const plan = this.assistantPlanningService.createPlan({
        planType: 'marketing.plan_campaign',
        text: [
          decision.title,
          decision.problemSummary,
          `segment=${decision.segmentKey ?? 'general'}`,
          `recommended=${String(decision.recommendedOption.optionName ?? decision.recommendedOption.action ?? 'manual review')}`
        ].join('\n'),
        channel: 'in_app',
        userId: null,
        chatId: null,
        context: {
          source: 'marketing_decision',
          decisionId: decision.id,
          decisionType: decision.decisionType,
          segmentKey: decision.segmentKey,
          recommendedOption: decision.recommendedOption,
          alternatives: decision.alternatives,
          noDraftInMKT1: true,
          noApproval: true,
          noCampaign: true,
          noCoupon: true,
          noWhatsapp: true,
          noSales: true,
          noCustomerMutation: true,
          noBalanceChange: true,
          noBusinessExecution: true
        }
      });
      const now = new Date().toISOString();
      db.prepare(`UPDATE marketing_decisions SET status = 'converted_to_plan', updated_at = ? WHERE id = ?`).run(now, decision.id);
      this.recordEvent('marketing_intelligence.decision_converted_to_plan', { decisionId: decision.id, planId: plan.id, planType: plan.planType });
      this.emitRuntimeEvent('marketing_intelligence.decision_converted_to_plan', 'info', { decisionId: decision.id, planId: plan.id }, decision.id);
      const updated = this.findDecisionByPrefix(decision.id);
      if (!updated) throw new Error(`Marketing decision could not be loaded after conversion: ${decision.id}`);
      return { decision: updated, plan };
    });
  }

  acknowledgeAlert(id: string): MarketingAlertRecord {
    const alert = this.findAlertByPrefix(id);
    if (!alert) throw new Error(`Marketing alert not found: ${id}`);
    if (alert.status !== 'active') return alert;
    const now = new Date().toISOString();
    db.prepare(`UPDATE marketing_alerts SET status = 'acknowledged', updated_at = ? WHERE id = ?`).run(now, alert.id);
    this.recordEvent('marketing_intelligence.alert_acknowledged', { alertId: alert.id, alertType: alert.alertType });
    this.emitRuntimeEvent('marketing_intelligence.alert_acknowledged', 'info', { alertId: alert.id }, alert.id);
    const updated = this.findAlertByPrefix(alert.id);
    if (!updated) throw new Error(`Marketing alert could not be loaded after acknowledgement: ${alert.id}`);
    return updated;
  }

  dismissRecommendation(id: string): MarketingRecommendationRecord {
    const recommendation = this.findRecommendationByPrefix(id);
    if (!recommendation) throw new Error(`Marketing recommendation not found: ${id}`);
    if (recommendation.status !== 'active') return recommendation;
    const now = new Date().toISOString();
    db.prepare(`UPDATE marketing_recommendations SET status = 'dismissed', updated_at = ? WHERE id = ?`).run(now, recommendation.id);
    this.recordEvent('marketing_intelligence.recommendation_dismissed', { recommendationId: recommendation.id, recommendationType: recommendation.recommendationType });
    this.emitRuntimeEvent('marketing_intelligence.recommendation_dismissed', 'info', { recommendationId: recommendation.id }, recommendation.id);
    const updated = this.findRecommendationByPrefix(recommendation.id);
    if (!updated) throw new Error(`Marketing recommendation could not be loaded after dismiss: ${recommendation.id}`);
    return updated;
  }

  private buildAudienceContext(): AudienceBuildContext {
    const customers = this.readCustomerSignals();
    const quality = this.calculateDataQuality(customers);
    const avgLifetimeValue = average(customers.filter((row) => row.invoicesCount > 0).map((row) => row.lifetimeValue));
    const highValueThreshold = Math.max(avgLifetimeValue * 1.5, average(customers.map((row) => row.avgInvoiceValue)), 1);
    const lowValueThreshold = Math.max(avgLifetimeValue * 0.35, 1);
    const byKey: Array<[string, CustomerSignal[]]> = [
      ['vip_customers', customers.filter((row) => row.vipScore >= 70)],
      ['dormant_customers', customers.filter((row) => this.isDormant(row))],
      ['churn_risk_customers', customers.filter((row) => row.churnScore >= 70 || row.riskScore >= 70)],
      ['active_customers', customers.filter((row) => this.isActive90d(row))],
      ['high_value_customers', customers.filter((row) => row.invoicesCount > 0 && (row.lifetimeValue >= highValueThreshold || row.vipScore >= 60))],
      ['low_value_customers', customers.filter((row) => row.invoicesCount === 0 || row.lifetimeValue <= lowValueThreshold)],
      ['new_customers', customers.filter((row) => isWithinDays(row.createdAt, 30) || (row.invoicesCount <= 1 && row.daysSinceLastPurchase !== null && row.daysSinceLastPurchase <= 30))],
      ['loyalty_candidates', customers.filter((row) => this.isActive90d(row) && row.loyaltyScore >= 55 && row.vipScore < 80)],
      ['reactivation_candidates', customers.filter((row) => this.isDormant(row) && (row.lifetimeValue > 0 || row.churnScore >= 60))]
    ];
    const segments = byKey.map(([segmentKey, rowsForSegment]) => this.buildAudienceSegment(segmentKey, rowsForSegment, quality));
    return { customers, segments, quality, avgLifetimeValue, highValueThreshold, lowValueThreshold };
  }

  private buildAudienceSegment(segmentKey: string, rows: CustomerSignal[], quality: MarketingDataQualitySummary): MarketingAudienceSegmentRecord {
    const estimatedValue = rows.reduce((sum, row) => sum + row.lifetimeValue, 0);
    const customerCount = rows.length;
    const confidenceScore = this.segmentConfidence(customerCount, quality);
    return {
      id: '',
      segmentKey,
      segmentName: SEGMENT_NAMES[segmentKey] ?? segmentKey,
      customerCount,
      estimatedValue: round(estimatedValue),
      avgCustomerValue: customerCount > 0 ? round(estimatedValue / customerCount) : 0,
      churnRiskAvg: round(average(rows.map((row) => row.churnScore))),
      vipScoreAvg: round(average(rows.map((row) => row.vipScore))),
      loyaltyScoreAvg: round(average(rows.map((row) => row.loyaltyScore))),
      dataQualityScore: quality.data_quality_score,
      confidenceScore,
      summary: {
        segment_key: segmentKey,
        segment_customer_count: customerCount,
        customer_count: quality.customer_count,
        customers_with_sales: quality.customers_with_sales,
        active_30d: quality.active_30d,
        active_90d: quality.active_90d,
        dormant_count: quality.dormant_count,
        vip_count: quality.vip_count,
        average_confidence: quality.average_confidence,
        data_quality_score: quality.data_quality_score,
        confidence_cap: quality.confidence_cap,
        warnings: quality.warnings,
        sample_customers: rows.slice(0, 8).map((row) => ({
          customerId: row.customerId,
          customerName: row.customerName,
          lifetimeValue: row.lifetimeValue,
          vipScore: row.vipScore,
          churnScore: row.churnScore
        })),
        safety_note: SAFETY_NOTE
      },
      updatedAt: new Date().toISOString()
    };
  }

  private opportunityCandidates(): OpportunityCandidate[] {
    const audiences = this.listAudienceSegments({ limit: 100 });
    const quality = this.qualityFromAudience(audiences);
    const businessSignals = this.readMarketingBusinessSignals();
    const byKey = new Map(audiences.map((item) => [item.segmentKey, item]));
    const candidates: OpportunityCandidate[] = [];
    const add = (candidate: OpportunityCandidate | null) => {
      if (candidate) candidates.push(candidate);
    };

    add(this.segmentOpportunity('reactivation_opportunity', byKey.get('dormant_customers') ?? null, {
      title: 'فرصة إعادة تنشيط العملاء الخاملين',
      summary: 'شريحة العملاء الخاملين مناسبة لخطة مراجعة آمنة بدون إنشاء حملة أو إرسال رسائل تلقائية.',
      baseConversionRate: 0.1,
      valueFactor: 0.14,
      offerType: 'manual_reactivation_review',
      offerName: 'عرض مراجعة لإعادة التنشيط',
      reasonExtra: { dormant_count: quality.dormant_count }
    }));

    add(this.segmentOpportunity('vip_offer_opportunity', byKey.get('vip_customers') ?? null, {
      title: 'فرصة عرض VIP للمراجعة',
      summary: 'يوجد جمهور VIP يستحق مراجعة عرض مخصص يدويًا بدون إنشاء كوبون فعلي.',
      baseConversionRate: 0.18,
      valueFactor: 0.2,
      offerType: 'manual_vip_offer_review',
      offerName: 'عرض VIP للمراجعة فقط',
      reasonExtra: { vip_count: quality.vip_count }
    }));

    add(this.segmentOpportunity('retention_opportunity', byKey.get('churn_risk_customers') ?? null, {
      title: 'فرصة احتفاظ للعملاء المعرضين للتوقف',
      summary: 'ارتفاع مخاطر التوقف يجعل الأفضل مراجعة خطة احتفاظ قبل أي حملة فعلية.',
      baseConversionRate: 0.12,
      valueFactor: 0.16,
      offerType: 'manual_retention_review',
      offerName: 'خطة احتفاظ للمراجعة فقط',
      reasonExtra: { churn_risk_segment: true }
    }));

    add(this.segmentOpportunity('loyalty_opportunity', byKey.get('loyalty_candidates') ?? null, {
      title: 'فرصة ولاء للعملاء النشطين',
      summary: 'يوجد عملاء مرشحون للولاء يمكن مراجعة عرض تقدير أو متابعة يدوي لهم.',
      baseConversionRate: 0.16,
      valueFactor: 0.12,
      offerType: 'manual_loyalty_review',
      offerName: 'عرض ولاء للمراجعة فقط',
      reasonExtra: { loyalty_candidates: true }
    }));

    const bundleSegment = (byKey.get('high_value_customers')?.customerCount ?? 0) > 0 ? byKey.get('high_value_customers') : byKey.get('active_customers');
    add(this.segmentOpportunity('bundle_offer_opportunity', bundleSegment ?? null, {
      title: 'فرصة Bundle أو عرض مركب للمراجعة',
      summary: 'الجمهور النشط أو عالي القيمة مناسب لمراجعة عرض مركب آمن بدون كوبون أو حملة فعلية.',
      baseConversionRate: 0.14,
      valueFactor: 0.1,
      offerType: 'manual_bundle_review',
      offerName: 'Bundle للمراجعة فقط',
      reasonExtra: { businessSignals }
    }));

    add(this.segmentOpportunity('seasonal_campaign_opportunity', byKey.get('active_customers') ?? null, {
      title: 'فرصة حملة موسمية للمراجعة',
      summary: 'يمكن مراجعة خطة موسمية صغيرة بناءً على العملاء النشطين، ولا يتم إنشاء campaign.',
      baseConversionRate: 0.09,
      valueFactor: 0.08,
      offerType: 'manual_seasonal_review',
      offerName: 'خطة موسمية للمراجعة فقط',
      reasonExtra: { seasonal_review_only: true }
    }));

    if (quality.customer_count < 20 || quality.data_quality_score < 45) {
      const sparseSegment = byKey.get('new_customers') ?? byKey.get('low_value_customers') ?? audiences[0] ?? null;
      if (sparseSegment) {
        candidates.push({
          opportunityType: 'low_confidence_learning_opportunity',
          segmentKey: sparseSegment.segmentKey,
          title: 'فرصة تعلم منخفضة الثقة',
          summary: LOW_DATA_WARNING,
          estimatedReach: Math.max(quality.customer_count, sparseSegment.customerCount),
          estimatedValue: round(Math.max(0, sparseSegment.estimatedValue * 0.03)),
          expectedConversionRate: expectedConversionRate(0.04, sparseSegment.confidenceScore),
          confidenceScore: Math.min(sparseSegment.confidenceScore, quality.confidence_cap, 35),
          priority: quality.customer_count < 5 ? 'low' : 'medium',
          reason: {
            low_customer_data: true,
            dataQuality: quality,
            noHighConfidenceDecision: true
          },
          suggestedOffer: this.suggestedOffer('learning_review_only', 'اختبار تعلم صغير للمراجعة', {
            maxAudience: Math.min(10, Math.max(1, quality.customer_count)),
            noCampaign: true,
            noCoupon: true,
            noWhatsapp: true
          })
        });
      }
    }

    return candidates.filter((candidate) => candidate.estimatedReach > 0 || candidate.opportunityType === 'low_confidence_learning_opportunity');
  }

  private recommendationCandidates(): RecommendationCandidate[] {
    const audiences = this.listAudienceSegments({ limit: 100 });
    const quality = this.qualityFromAudience(audiences);
    const byKey = new Map(audiences.map((item) => [item.segmentKey, item]));
    const opportunities = this.listMarketingOpportunities({ status: 'active', limit: 100 });
    const candidates: RecommendationCandidate[] = [];
    const add = (candidate: RecommendationCandidate | null) => {
      if (candidate) candidates.push(candidate);
    };

    add(this.segmentRecommendation('create_reactivation_plan', byKey.get('dormant_customers') ?? null, {
      title: 'راجع خطة إعادة تنشيط',
      summary: 'ابدأ بخطة مراجعة للعملاء الخاملين، بدون إنشاء حملة أو إرسال WhatsApp.',
      action: 'review_reactivation_plan',
      impact: 68,
      urgency: 70
    }));
    add(this.segmentRecommendation('create_vip_offer_plan', byKey.get('vip_customers') ?? null, {
      title: 'راجع عرض VIP آمن',
      summary: 'راجع عرضًا مخصصًا لشريحة VIP دون إنشاء coupon فعلي.',
      action: 'review_vip_offer_plan',
      impact: 78,
      urgency: 55
    }));
    add(this.segmentRecommendation('create_retention_plan', byKey.get('churn_risk_customers') ?? null, {
      title: 'راجع خطة احتفاظ',
      summary: 'شريحة مخاطر التوقف تحتاج مراجعة احتفاظ قبل أي تسويق مباشر.',
      action: 'review_retention_plan',
      impact: 74,
      urgency: 75
    }));

    const best = this.bestAudience(audiences);
    if (best && best.customerCount > 0) {
      candidates.push({
        recommendationType: 'review_campaign_audience',
        segmentKey: best.segmentKey,
        title: 'راجع جمهور الحملة قبل أي تنفيذ',
        summary: `أفضل جمهور للمراجعة الآن: ${best.segmentName}. لا يتم إنشاء حملة تلقائيًا.`,
        priority: this.priorityFromScores(58, 55, best.confidenceScore, quality),
        impactScore: 58,
        urgencyScore: 55,
        confidenceScore: best.confidenceScore,
        reason: {
          bestAudience: best.segmentKey,
          dataQuality: quality,
          opportunities: opportunities.slice(0, 5).map((item) => item.id)
        },
        suggestedAction: this.suggestedAction('review_campaign_audience', best.segmentKey)
      });
    }

    if (quality.customer_count < 20 || quality.data_quality_score < 45) {
      const segmentKey = best?.segmentKey ?? 'low_value_customers';
      candidates.push({
        recommendationType: 'improve_customer_data',
        segmentKey,
        title: 'حسّن بيانات العملاء أولًا',
        summary: LOW_DATA_WARNING,
        priority: 'medium',
        impactScore: 50,
        urgencyScore: 45,
        confidenceScore: Math.min(quality.confidence_cap, 40),
        reason: { dataQuality: quality },
        suggestedAction: this.suggestedAction('improve_customer_data', segmentKey, { collectMissingPhones: true, reviewCustomerModes: true })
      });
      candidates.push({
        recommendationType: 'avoid_campaign_due_low_data',
        segmentKey,
        title: 'تجنب حملة واسعة بسبب ضعف البيانات',
        summary: 'لا تطلق حملة واسعة الآن؛ النتائج إرشادية ويجب تحسين البيانات أو اختبار صغير فقط.',
        priority: quality.customer_count < 5 ? 'high' : 'medium',
        impactScore: 40,
        urgencyScore: 70,
        confidenceScore: Math.min(quality.confidence_cap, 42),
        reason: { dataQuality: quality, avoidWideCampaign: true },
        suggestedAction: this.suggestedAction('delay_campaign', segmentKey, { noCampaign: true })
      });
    }

    if (quality.customer_count >= 5 && quality.customer_count < 50) {
      const segmentKey = best?.segmentKey ?? 'active_customers';
      candidates.push({
        recommendationType: 'test_small_campaign',
        segmentKey,
        title: 'اختبار تسويقي صغير للمراجعة',
        summary: 'اختبر عينة صغيرة بعد المراجعة بدل حملة واسعة. لا يتم إنشاء campaign هنا.',
        priority: quality.customer_count < 20 ? 'low' : 'medium',
        impactScore: 42,
        urgencyScore: 35,
        confidenceScore: Math.min(quality.confidence_cap, best?.confidenceScore ?? 45),
        reason: { dataQuality: quality, bestAudience: best?.segmentKey ?? null },
        suggestedAction: this.suggestedAction('test_small_campaign_review', segmentKey, { maxAudience: Math.min(10, quality.customer_count) })
      });
    }

    return candidates;
  }

  private alertCandidates(): AlertCandidate[] {
    const context = this.buildAudienceContext();
    const quality = context.quality;
    const byKey = new Map(context.segments.map((item) => [item.segmentKey, item]));
    const candidates: AlertCandidate[] = [];
    const dormant = byKey.get('dormant_customers');
    const churn = byKey.get('churn_risk_customers');
    const vip = byKey.get('vip_customers');
    const dormantRatio = quality.customer_count ? quality.dormant_count / quality.customer_count : 0;
    const churnRatio = quality.customer_count && churn ? churn.customerCount / quality.customer_count : 0;
    const vipInactive = context.customers.filter((row) => row.vipScore >= 70 && this.isDormant(row));
    const highValueRisk = context.customers.filter((row) => (row.vipScore >= 70 || row.lifetimeValue >= context.highValueThreshold) && row.churnScore >= 70);

    if (dormant && dormant.customerCount > 0 && dormantRatio >= 0.25) {
      candidates.push({
        alertType: 'dormant_segment_growth',
        segmentKey: 'dormant_customers',
        severity: dormantRatio >= 0.5 && dormant.customerCount >= 10 ? 'high' : 'medium',
        title: 'نمو شريحة العملاء الخاملين',
        summary: `عدد العملاء الخاملين ${dormant.customerCount} من أصل ${quality.customer_count}.`,
        triggerRule: 'dormant_count / customer_count >= 0.25',
        triggerValue: { dormant_count: dormant.customerCount, customer_count: quality.customer_count, ratio: round(dormantRatio, 4) },
        recommendedAction: this.suggestedAction('review_reactivation_plan', 'dormant_customers')
      });
    }

    if (vipInactive.length > 0) {
      candidates.push({
        alertType: 'vip_inactive_risk',
        segmentKey: 'vip_customers',
        severity: vipInactive.some((row) => row.lifetimeValue >= context.highValueThreshold || row.vipScore >= 85) ? 'critical' : 'high',
        title: 'خطر خمول عملاء VIP',
        summary: `يوجد ${vipInactive.length} عميل VIP خامل يحتاج مراجعة احتفاظ يدوية.`,
        triggerRule: 'vip_score >= 70 AND dormant',
        triggerValue: { vipInactiveCount: vipInactive.length, examples: vipInactive.slice(0, 5).map((row) => row.customerId) },
        recommendedAction: this.suggestedAction('review_vip_retention', 'vip_customers')
      });
    }

    if (churn && churn.customerCount > 0 && churnRatio >= 0.2) {
      candidates.push({
        alertType: 'high_churn_segment',
        segmentKey: 'churn_risk_customers',
        severity: highValueRisk.length > 0 ? 'critical' : churnRatio >= 0.35 ? 'high' : 'medium',
        title: 'ارتفاع شريحة مخاطر التوقف',
        summary: `شريحة مخاطر التوقف تضم ${churn.customerCount} عميل. المراجعة مطلوبة قبل أي حملة.`,
        triggerRule: 'churn_risk_customers / customer_count >= 0.20',
        triggerValue: { churnRiskCount: churn.customerCount, customerCount: quality.customer_count, ratio: round(churnRatio, 4), highValueRiskCount: highValueRisk.length },
        recommendedAction: this.suggestedAction('review_retention_plan', 'churn_risk_customers')
      });
    }

    if (quality.customer_count < 20 || quality.data_quality_score < 45) {
      candidates.push({
        alertType: 'low_customer_data_quality',
        segmentKey: null,
        severity: 'low',
        title: 'جودة بيانات العملاء منخفضة',
        summary: LOW_DATA_WARNING,
        triggerRule: 'customer_count < 20 OR data_quality_score < 45',
        triggerValue: { ...quality },
        recommendedAction: this.suggestedAction('improve_customer_data', null)
      });
      candidates.push({
        alertType: 'low_confidence_marketing_data',
        segmentKey: null,
        severity: 'low',
        title: 'ثقة بيانات التسويق منخفضة',
        summary: 'لا تبالغ في نتائج التسويق الحالية؛ استخدمها كإرشاد فقط.',
        triggerRule: 'confidence_cap <= 45',
        triggerValue: { ...quality },
        recommendedAction: this.suggestedAction('test_small_campaign_review', null, { noWideCampaign: true })
      });
    }

    const highOpportunity = this.listMarketingOpportunities({ status: 'active', priority: 'high', limit: 1 })[0];
    if (highOpportunity && (vip?.customerCount ?? 0) > 0) {
      candidates.push({
        alertType: 'campaign_opportunity_missed',
        segmentKey: highOpportunity.segmentKey,
        severity: 'medium',
        title: 'فرصة تسويقية تحتاج مراجعة',
        summary: `فرصة نشطة عالية الأولوية: ${highOpportunity.title}.`,
        triggerRule: 'active_high_priority_opportunity_exists',
        triggerValue: { opportunityId: highOpportunity.id, opportunityType: highOpportunity.opportunityType },
        recommendedAction: this.suggestedAction('review_marketing_opportunity', highOpportunity.segmentKey)
      });
    }

    return candidates;
  }

  private decisionCandidates(): DecisionCandidate[] {
    const audiences = this.listAudienceSegments({ limit: 100 });
    const quality = this.qualityFromAudience(audiences);
    const byKey = new Map(audiences.map((item) => [item.segmentKey, item]));
    const candidates: DecisionCandidate[] = [];
    const add = (candidate: DecisionCandidate | null) => {
      if (candidate) candidates.push(candidate);
    };

    if (quality.customer_count < 20 || quality.data_quality_score < 45) {
      const risk = quality.customer_count < 5 ? 78 : 62;
      candidates.push(this.decision('improve_customer_data_first', null, {
        title: 'حسّن بيانات العملاء قبل حملة واسعة',
        problemSummary: LOW_DATA_WARNING,
        optionName: 'تحسين بيانات العملاء أولًا',
        action: 'improve_customer_data_first',
        alternatives: ['اختبار صغير جدًا للمراجعة', 'تأجيل أي حملة واسعة'],
        confidenceScore: Math.min(quality.confidence_cap, 42),
        riskScore: risk,
        impactScore: 52,
        reason: { dataQuality: quality }
      }));
      candidates.push(this.decision('delay_campaign', null, {
        title: 'تأجيل الحملة الواسعة الآن',
        problemSummary: 'جودة أو حجم البيانات لا يدعم قرار حملة حاسم.',
        optionName: 'تأجيل الحملة الواسعة',
        action: 'delay_campaign',
        alternatives: ['تحسين بيانات العملاء', 'اختبار تعلم صغير'],
        confidenceScore: Math.min(quality.confidence_cap, 40),
        riskScore: risk,
        impactScore: 45,
        reason: { dataQuality: quality, avoidWideCampaign: true }
      }));
    }

    add(this.segmentDecision('launch_reactivation_plan', byKey.get('dormant_customers') ?? null, {
      title: 'مراجعة خطة إعادة تنشيط',
      problemSummary: 'هناك عملاء خاملون يمكن مراجعة خطة آمنة لهم بدون إرسال تلقائي.',
      optionName: 'خطة إعادة تنشيط للمراجعة فقط',
      action: 'review_reactivation_plan',
      alternatives: ['تحسين بيانات العملاء أولًا', 'اختبار صغير على عينة محدودة'],
      baseImpact: 68,
      baseRisk: 42,
      reason: { dataQuality: quality }
    }));

    add(this.segmentDecision('launch_vip_offer_plan', byKey.get('vip_customers') ?? null, {
      title: 'مراجعة خطة عرض VIP',
      problemSummary: 'شريحة VIP مناسبة لمراجعة عرض يدوي آمن، دون إنشاء coupon.',
      optionName: 'عرض VIP للمراجعة فقط',
      action: 'review_vip_offer_plan',
      alternatives: ['مراجعة احتفاظ VIP', 'تأجيل العرض لحين تحسين البيانات'],
      baseImpact: 76,
      baseRisk: 35,
      reason: { dataQuality: quality }
    }));

    const best = this.bestAudience(audiences);
    if (best && best.customerCount > 0) {
      const confidence = Math.min(best.confidenceScore, quality.confidence_cap);
      candidates.push(this.decision('review_audience_before_campaign', best.segmentKey, {
        title: 'راجع الجمهور قبل أي حملة',
        problemSummary: `أفضل جمهور ظاهر الآن هو ${best.segmentName}، لكن التنفيذ ممنوع تلقائيًا.`,
        optionName: 'مراجعة جمهور الحملة يدويًا',
        action: 'review_audience_before_campaign',
        alternatives: ['اختبار صغير', 'تأجيل الحملة', 'تحسين بيانات العملاء'],
        confidenceScore: confidence,
        riskScore: quality.customer_count < 20 ? 58 : 35,
        impactScore: Math.min(80, 35 + best.customerCount * 2),
        reason: { dataQuality: quality, bestAudience: best.segmentKey }
      }));
    }

    if (quality.customer_count >= 5 && quality.customer_count < 50 && best) {
      candidates.push(this.decision('test_small_campaign', best.segmentKey, {
        title: 'اختبار صغير بدل حملة واسعة',
        problemSummary: 'حجم البيانات مناسب لاختبار محدود للمراجعة وليس حملة واسعة.',
        optionName: 'اختبار تسويقي صغير للمراجعة',
        action: 'test_small_campaign_review',
        alternatives: ['تحسين بيانات العملاء أولًا', 'تأجيل أي حملة'],
        confidenceScore: Math.min(quality.confidence_cap, best.confidenceScore, 55),
        riskScore: 40,
        impactScore: 42,
        reason: { dataQuality: quality, bestAudience: best.segmentKey, maxAudience: Math.min(10, quality.customer_count) }
      }));
    }

    return candidates.map((candidate) => {
      if (quality.customer_count < 5) {
        return {
          ...candidate,
          confidenceScore: Math.min(candidate.confidenceScore, 35),
          impactScore: Math.min(candidate.impactScore, candidate.decisionType === 'launch_vip_offer_plan' ? 65 : 50)
        };
      }
      if (quality.customer_count < 20) {
        return { ...candidate, confidenceScore: Math.min(candidate.confidenceScore, 45) };
      }
      return candidate;
    });
  }

  private segmentOpportunity(type: string, segment: MarketingAudienceSegmentRecord | null, input: {
    title: string;
    summary: string;
    baseConversionRate: number;
    valueFactor: number;
    offerType: string;
    offerName: string;
    reasonExtra?: Record<string, unknown>;
  }): OpportunityCandidate | null {
    if (!segment || segment.customerCount <= 0) return null;
    const quality = this.qualityFromAudience([segment]);
    const confidenceScore = Math.min(segment.confidenceScore, quality.confidence_cap || segment.confidenceScore);
    const priority = this.priorityFromScores(segment.estimatedValue * input.valueFactor, segment.customerCount * 4, confidenceScore, quality);
    return {
      opportunityType: type,
      segmentKey: segment.segmentKey,
      title: input.title,
      summary: input.summary,
      estimatedReach: segment.customerCount,
      estimatedValue: round(segment.estimatedValue * input.valueFactor),
      expectedConversionRate: expectedConversionRate(input.baseConversionRate, confidenceScore),
      confidenceScore,
      priority,
      reason: {
        segmentKey: segment.segmentKey,
        segmentName: segment.segmentName,
        audienceCount: segment.customerCount,
        dataQualityScore: segment.dataQualityScore,
        confidenceScore,
        noBusinessExecution: true,
        ...(input.reasonExtra ?? {})
      },
      suggestedOffer: this.suggestedOffer(input.offerType, input.offerName, {
        segmentKey: segment.segmentKey,
        reviewOnly: true,
        noCampaign: true,
        noCoupon: true,
        noWhatsapp: true
      })
    };
  }

  private segmentRecommendation(type: string, segment: MarketingAudienceSegmentRecord | null, input: {
    title: string;
    summary: string;
    action: string;
    impact: number;
    urgency: number;
  }): RecommendationCandidate | null {
    if (!segment || segment.customerCount <= 0) return null;
    const quality = this.qualityFromAudience([segment]);
    const confidenceScore = Math.min(segment.confidenceScore, quality.confidence_cap || segment.confidenceScore);
    return {
      recommendationType: type,
      segmentKey: segment.segmentKey,
      title: input.title,
      summary: input.summary,
      priority: this.priorityFromScores(input.impact, input.urgency, confidenceScore, quality),
      impactScore: round(input.impact),
      urgencyScore: round(input.urgency),
      confidenceScore,
      reason: {
        segmentKey: segment.segmentKey,
        segmentName: segment.segmentName,
        audienceCount: segment.customerCount,
        dataQualityScore: segment.dataQualityScore
      },
      suggestedAction: this.suggestedAction(input.action, segment.segmentKey)
    };
  }

  private segmentDecision(type: string, segment: MarketingAudienceSegmentRecord | null, input: {
    title: string;
    problemSummary: string;
    optionName: string;
    action: string;
    alternatives: string[];
    baseImpact: number;
    baseRisk: number;
    reason: Record<string, unknown>;
  }): DecisionCandidate | null {
    if (!segment || segment.customerCount <= 0) return null;
    return this.decision(type, segment.segmentKey, {
      title: input.title,
      problemSummary: input.problemSummary,
      optionName: input.optionName,
      action: input.action,
      alternatives: input.alternatives,
      confidenceScore: segment.confidenceScore,
      riskScore: input.baseRisk,
      impactScore: Math.min(90, input.baseImpact + Math.min(10, segment.customerCount)),
      reason: { ...input.reason, segmentKey: segment.segmentKey, audienceCount: segment.customerCount }
    });
  }

  private decision(decisionType: string, segmentKey: string | null, input: {
    title: string;
    problemSummary: string;
    optionName: string;
    action: string;
    alternatives: string[];
    confidenceScore: number;
    riskScore: number;
    impactScore: number;
    reason: Record<string, unknown>;
  }): DecisionCandidate {
    return {
      decisionType,
      segmentKey,
      title: input.title,
      problemSummary: input.problemSummary,
      recommendedOption: {
        optionName: input.optionName,
        action: input.action,
        reason: input.reason,
        requiresManualReview: true,
        autoExecution: false,
        autoCampaign: false,
        autoCoupon: false,
        autoWhatsapp: false,
        autoSales: false,
        autoCustomerMutation: false,
        autoBalanceChange: false
      },
      alternatives: input.alternatives.map((optionName, index) => ({
        optionName,
        rank: index + 2,
        autoExecution: false
      })),
      confidenceScore: round(clamp(input.confidenceScore)),
      riskScore: round(clamp(input.riskScore)),
      impactScore: round(clamp(input.impactScore))
    };
  }

  private suggestedOffer(offerType: string, offerName: string, extra: Record<string, unknown> = {}) {
    return {
      offerType,
      offerName,
      description: offerName,
      reviewOnly: true,
      createsCampaign: false,
      createsCoupon: false,
      sendsWhatsapp: false,
      modifiesCustomers: false,
      modifiesBalances: false,
      executesSales: false,
      noBusinessExecution: true,
      ...extra
    };
  }

  private suggestedAction(action: string, segmentKey: string | null, extra: Record<string, unknown> = {}) {
    return {
      action,
      segmentKey,
      requiresManualReview: true,
      createsCampaign: false,
      createsCoupon: false,
      sendsWhatsapp: false,
      modifiesCustomers: false,
      modifiesBalances: false,
      executesSales: false,
      noBusinessExecution: true,
      ...extra
    };
  }

  private calculateDataQuality(customers: CustomerSignal[]): MarketingDataQualitySummary {
    const customerCount = customers.length;
    const customersWithSales = customers.filter((row) => row.invoicesCount > 0).length;
    const active30d = customers.filter((row) => row.sales30d > 0 || (row.daysSinceLastPurchase !== null && row.daysSinceLastPurchase <= 30)).length;
    const active90d = customers.filter((row) => this.isActive90d(row)).length;
    const dormantCount = customers.filter((row) => this.isDormant(row)).length;
    const vipCount = customers.filter((row) => row.vipScore >= 70).length;
    const averageConfidence = round(average(customers.map((row) => this.customerSignalConfidence(row))));
    const withSalesRatio = customerCount ? customersWithSales / customerCount : 0;
    const active90Ratio = customerCount ? active90d / customerCount : 0;
    let dataQualityScore = customerCount === 0
      ? 0
      : 18 + Math.min(32, Math.sqrt(customerCount) * 7) + withSalesRatio * 26 + active90Ratio * 10 + averageConfidence * 0.18;
    if (customerCount < 5) dataQualityScore = Math.min(dataQualityScore, 35);
    else if (customerCount < 20) dataQualityScore = Math.min(dataQualityScore, 50);
    const confidenceCap = customerCount < 5 ? 35 : customerCount < 20 ? 45 : 100;
    const warnings: string[] = [];
    if (customerCount < 20) warnings.push(LOW_DATA_WARNING);
    if (customerCount < 5) warnings.push('لا يتم إنشاء قرارات تسويقية عالية الثقة مع أقل من 5 عملاء.');
    if (customersWithSales === 0) warnings.push('لا توجد مبيعات مرتبطة بالعملاء، لذلك فرص التسويق منخفضة الثقة.');
    return {
      customer_count: customerCount,
      customers_with_sales: customersWithSales,
      active_30d: active30d,
      active_90d: active90d,
      dormant_count: dormantCount,
      vip_count: vipCount,
      average_confidence: Math.min(averageConfidence, confidenceCap),
      data_quality_score: round(clamp(dataQualityScore)),
      confidence_cap: confidenceCap,
      warnings
    };
  }

  private customerSignalConfidence(row: CustomerSignal) {
    let score = 15;
    if (row.invoicesCount > 0) score += 22;
    if (row.invoicesCount >= 3) score += 15;
    if (row.lastPurchaseAt) score += 12;
    if (row.sales90d > 0) score += 10;
    if (row.lifetimeValue > 0) score += 10;
    if (row.vipScore > 0 || row.loyaltyScore > 0 || row.churnScore > 0) score += 15;
    return clamp(score);
  }

  private segmentConfidence(customerCount: number, quality: MarketingDataQualitySummary) {
    if (customerCount <= 0) return Math.min(20, quality.confidence_cap);
    const segmentSizeSignal = Math.min(12, Math.sqrt(customerCount) * 3);
    const score = quality.average_confidence * 0.52 + quality.data_quality_score * 0.36 + segmentSizeSignal;
    return round(Math.min(clamp(score), quality.confidence_cap));
  }

  private priorityFromScores(impact: number, urgency: number, confidence: number, quality: MarketingDataQualitySummary): MarketingPriority {
    if (quality.customer_count < 5) return impact >= 70 && confidence >= 30 ? 'medium' : 'low';
    if (confidence < 30) return 'low';
    if (quality.customer_count < 20 && (impact >= 70 || urgency >= 70)) return 'medium';
    if (impact >= 85 || urgency >= 85) return 'high';
    if (impact >= 55 || urgency >= 55) return 'medium';
    return 'low';
  }

  private bestAudience(audiences: MarketingAudienceSegmentRecord[]) {
    const candidates = audiences
      .filter((item) => item.customerCount > 0 && item.segmentKey !== 'low_value_customers')
      .sort((a, b) => {
        const aScore = a.confidenceScore * 1.5 + Math.min(100, a.estimatedValue / 100) + a.customerCount;
        const bScore = b.confidenceScore * 1.5 + Math.min(100, b.estimatedValue / 100) + b.customerCount;
        return bScore - aScore;
      });
    return candidates[0] ?? null;
  }

  private qualityFromAudience(audiences: MarketingAudienceSegmentRecord[]): MarketingDataQualitySummary {
    for (const segment of audiences) {
      const summary = segment.summary;
      if (typeof summary.customer_count === 'number' || typeof summary.customer_count === 'string') {
        return {
          customer_count: safeNumber(summary.customer_count),
          customers_with_sales: safeNumber(summary.customers_with_sales),
          active_30d: safeNumber(summary.active_30d),
          active_90d: safeNumber(summary.active_90d),
          dormant_count: safeNumber(summary.dormant_count),
          vip_count: safeNumber(summary.vip_count),
          average_confidence: safeNumber(summary.average_confidence),
          data_quality_score: safeNumber(summary.data_quality_score),
          confidence_cap: safeNumber(summary.confidence_cap, 100),
          warnings: Array.isArray(summary.warnings) ? summary.warnings.map((item) => String(item)) : []
        };
      }
    }
    return this.calculateDataQuality(this.readCustomerSignals());
  }

  private readCustomerSignals(): CustomerSignal[] {
    if (!this.tableExists('customer_memory')) return [];
    try {
      const rows = db.prepare(`
        SELECT cm.customer_id as customerId, cm.customer_name as customerName,
               c.created_at as createdAt,
               cm.total_sales as totalSales, cm.invoices_count as invoicesCount,
               cm.avg_invoice_value as avgInvoiceValue, cm.last_purchase_at as lastPurchaseAt,
               cm.days_since_last_purchase as daysSinceLastPurchase,
               cm.sales_30d as sales30d, cm.sales_90d as sales90d,
               cm.lifetime_value as lifetimeValue, cm.loyalty_score as loyaltyScore,
               cm.vip_score as vipScore, cm.churn_score as churnScore,
               cm.growth_score as growthScore, cm.risk_score as riskScore
        FROM customer_memory cm
        LEFT JOIN customers c ON c.id = cm.customer_id
        ORDER BY cm.updated_at DESC
      `).all() as Row[];
      return rows.map((row) => ({
        customerId: String(row.customerId),
        customerName: String(row.customerName ?? row.customerId),
        createdAt: row.createdAt === null || row.createdAt === undefined ? null : String(row.createdAt),
        totalSales: safeNumber(row.totalSales),
        invoicesCount: safeNumber(row.invoicesCount),
        avgInvoiceValue: safeNumber(row.avgInvoiceValue),
        lastPurchaseAt: row.lastPurchaseAt === null || row.lastPurchaseAt === undefined ? null : String(row.lastPurchaseAt),
        daysSinceLastPurchase: nullableNumber(row.daysSinceLastPurchase),
        sales30d: safeNumber(row.sales30d),
        sales90d: safeNumber(row.sales90d),
        lifetimeValue: safeNumber(row.lifetimeValue),
        loyaltyScore: safeNumber(row.loyaltyScore),
        vipScore: safeNumber(row.vipScore),
        churnScore: safeNumber(row.churnScore),
        growthScore: safeNumber(row.growthScore),
        riskScore: safeNumber(row.riskScore)
      }));
    } catch {
      return [];
    }
  }

  private readMarketingBusinessSignals() {
    if (!this.tableExists('business_recommendations')) {
      return { activeMarketingRecommendations: 0, campaignOpportunities: 0, couponOpportunities: 0, estimatedValueTotal: 0 };
    }
    return {
      activeMarketingRecommendations: this.scalar(`SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND module = 'marketing'`),
      campaignOpportunities: this.scalar(`SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type = 'campaign_opportunity'`),
      couponOpportunities: this.scalar(`SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type = 'coupon_opportunity'`),
      estimatedValueTotal: this.scalar(`SELECT COALESCE(SUM(estimated_value), 0) as value FROM business_recommendations WHERE status = 'active' AND module = 'marketing'`)
    };
  }

  private isDormant(row: CustomerSignal) {
    if (row.daysSinceLastPurchase === null) return row.invoicesCount === 0;
    return row.daysSinceLastPurchase >= 90;
  }

  private isActive90d(row: CustomerSignal) {
    return row.sales90d > 0 || (row.daysSinceLastPurchase !== null && row.daysSinceLastPurchase <= 90);
  }

  private ensureCustomerIntelligenceBaseline() {
    if (!this.customerIntelligenceService || !this.tableExists('customer_memory') || !this.tableExists('customers')) return;
    if (this.countRows('customer_memory') > 0) return;
    try {
      this.customerIntelligenceService.rebuildCustomerIntelligence();
    } catch (error) {
      this.recordEvent('marketing_intelligence.customer_baseline_skipped', { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private ensureAudienceRows() {
    if (!this.tableExists('marketing_audience_memory')) return;
    if (this.countRows('marketing_audience_memory') === 0) this.rebuildAudienceMemory();
  }

  private upsertAudienceSegment(segment: MarketingAudienceSegmentRecord, now: string) {
    const existing = db.prepare(`SELECT id FROM marketing_audience_memory WHERE segment_key = ? LIMIT 1`).get(segment.segmentKey) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    db.prepare(`
      INSERT INTO marketing_audience_memory (
        id, segment_key, segment_name, customer_count, estimated_value, avg_customer_value,
        churn_risk_avg, vip_score_avg, loyalty_score_avg, data_quality_score, confidence_score,
        summary_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(segment_key) DO UPDATE SET
        segment_name = excluded.segment_name,
        customer_count = excluded.customer_count,
        estimated_value = excluded.estimated_value,
        avg_customer_value = excluded.avg_customer_value,
        churn_risk_avg = excluded.churn_risk_avg,
        vip_score_avg = excluded.vip_score_avg,
        loyalty_score_avg = excluded.loyalty_score_avg,
        data_quality_score = excluded.data_quality_score,
        confidence_score = excluded.confidence_score,
        summary_json = excluded.summary_json,
        updated_at = excluded.updated_at
    `).run(
      id,
      segment.segmentKey,
      segment.segmentName,
      segment.customerCount,
      segment.estimatedValue,
      segment.avgCustomerValue,
      segment.churnRiskAvg,
      segment.vipScoreAvg,
      segment.loyaltyScoreAvg,
      segment.dataQualityScore,
      segment.confidenceScore,
      JSON.stringify(segment.summary),
      now
    );
  }

  private upsertOpportunity(candidate: OpportunityCandidate, now: string): MarketingOpportunityRecord {
    const existing = db.prepare(`
      SELECT id FROM marketing_opportunities
      WHERE opportunity_type = ? AND segment_key = ? AND status = 'active'
      LIMIT 1
    `).get(candidate.opportunityType, candidate.segmentKey) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE marketing_opportunities
        SET title = ?, summary = ?, estimated_reach = ?, estimated_value = ?,
            expected_conversion_rate = ?, confidence_score = ?, priority = ?,
            reason_json = ?, suggested_offer_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.summary, candidate.estimatedReach, candidate.estimatedValue, candidate.expectedConversionRate, candidate.confidenceScore, candidate.priority, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedOffer), now, id);
    } else {
      db.prepare(`
        INSERT INTO marketing_opportunities (
          id, opportunity_type, segment_key, title, summary, estimated_reach, estimated_value,
          expected_conversion_rate, confidence_score, priority, reason_json, suggested_offer_json,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.opportunityType, candidate.segmentKey, candidate.title, candidate.summary, candidate.estimatedReach, candidate.estimatedValue, candidate.expectedConversionRate, candidate.confidenceScore, candidate.priority, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedOffer), now, now);
      this.recordEvent('marketing_intelligence.opportunity_created', { opportunityId: id, opportunityType: candidate.opportunityType, segmentKey: candidate.segmentKey });
    }
    const record = this.findOpportunityByPrefix(id);
    if (!record) throw new Error(`Marketing opportunity could not be saved: ${id}`);
    return record;
  }

  private upsertRecommendation(candidate: RecommendationCandidate, now: string): MarketingRecommendationRecord {
    const existing = db.prepare(`
      SELECT id FROM marketing_recommendations
      WHERE recommendation_type = ? AND segment_key = ? AND status = 'active'
      LIMIT 1
    `).get(candidate.recommendationType, candidate.segmentKey) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE marketing_recommendations
        SET title = ?, summary = ?, priority = ?, impact_score = ?, urgency_score = ?,
            confidence_score = ?, reason_json = ?, suggested_action_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.summary, candidate.priority, candidate.impactScore, candidate.urgencyScore, candidate.confidenceScore, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedAction), now, id);
    } else {
      db.prepare(`
        INSERT INTO marketing_recommendations (
          id, recommendation_type, segment_key, title, summary, priority,
          impact_score, urgency_score, confidence_score, reason_json, suggested_action_json,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.recommendationType, candidate.segmentKey, candidate.title, candidate.summary, candidate.priority, candidate.impactScore, candidate.urgencyScore, candidate.confidenceScore, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedAction), now, now);
      this.recordEvent('marketing_intelligence.recommendation_created', { recommendationId: id, recommendationType: candidate.recommendationType, segmentKey: candidate.segmentKey });
    }
    const record = this.findRecommendationByPrefix(id);
    if (!record) throw new Error(`Marketing recommendation could not be saved: ${id}`);
    return record;
  }

  private upsertAlert(candidate: AlertCandidate, now: string): MarketingAlertRecord {
    const existing = db.prepare(`
      SELECT id FROM marketing_alerts
      WHERE alert_type = ? AND COALESCE(segment_key, '') = COALESCE(?, '') AND status = 'active'
      LIMIT 1
    `).get(candidate.alertType, candidate.segmentKey) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE marketing_alerts
        SET severity = ?, title = ?, summary = ?, trigger_rule = ?, trigger_value_json = ?,
            recommended_action_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.severity, candidate.title, candidate.summary, candidate.triggerRule, JSON.stringify(candidate.triggerValue), JSON.stringify(candidate.recommendedAction), now, id);
    } else {
      db.prepare(`
        INSERT INTO marketing_alerts (
          id, alert_type, segment_key, severity, title, summary, trigger_rule,
          trigger_value_json, recommended_action_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.alertType, candidate.segmentKey, candidate.severity, candidate.title, candidate.summary, candidate.triggerRule, JSON.stringify(candidate.triggerValue), JSON.stringify(candidate.recommendedAction), now, now);
      this.recordEvent('marketing_intelligence.alert_created', { alertId: id, alertType: candidate.alertType, segmentKey: candidate.segmentKey });
    }
    const record = this.findAlertByPrefix(id);
    if (!record) throw new Error(`Marketing alert could not be saved: ${id}`);
    return record;
  }

  private upsertDecision(candidate: DecisionCandidate, now: string): MarketingDecisionRecord {
    const existing = db.prepare(`
      SELECT id FROM marketing_decisions
      WHERE decision_type = ? AND COALESCE(segment_key, '') = COALESCE(?, '') AND status = 'recommended'
      LIMIT 1
    `).get(candidate.decisionType, candidate.segmentKey) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE marketing_decisions
        SET title = ?, problem_summary = ?, recommended_option_json = ?, alternatives_json = ?,
            confidence_score = ?, risk_score = ?, impact_score = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.problemSummary, JSON.stringify(candidate.recommendedOption), JSON.stringify(candidate.alternatives), candidate.confidenceScore, candidate.riskScore, candidate.impactScore, now, id);
    } else {
      db.prepare(`
        INSERT INTO marketing_decisions (
          id, decision_type, segment_key, title, problem_summary, recommended_option_json,
          alternatives_json, confidence_score, risk_score, impact_score, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recommended', ?, ?)
      `).run(id, candidate.decisionType, candidate.segmentKey, candidate.title, candidate.problemSummary, JSON.stringify(candidate.recommendedOption), JSON.stringify(candidate.alternatives), candidate.confidenceScore, candidate.riskScore, candidate.impactScore, now, now);
      this.recordEvent('marketing_intelligence.decision_created', { decisionId: id, decisionType: candidate.decisionType, segmentKey: candidate.segmentKey });
    }
    const record = this.findDecisionByPrefix(id);
    if (!record) throw new Error(`Marketing decision could not be saved: ${id}`);
    return record;
  }

  private expireUntouched(tableName: string, activeStatus: string, touchedIds: string[], now: string) {
    if (!this.tableExists(tableName)) return;
    if (touchedIds.length === 0) {
      db.prepare(`UPDATE ${tableName} SET status = 'expired', updated_at = ? WHERE status = ?`).run(now, activeStatus);
      return;
    }
    const placeholders = touchedIds.map(() => '?').join(', ');
    db.prepare(`UPDATE ${tableName} SET status = 'expired', updated_at = ? WHERE status = ? AND id NOT IN (${placeholders})`).run(now, activeStatus, ...touchedIds);
  }

  private findOpportunityByPrefix(prefix: string): MarketingOpportunityRecord | null {
    if (!this.tableExists('marketing_opportunities')) return null;
    const rows = db.prepare(`
      SELECT ${this.opportunityColumns()}
      FROM marketing_opportunities
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Marketing opportunity id prefix is ambiguous');
    return this.mapOpportunity(rows[0]);
  }

  private findRecommendationByPrefix(prefix: string): MarketingRecommendationRecord | null {
    if (!this.tableExists('marketing_recommendations')) return null;
    const rows = db.prepare(`
      SELECT ${this.recommendationColumns()}
      FROM marketing_recommendations
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Marketing recommendation id prefix is ambiguous');
    return this.mapRecommendation(rows[0]);
  }

  private findAlertByPrefix(prefix: string): MarketingAlertRecord | null {
    if (!this.tableExists('marketing_alerts')) return null;
    const rows = db.prepare(`
      SELECT ${this.alertColumns()}
      FROM marketing_alerts
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Marketing alert id prefix is ambiguous');
    return this.mapAlert(rows[0]);
  }

  private findDecisionByPrefix(prefix: string): MarketingDecisionRecord | null {
    if (!this.tableExists('marketing_decisions')) return null;
    const rows = db.prepare(`
      SELECT ${this.decisionColumns()}
      FROM marketing_decisions
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Marketing decision id prefix is ambiguous');
    return this.mapDecision(rows[0]);
  }

  private mapAudience(row: Row): MarketingAudienceSegmentRecord {
    return {
      id: String(row.id),
      segmentKey: String(row.segmentKey),
      segmentName: String(row.segmentName),
      customerCount: safeNumber(row.customerCount),
      estimatedValue: safeNumber(row.estimatedValue),
      avgCustomerValue: safeNumber(row.avgCustomerValue),
      churnRiskAvg: safeNumber(row.churnRiskAvg),
      vipScoreAvg: safeNumber(row.vipScoreAvg),
      loyaltyScoreAvg: safeNumber(row.loyaltyScoreAvg),
      dataQualityScore: safeNumber(row.dataQualityScore),
      confidenceScore: safeNumber(row.confidenceScore),
      summary: parseRecord(row.summaryJson),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapOpportunity(row: Row): MarketingOpportunityRecord {
    return {
      id: String(row.id),
      opportunityType: String(row.opportunityType),
      segmentKey: String(row.segmentKey),
      title: String(row.title),
      summary: String(row.summary),
      estimatedReach: safeNumber(row.estimatedReach),
      estimatedValue: safeNumber(row.estimatedValue),
      expectedConversionRate: safeNumber(row.expectedConversionRate),
      confidenceScore: safeNumber(row.confidenceScore),
      priority: String(row.priority || 'low') as MarketingPriority,
      reason: parseRecord(row.reasonJson),
      suggestedOffer: parseRecord(row.suggestedOfferJson),
      status: String(row.status || 'active') as MarketingOpportunityStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapRecommendation(row: Row): MarketingRecommendationRecord {
    return {
      id: String(row.id),
      recommendationType: String(row.recommendationType),
      segmentKey: String(row.segmentKey),
      title: String(row.title),
      summary: String(row.summary),
      priority: String(row.priority || 'low') as MarketingPriority,
      impactScore: safeNumber(row.impactScore),
      urgencyScore: safeNumber(row.urgencyScore),
      confidenceScore: safeNumber(row.confidenceScore),
      reason: parseRecord(row.reasonJson),
      suggestedAction: parseRecord(row.suggestedActionJson),
      status: String(row.status || 'active') as MarketingRecommendationStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapAlert(row: Row): MarketingAlertRecord {
    return {
      id: String(row.id),
      alertType: String(row.alertType),
      segmentKey: row.segmentKey === null || row.segmentKey === undefined ? null : String(row.segmentKey),
      severity: String(row.severity || 'low') as MarketingPriority,
      title: String(row.title),
      summary: String(row.summary),
      triggerRule: String(row.triggerRule),
      triggerValue: parseRecord(row.triggerValueJson),
      recommendedAction: parseRecord(row.recommendedActionJson),
      status: String(row.status || 'active') as MarketingAlertStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapDecision(row: Row): MarketingDecisionRecord {
    return {
      id: String(row.id),
      decisionType: String(row.decisionType),
      segmentKey: row.segmentKey === null || row.segmentKey === undefined ? null : String(row.segmentKey),
      title: String(row.title),
      problemSummary: String(row.problemSummary),
      recommendedOption: parseRecord(row.recommendedOptionJson),
      alternatives: parseRecordArray(row.alternativesJson),
      confidenceScore: safeNumber(row.confidenceScore),
      riskScore: safeNumber(row.riskScore),
      impactScore: safeNumber(row.impactScore),
      status: String(row.status || 'recommended') as MarketingDecisionStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private opportunityColumns() {
    return `
      id, opportunity_type as opportunityType, segment_key as segmentKey, title, summary,
      estimated_reach as estimatedReach, estimated_value as estimatedValue,
      expected_conversion_rate as expectedConversionRate, confidence_score as confidenceScore,
      priority, reason_json as reasonJson, suggested_offer_json as suggestedOfferJson,
      status, created_at as createdAt, updated_at as updatedAt
    `;
  }

  private recommendationColumns() {
    return `
      id, recommendation_type as recommendationType, segment_key as segmentKey, title, summary,
      priority, impact_score as impactScore, urgency_score as urgencyScore,
      confidence_score as confidenceScore, reason_json as reasonJson,
      suggested_action_json as suggestedActionJson, status, created_at as createdAt, updated_at as updatedAt
    `;
  }

  private alertColumns() {
    return `
      id, alert_type as alertType, segment_key as segmentKey, severity, title, summary,
      trigger_rule as triggerRule, trigger_value_json as triggerValueJson,
      recommended_action_json as recommendedActionJson, status, created_at as createdAt, updated_at as updatedAt
    `;
  }

  private decisionColumns() {
    return `
      id, decision_type as decisionType, segment_key as segmentKey, title,
      problem_summary as problemSummary, recommended_option_json as recommendedOptionJson,
      alternatives_json as alternativesJson, confidence_score as confidenceScore,
      risk_score as riskScore, impact_score as impactScore, status, created_at as createdAt, updated_at as updatedAt
    `;
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('marketing_intelligence_events')) return;
    db.prepare(`
      INSERT INTO marketing_intelligence_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('marketing_intelligence_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO marketing_intelligence_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'marketing.intelligence',
      aggregateType: 'marketing_intelligence',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private countRows(tableName: string) {
    if (!this.tableExists(tableName)) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ${tableName}`);
  }

  private countWhere(tableName: string, where: string) {
    if (!this.tableExists(tableName)) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ${tableName} WHERE ${where}`);
  }

  private scalar(sql: string, fallback = 0) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      const value = Number(row?.value ?? fallback);
      return Number.isFinite(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private stringValue(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      return row?.value === null || row?.value === undefined ? null : String(row.value);
    } catch {
      return null;
    }
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }
}

export function formatMarketingAudienceForArabic(segment: MarketingAudienceSegmentRecord) {
  return `${segment.segmentName} | عملاء ${round(segment.customerCount, 0)} | قيمة ${round(segment.estimatedValue)} | ثقة ${round(segment.confidenceScore)} | جودة ${round(segment.dataQualityScore)}`;
}

export function formatMarketingOpportunityForArabic(opportunity: MarketingOpportunityRecord) {
  return `${opportunity.id.slice(0, 8)} | ${opportunity.opportunityType} | ${opportunity.priority} | ${opportunity.title} | reach ${round(opportunity.estimatedReach, 0)} | confidence ${round(opportunity.confidenceScore)}`;
}

export function formatMarketingDecisionForArabic(decision: MarketingDecisionRecord) {
  const option = String(decision.recommendedOption.optionName ?? decision.recommendedOption.action ?? 'مراجعة يدوية');
  return `${decision.id.slice(0, 8)} | ${decision.decisionType} | ${decision.title} | الخيار: ${option} | ثقة ${round(decision.confidenceScore)}`;
}
