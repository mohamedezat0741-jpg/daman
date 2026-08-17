import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from '../assistant/assistant-planning.service.js';

export type CustomerPriority = 'critical' | 'high' | 'medium' | 'low';
export type CustomerRecommendationStatus = 'active' | 'dismissed' | 'converted_to_plan' | 'expired';
export type CustomerAlertStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';
export type CustomerDecisionStatus = 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface CustomerMemoryRecord {
  customerId: string;
  customerName: string;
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
  updatedAt: string;
}

export interface CustomerForecastRecord {
  customerId: string;
  purchaseProbability: number;
  churnProbability: number;
  reactivationProbability: number;
  expectedValueNext30d: number;
  forecastConfidence: number;
  forecastReason: string;
  updatedAt: string;
}

export interface CustomerRecommendationRecord {
  id: string;
  customerId: string;
  recommendationType: string;
  title: string;
  summary: string;
  priority: CustomerPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  status: CustomerRecommendationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerAlertRecord {
  id: string;
  customerId: string;
  alertType: string;
  severity: CustomerPriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: CustomerAlertStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerDecisionRecord {
  id: string;
  customerId: string;
  decisionType: string;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  status: CustomerDecisionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerSummary {
  updatedAt: string | null;
  customerCount: number;
  topCustomer: CustomerMemoryRecord | null;
  vipCustomersCount: number;
  churnRiskCount: number;
  reactivationCandidateCount: number;
  activeRecommendationsCount: number;
  activeAlertsCount: number;
  recommendedDecisionsCount: number;
  topDecisions: CustomerDecisionRecord[];
  safetyNote: string;
}

export interface CustomerRebuildResult {
  memoryRows: number;
  forecastRows: number;
  recommendationRows: number;
  alertRows: number;
  decisionRows: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

export interface CustomerListFilters {
  status?: string | null;
  type?: string | null;
  priority?: string | null;
  customerId?: string | null;
  limit?: number;
  offset?: number;
}

type Row = Record<string, unknown>;

type CustomerSource = {
  id: string;
  name: string;
  createdAt: string | null;
  customerType: string | null;
  loyaltyPoints: number;
};

type CustomerMetrics = Omit<CustomerMemoryRecord, 'loyaltyScore' | 'vipScore' | 'churnScore' | 'growthScore' | 'riskScore' | 'updatedAt'> & {
  previous90dSales: number;
  customerType: string | null;
};

type RecommendationCandidate = {
  customerId: string;
  recommendationType: string;
  title: string;
  summary: string;
  priority: CustomerPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
};

type AlertCandidate = {
  customerId: string;
  alertType: string;
  severity: CustomerPriority;
  title: string;
  summary: string;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
};

type DecisionCandidate = {
  customerId: string;
  decisionType: string;
  title: string;
  problemSummary: string;
  recommendedOption: Record<string, unknown>;
  alternatives: Array<Record<string, unknown>>;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
};

const SAFETY_NOTE = 'قراءة ذكاء عملاء فقط. لا يتم إرسال WhatsApp أو إنشاء حملة أو تعديل أرصدة أو إنشاء مبيعات تلقائيًا.';

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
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

function nowMinusDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

function daysBetweenNow(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const diff = Date.now() - date.getTime();
  return Math.max(0, Math.floor(diff / 86400000));
}

function priorityFromScores(urgency: number, impact: number): CustomerPriority {
  if (urgency >= 90 || impact >= 90) return 'critical';
  if (urgency >= 75 || impact >= 75) return 'high';
  if (urgency >= 45 || impact >= 45) return 'medium';
  return 'low';
}

export class CustomerIntelligenceService {
  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly assistantPlanningService: AssistantPlanningService
  ) {}

  rebuildCustomerIntelligence(): CustomerRebuildResult {
    this.recordEvent('customer_intelligence.rebuild_started', { scope: 'all' });
    this.emitRuntimeEvent('customer_intelligence.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const memoryRows = this.rebuildCustomerMemory();
        const forecastRows = this.rebuildCustomerForecasts();
        const recommendationRows = this.rebuildCustomerRecommendations();
        const alertRows = this.rebuildCustomerAlerts();
        const decisionRows = this.rebuildCustomerDecisions();
        const summary = this.getCustomerSummary();
        const snapshot = this.recordSnapshot('all', {
          memoryRows,
          forecastRows,
          recommendationRows,
          alertRows,
          decisionRows,
          customerCount: summary.customerCount,
          vipCustomersCount: summary.vipCustomersCount,
          churnRiskCount: summary.churnRiskCount,
          activeAlertsCount: summary.activeAlertsCount,
          activeRecommendationsCount: summary.activeRecommendationsCount,
          recommendedDecisionsCount: summary.recommendedDecisionsCount
        });
        return {
          memoryRows,
          forecastRows,
          recommendationRows,
          alertRows,
          decisionRows,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.recordEvent('customer_intelligence.rebuild_completed', result);
      this.emitRuntimeEvent('customer_intelligence.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      const payload = { scope: 'all', error: error instanceof Error ? error.message : String(error) };
      this.recordEvent('customer_intelligence.rebuild_failed', payload);
      this.emitRuntimeEvent('customer_intelligence.rebuild_failed', 'warning', payload);
      throw error;
    }
  }

  rebuildCustomerMemory(): number {
    if (!this.tableExists('customers') || !this.tableExists('customer_memory')) return 0;
    const now = new Date().toISOString();
    const customers = this.readCustomers();
    const rawMetrics = customers.map((customer) => this.buildCustomerMetrics(customer));
    const maxLifetimeValue = Math.max(1, ...rawMetrics.map((row) => row.lifetimeValue));
    const maxAverageInvoice = Math.max(1, ...rawMetrics.map((row) => row.avgInvoiceValue));
    const maxInvoices = Math.max(1, ...rawMetrics.map((row) => row.invoicesCount));

    for (const raw of rawMetrics) {
      const loyaltyScore = this.calculateLoyaltyScore(raw, maxInvoices);
      const vipScore = this.calculateVipScore(raw, maxLifetimeValue, maxAverageInvoice);
      const churnScore = this.calculateChurnScore(raw);
      const growthScore = this.calculateGrowthScore(raw);
      const riskScore = this.calculateRiskScore(churnScore, growthScore, vipScore);
      db.prepare(`
        INSERT INTO customer_memory (
          customer_id, customer_name, total_sales, invoices_count, avg_invoice_value,
          last_purchase_at, days_since_last_purchase, sales_30d, sales_90d, lifetime_value,
          loyalty_score, vip_score, churn_score, growth_score, risk_score, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(customer_id) DO UPDATE SET
          customer_name = excluded.customer_name,
          total_sales = excluded.total_sales,
          invoices_count = excluded.invoices_count,
          avg_invoice_value = excluded.avg_invoice_value,
          last_purchase_at = excluded.last_purchase_at,
          days_since_last_purchase = excluded.days_since_last_purchase,
          sales_30d = excluded.sales_30d,
          sales_90d = excluded.sales_90d,
          lifetime_value = excluded.lifetime_value,
          loyalty_score = excluded.loyalty_score,
          vip_score = excluded.vip_score,
          churn_score = excluded.churn_score,
          growth_score = excluded.growth_score,
          risk_score = excluded.risk_score,
          updated_at = excluded.updated_at
      `).run(
        raw.customerId,
        raw.customerName,
        raw.totalSales,
        raw.invoicesCount,
        raw.avgInvoiceValue,
        raw.lastPurchaseAt,
        raw.daysSinceLastPurchase,
        raw.sales30d,
        raw.sales90d,
        raw.lifetimeValue,
        loyaltyScore,
        vipScore,
        churnScore,
        growthScore,
        riskScore,
        now
      );
    }
    this.recordEvent('customer_intelligence.memory_rebuilt', { count: rawMetrics.length });
    return rawMetrics.length;
  }

  rebuildCustomerForecasts(): number {
    if (!this.tableExists('customer_memory') || !this.tableExists('customer_forecasts')) return 0;
    const now = new Date().toISOString();
    const rows = this.listCustomerMemory({ limit: 1000 });
    for (const customer of rows) {
      const churnProbability = round(clamp(customer.churnScore) / 100, 4);
      const purchaseProbability = this.purchaseProbability(customer);
      const reactivationProbability = this.reactivationProbability(customer, churnProbability);
      const expectedValueNext30d = round(purchaseProbability * Math.max(customer.avgInvoiceValue, customer.sales30d));
      const forecastConfidence = this.forecastConfidence(customer);
      const forecastReason = [
        `invoices=${customer.invoicesCount}`,
        `daysSinceLastPurchase=${customer.daysSinceLastPurchase ?? 'unknown'}`,
        `sales30d=${round(customer.sales30d)}`,
        `sales90d=${round(customer.sales90d)}`,
        `vip=${round(customer.vipScore)}`,
        `churn=${round(churnProbability * 100)}%`
      ].join(' | ');
      db.prepare(`
        INSERT INTO customer_forecasts (
          customer_id, purchase_probability, churn_probability, reactivation_probability,
          expected_value_next_30d, forecast_confidence, forecast_reason, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(customer_id) DO UPDATE SET
          purchase_probability = excluded.purchase_probability,
          churn_probability = excluded.churn_probability,
          reactivation_probability = excluded.reactivation_probability,
          expected_value_next_30d = excluded.expected_value_next_30d,
          forecast_confidence = excluded.forecast_confidence,
          forecast_reason = excluded.forecast_reason,
          updated_at = excluded.updated_at
      `).run(
        customer.customerId,
        purchaseProbability,
        churnProbability,
        reactivationProbability,
        expectedValueNext30d,
        forecastConfidence,
        forecastReason,
        now
      );
    }
    this.recordEvent('customer_intelligence.forecasts_rebuilt', { count: rows.length });
    return rows.length;
  }

  rebuildCustomerRecommendations(): number {
    if (!this.tableExists('customer_memory') || !this.tableExists('customer_recommendations')) return 0;
    const now = new Date().toISOString();
    const candidates = this.recommendationCandidates();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertRecommendation(candidate, now).id);
    this.expireUntouched('customer_recommendations', 'active', touched, now);
    this.recordEvent('customer_intelligence.recommendations_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildCustomerAlerts(): number {
    if (!this.tableExists('customer_memory') || !this.tableExists('customer_alerts')) return 0;
    const now = new Date().toISOString();
    const candidates = this.alertCandidates();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertAlert(candidate, now).id);
    this.expireUntouched('customer_alerts', 'active', touched, now);
    this.recordEvent('customer_intelligence.alerts_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  rebuildCustomerDecisions(): number {
    if (!this.tableExists('customer_decisions')) return 0;
    const now = new Date().toISOString();
    const candidates = this.decisionCandidates();
    const touched: string[] = [];
    for (const candidate of candidates) touched.push(this.upsertDecision(candidate, now).id);
    this.expireUntouched('customer_decisions', 'recommended', touched, now);
    this.recordEvent('customer_intelligence.decisions_rebuilt', { count: candidates.length });
    return candidates.length;
  }

  getCustomerSummary(): CustomerSummary {
    return {
      updatedAt: this.stringValue(`SELECT MAX(updated_at) as value FROM customer_memory`),
      customerCount: this.countRows('customer_memory'),
      topCustomer: this.listTopCustomers(1)[0] ?? null,
      vipCustomersCount: this.countWhere('customer_memory', 'vip_score >= 70'),
      churnRiskCount: this.countWhere('customer_forecasts', 'churn_probability >= 0.7'),
      reactivationCandidateCount: this.countWhere('customer_forecasts', 'reactivation_probability >= 0.6'),
      activeRecommendationsCount: this.countWhere('customer_recommendations', `status = 'active'`),
      activeAlertsCount: this.countWhere('customer_alerts', `status = 'active'`),
      recommendedDecisionsCount: this.countWhere('customer_decisions', `status = 'recommended'`),
      topDecisions: this.listCustomerDecisions({ status: 'recommended', limit: 5 }),
      safetyNote: SAFETY_NOTE
    };
  }

  listCustomerMemory(filters: CustomerListFilters = {}): CustomerMemoryRecord[] {
    if (!this.tableExists('customer_memory')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.customerId) {
      clauses.push('customer_id = ?');
      params.push(filters.customerId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT ${this.memoryColumns()}
      FROM customer_memory
      ${where}
      ORDER BY vip_score DESC, lifetime_value DESC, loyalty_score DESC, customer_name ASC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 50, 1000), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapMemory(row));
  }

  listTopCustomers(limit = 5): CustomerMemoryRecord[] {
    if (!this.tableExists('customer_memory')) return [];
    const rows = db.prepare(`
      SELECT ${this.memoryColumns()}
      FROM customer_memory
      WHERE invoices_count > 0
      ORDER BY lifetime_value DESC, vip_score DESC, invoices_count DESC
      LIMIT ?
    `).all(normalizeLimit(limit, 5, 50)) as Row[];
    return rows.map((row) => this.mapMemory(row));
  }

  listVipCustomers(limit = 5): CustomerMemoryRecord[] {
    if (!this.tableExists('customer_memory')) return [];
    const rows = db.prepare(`
      SELECT ${this.memoryColumns()}
      FROM customer_memory
      WHERE vip_score >= 60 AND invoices_count > 0
      ORDER BY vip_score DESC, lifetime_value DESC
      LIMIT ?
    `).all(normalizeLimit(limit, 5, 50)) as Row[];
    return rows.map((row) => this.mapMemory(row));
  }

  listChurnRisks(limit = 10): CustomerForecastRecord[] {
    return this.listForecasts('churn_probability >= 0.6', limit, 'churn_probability DESC, expected_value_next_30d DESC');
  }

  listReactivationCandidates(limit = 10): CustomerForecastRecord[] {
    return this.listForecasts('reactivation_probability >= 0.5', limit, 'reactivation_probability DESC, expected_value_next_30d DESC');
  }

  listCustomerRecommendations(filters: CustomerListFilters = {}): CustomerRecommendationRecord[] {
    if (!this.tableExists('customer_recommendations')) return [];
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
    if (filters.customerId) {
      clauses.push('customer_id = ?');
      params.push(filters.customerId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, recommendation_type as recommendationType, title, summary,
             priority, impact_score as impactScore, urgency_score as urgencyScore, confidence_score as confidenceScore,
             reason_json as reasonJson, suggested_action_json as suggestedActionJson,
             status, created_at as createdAt, updated_at as updatedAt
      FROM customer_recommendations
      ${where}
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               impact_score DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapRecommendation(row));
  }

  listCustomerAlerts(filters: CustomerListFilters = {}): CustomerAlertRecord[] {
    if (!this.tableExists('customer_alerts')) return [];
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
    if (filters.priority) {
      clauses.push('severity = ?');
      params.push(filters.priority);
    }
    if (filters.customerId) {
      clauses.push('customer_id = ?');
      params.push(filters.customerId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, alert_type as alertType, severity, title, summary,
             trigger_rule as triggerRule, trigger_value_json as triggerValueJson,
             recommended_action_json as recommendedActionJson, status, created_at as createdAt, updated_at as updatedAt
      FROM customer_alerts
      ${where}
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapAlert(row));
  }

  listCustomerDecisions(filters: CustomerListFilters = {}): CustomerDecisionRecord[] {
    if (!this.tableExists('customer_decisions')) return [];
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
    if (filters.customerId) {
      clauses.push('customer_id = ?');
      params.push(filters.customerId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, decision_type as decisionType, title, problem_summary as problemSummary,
             recommended_option_json as recommendedOptionJson, alternatives_json as alternativesJson,
             confidence_score as confidenceScore, risk_score as riskScore, impact_score as impactScore,
             status, created_at as createdAt, updated_at as updatedAt
      FROM customer_decisions
      ${where}
      ORDER BY impact_score DESC, risk_score DESC, confidence_score DESC, updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, normalizeLimit(filters.limit, 20), Math.max(0, Number(filters.offset ?? 0))) as Row[];
    return rows.map((row) => this.mapDecision(row));
  }

  convertDecisionToAssistantPlan(id: string): { decision: CustomerDecisionRecord; plan: AssistantPlanRecord } {
    return withTransaction(() => {
      const decision = this.findDecisionByPrefix(id);
      if (!decision) throw new Error(`Customer decision not found: ${id}`);
      const customer = this.findMemoryById(decision.customerId);
      const text = [
        decision.title,
        decision.problemSummary,
        `العميل: ${customer?.customerName ?? decision.customerId}`,
        `الخيار المقترح: ${String(decision.recommendedOption.optionName ?? decision.recommendedOption.action ?? 'مراجعة يدوية')}`
      ].join('\n');
      const plan = this.assistantPlanningService.createPlan({
        planType: 'marketing.plan_campaign',
        text,
        channel: 'in_app',
        userId: null,
        chatId: null,
        context: {
          source: 'customer_decision',
          decisionId: decision.id,
          decisionType: decision.decisionType,
          customerId: decision.customerId,
          recommendedOption: decision.recommendedOption,
          alternatives: decision.alternatives,
          noDraftInCRM1: true,
          noApproval: true,
          noWhatsapp: true,
          noCampaign: true,
          noSales: true,
          noCustomerBalanceChange: true,
          noBusinessExecution: true
        }
      });
      const now = new Date().toISOString();
      db.prepare(`UPDATE customer_decisions SET status = 'converted_to_plan', updated_at = ? WHERE id = ?`).run(now, decision.id);
      this.recordEvent('customer_intelligence.decision_converted_to_plan', { decisionId: decision.id, planId: plan.id, planType: plan.planType });
      this.emitRuntimeEvent('customer_intelligence.decision_converted_to_plan', 'info', { decisionId: decision.id, planId: plan.id }, decision.id);
      const updated = this.findDecisionByPrefix(decision.id);
      if (!updated) throw new Error(`Customer decision could not be loaded after conversion: ${decision.id}`);
      return { decision: updated, plan };
    });
  }

  private readCustomers(): CustomerSource[] {
    const rows = db.prepare(`
      SELECT id, name, customer_type as customerType, created_at as createdAt,
             COALESCE(loyalty_points, 0) as loyaltyPoints
      FROM customers
      WHERE COALESCE(is_active, 1) = 1
        AND COALESCE(is_anonymous, 0) = 0
        AND COALESCE(customer_mode, '') <> 'anonymous'
      ORDER BY name ASC
    `).all() as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? row.id),
      createdAt: row.createdAt === null || row.createdAt === undefined ? null : String(row.createdAt),
      customerType: row.customerType === null || row.customerType === undefined ? null : String(row.customerType),
      loyaltyPoints: safeNumber(row.loyaltyPoints, 0)
    }));
  }

  private buildCustomerMetrics(customer: CustomerSource): CustomerMetrics {
    const now = new Date().toISOString();
    const from30 = nowMinusDaysIso(30);
    const from90 = nowMinusDaysIso(90);
    const previousFrom90 = nowMinusDaysIso(180);
    const lifetime = this.salesMetrics(customer.id, null, now);
    const sales30d = this.salesMetrics(customer.id, from30, now);
    const sales90d = this.salesMetrics(customer.id, from90, now);
    const previous90d = this.salesMetrics(customer.id, previousFrom90, from90);
    return {
      customerId: customer.id,
      customerName: customer.name,
      totalSales: lifetime.total,
      invoicesCount: lifetime.count,
      avgInvoiceValue: lifetime.count > 0 ? round(lifetime.total / lifetime.count) : 0,
      lastPurchaseAt: lifetime.lastPurchaseAt,
      daysSinceLastPurchase: daysBetweenNow(lifetime.lastPurchaseAt),
      sales30d: sales30d.total,
      sales90d: sales90d.total,
      previous90dSales: previous90d.total,
      lifetimeValue: lifetime.total,
      customerType: customer.customerType
    };
  }

  private salesMetrics(customerId: string, fromIso: string | null, toIso: string) {
    if (!this.tableExists('sales')) return { count: 0, total: 0, lastPurchaseAt: null as string | null };
    const params: Array<string | number> = [customerId];
    let dateFilter = 'AND created_at < ?';
    if (fromIso) {
      dateFilter = 'AND created_at >= ? AND created_at < ?';
      params.push(fromIso, toIso);
    } else {
      params.push(toIso);
    }
    const row = db.prepare(`
      SELECT COUNT(1) as count, COALESCE(SUM(total), 0) as total, MAX(created_at) as lastPurchaseAt
      FROM sales
      WHERE customer_id = ?
        AND status = 'posted'
        ${dateFilter}
    `).get(...params) as Row | undefined;
    return {
      count: safeNumber(row?.count, 0),
      total: round(row?.total, 2),
      lastPurchaseAt: row?.lastPurchaseAt === null || row?.lastPurchaseAt === undefined ? null : String(row.lastPurchaseAt)
    };
  }

  private calculateLoyaltyScore(raw: CustomerMetrics, maxInvoices: number) {
    const frequencyScore = raw.invoicesCount > 0 ? clamp((raw.invoicesCount / maxInvoices) * 55) : 0;
    const recencyScore = this.recencyScore(raw.daysSinceLastPurchase) * 0.35;
    const repeatScore = raw.invoicesCount >= 5 ? 10 : raw.invoicesCount >= 2 ? 6 : raw.invoicesCount === 1 ? 2 : 0;
    return round(clamp(frequencyScore + recencyScore + repeatScore));
  }

  private calculateVipScore(raw: CustomerMetrics, maxLifetimeValue: number, maxAverageInvoice: number) {
    const lifetimePart = raw.lifetimeValue > 0 ? clamp((raw.lifetimeValue / maxLifetimeValue) * 55) : 0;
    const averagePart = raw.avgInvoiceValue > 0 ? clamp((raw.avgInvoiceValue / maxAverageInvoice) * 30) : 0;
    const invoicePart = raw.invoicesCount >= 10 ? 15 : raw.invoicesCount >= 5 ? 10 : raw.invoicesCount >= 2 ? 5 : 0;
    return round(clamp(lifetimePart + averagePart + invoicePart));
  }

  private calculateChurnScore(raw: CustomerMetrics) {
    if (raw.invoicesCount === 0) return 35;
    const days = raw.daysSinceLastPurchase;
    let recencyRisk = 55;
    if (days === null) recencyRisk = 60;
    else if (days <= 30) recencyRisk = 10;
    else if (days <= 60) recencyRisk = 30;
    else if (days <= 90) recencyRisk = 50;
    else if (days <= 180) recencyRisk = 75;
    else recencyRisk = 90;
    const activityDrop = raw.sales90d > 0 ? clamp((1 - Math.min(1, raw.sales30d / Math.max(raw.sales90d / 3, 1))) * 35) : 15;
    return round(clamp(recencyRisk * 0.72 + activityDrop));
  }

  private calculateGrowthScore(raw: CustomerMetrics) {
    if (raw.previous90dSales <= 0 && raw.sales90d <= 0) return 40;
    if (raw.previous90dSales <= 0 && raw.sales90d > 0) return 65;
    const growth = (raw.sales90d - raw.previous90dSales) / Math.max(raw.previous90dSales, 1);
    return round(clamp(50 + growth * 45));
  }

  private calculateRiskScore(churnScore: number, growthScore: number, vipScore: number) {
    const vipMultiplier = vipScore >= 70 ? 1.1 : vipScore >= 50 ? 1.02 : 0.92;
    return round(clamp((churnScore * 0.74 + (100 - growthScore) * 0.26) * vipMultiplier));
  }

  private recencyScore(days: number | null) {
    if (days === null) return 0;
    if (days <= 30) return 100;
    if (days <= 60) return 75;
    if (days <= 90) return 55;
    if (days <= 180) return 28;
    return 8;
  }

  private purchaseProbability(customer: CustomerMemoryRecord) {
    if (customer.invoicesCount === 0) return 0.1;
    const days = customer.daysSinceLastPurchase;
    let score = 0.25;
    if (days !== null && days <= 30) score = 0.85;
    else if (days !== null && days <= 90) score = 0.55;
    else if (days !== null && days <= 180) score = 0.3;
    const loyaltyBoost = clamp(customer.loyaltyScore, 0, 100) / 100 * 0.12;
    const growthBoost = customer.growthScore >= 65 ? 0.08 : 0;
    return round(Math.min(0.95, Math.max(0.05, score + loyaltyBoost + growthBoost)), 4);
  }

  private reactivationProbability(customer: CustomerMemoryRecord, churnProbability: number) {
    if (customer.invoicesCount === 0 || churnProbability < 0.55) return 0;
    const valueFactor = clamp(customer.vipScore + customer.loyaltyScore, 0, 160) / 160;
    return round(clamp(churnProbability * 0.62 + valueFactor * 0.38, 0, 1), 4);
  }

  private forecastConfidence(customer: CustomerMemoryRecord) {
    let score = 25;
    if (customer.invoicesCount >= 10) score += 30;
    else if (customer.invoicesCount >= 3) score += 20;
    else if (customer.invoicesCount > 0) score += 10;
    if (customer.sales90d > 0) score += 15;
    if (customer.sales30d > 0) score += 10;
    if (customer.lastPurchaseAt) score += 10;
    return round(clamp(score));
  }

  private recommendationCandidates(): RecommendationCandidate[] {
    const memory = this.listCustomerMemory({ limit: 1000 });
    const forecasts = new Map(this.listForecasts('1 = 1', 1000).map((row) => [row.customerId, row]));
    const candidates: RecommendationCandidate[] = [];

    for (const customer of memory) {
      const forecast = forecasts.get(customer.customerId);
      if (!forecast || customer.invoicesCount === 0) continue;
      if (customer.vipScore >= 70 && forecast.churnProbability < 0.6) {
        candidates.push(this.recommendation(customer, 'vip_offer_review', 'مراجعة عرض VIP', `${customer.customerName} من أهم العملاء ويستحق مراجعة عرض خاص يدويًا.`, 'high', 82, 55, forecast.forecastConfidence, { vipScore: customer.vipScore, lifetimeValue: customer.lifetimeValue }, { action: 'manual_vip_offer_review', autoCampaign: false, autoWhatsapp: false, autoBalanceChange: false }));
      }
      if (customer.daysSinceLastPurchase !== null && customer.daysSinceLastPurchase >= 30 && customer.daysSinceLastPurchase <= 90) {
        candidates.push(this.recommendation(customer, 'followup_review', 'مراجعة متابعة عميل', `${customer.customerName} لم يشتر منذ ${customer.daysSinceLastPurchase} يوم ويحتاج متابعة يدوية.`, 'medium', 58, 55, forecast.forecastConfidence, { daysSinceLastPurchase: customer.daysSinceLastPurchase }, { action: 'manual_followup_review', autoWhatsapp: false }));
      }
      if (forecast.churnProbability >= 0.7 && customer.vipScore >= 50) {
        candidates.push(this.recommendation(customer, 'retention_review', 'مراجعة احتفاظ بعميل مهم', `${customer.customerName} لديه مخاطر توقف مرتفعة مع قيمة عميل جيدة.`, 'high', 85, 82, forecast.forecastConfidence, { churnProbability: forecast.churnProbability, vipScore: customer.vipScore }, { action: 'manual_retention_review', autoCampaign: false, autoWhatsapp: false }));
      }
      if (forecast.reactivationProbability >= 0.55) {
        candidates.push(this.recommendation(customer, 'reactivation_review', 'مراجعة إعادة تنشيط', `${customer.customerName} كان عميلًا جيدًا ثم توقف نسبيًا.`, priorityFromScores(72, 70), 70, 72, forecast.forecastConfidence, { reactivationProbability: forecast.reactivationProbability, lifetimeValue: customer.lifetimeValue }, { action: 'manual_reactivation_review', autoCampaign: false, autoWhatsapp: false }));
      }
      if (customer.loyaltyScore >= 70 && customer.churnScore < 45) {
        candidates.push(this.recommendation(customer, 'loyalty_review', 'مراجعة ولاء عميل', `${customer.customerName} لديه ولاء جيد ويستحق متابعة تجربة العميل.`, 'medium', 62, 40, forecast.forecastConfidence, { loyaltyScore: customer.loyaltyScore, invoicesCount: customer.invoicesCount }, { action: 'manual_loyalty_review', autoBalanceChange: false }));
      }
      if (forecast.churnProbability >= 0.65 && customer.avgInvoiceValue > 0) {
        candidates.push(this.recommendation(customer, 'discount_review', 'مراجعة خصم يدوي', `${customer.customerName} قد يستفيد من مراجعة خصم أو عرض يدوي بدون إنشاء حملة.`, 'medium', 60, 68, forecast.forecastConfidence, { churnProbability: forecast.churnProbability, avgInvoiceValue: customer.avgInvoiceValue }, { action: 'manual_discount_review', autoDiscount: false, autoCampaign: false }));
      }
    }
    return candidates;
  }

  private alertCandidates(): AlertCandidate[] {
    const memory = this.listCustomerMemory({ limit: 1000 });
    const forecasts = new Map(this.listForecasts('1 = 1', 1000).map((row) => [row.customerId, row]));
    const candidates: AlertCandidate[] = [];

    for (const customer of memory) {
      const forecast = forecasts.get(customer.customerId);
      if (!forecast || customer.invoicesCount === 0) continue;
      if (forecast.churnProbability >= 0.85) {
        candidates.push(this.alert(customer, 'high_churn_risk', customer.vipScore >= 70 ? 'critical' : 'high', 'خطر توقف عميل', `${customer.customerName} لديه احتمال توقف مرتفع.`, 'churn_probability >= 0.85', { churnProbability: forecast.churnProbability, vipScore: customer.vipScore }, { action: 'manual_retention_review', autoWhatsapp: false, autoCampaign: false }));
      }
      if (customer.vipScore >= 70 && safeNumber(customer.daysSinceLastPurchase, 0) >= 60) {
        candidates.push(this.alert(customer, 'vip_customer_inactive', 'high', 'عميل VIP غير نشط', `${customer.customerName} عميل مهم ولم يشتر منذ فترة.`, 'vip_score >= 70 AND days_since_last_purchase >= 60', { vipScore: customer.vipScore, daysSinceLastPurchase: customer.daysSinceLastPurchase }, { action: 'manual_vip_followup', autoWhatsapp: false }));
      }
      const expectedMonthly = customer.sales90d > 0 ? customer.sales90d / 3 : 0;
      if (expectedMonthly > 0 && customer.sales30d < expectedMonthly * 0.5) {
        candidates.push(this.alert(customer, 'purchase_drop', 'medium', 'انخفاض شراء عميل', `${customer.customerName} انخفض شراؤه خلال آخر 30 يوم مقارنة بمتوسط آخر 90 يوم.`, 'sales_30d < (sales_90d / 3) * 0.5', { sales30d: customer.sales30d, expectedMonthly }, { action: 'manual_purchase_drop_review', autoCampaign: false }));
      }
      if (safeNumber(customer.daysSinceLastPurchase, 0) >= 120) {
        candidates.push(this.alert(customer, 'dormant_customer', customer.vipScore >= 50 ? 'high' : 'medium', 'عميل خامل', `${customer.customerName} لم يشتر منذ ${customer.daysSinceLastPurchase} يوم.`, 'days_since_last_purchase >= 120', { daysSinceLastPurchase: customer.daysSinceLastPurchase }, { action: 'manual_reactivation_review', autoWhatsapp: false }));
      }
      if (customer.loyaltyScore < 30 && customer.invoicesCount >= 2 && forecast.churnProbability >= 0.55) {
        candidates.push(this.alert(customer, 'loyalty_decline', 'medium', 'انخفاض ولاء عميل', `${customer.customerName} لديه مؤشر ولاء منخفض مع مخاطر توقف.`, 'loyalty_score < 30 AND churn_probability >= 0.55', { loyaltyScore: customer.loyaltyScore, churnProbability: forecast.churnProbability }, { action: 'manual_loyalty_review', autoBalanceChange: false }));
      }
    }
    return candidates;
  }

  private decisionCandidates(): DecisionCandidate[] {
    const recommendations = this.listCustomerRecommendations({ status: 'active', limit: 1000 });
    const alerts = this.listCustomerAlerts({ status: 'active', limit: 1000 });
    const memoryById = new Map(this.listCustomerMemory({ limit: 1000 }).map((row) => [row.customerId, row]));
    const candidates: DecisionCandidate[] = [];
    const seen = new Set<string>();
    const add = (candidate: DecisionCandidate) => {
      const key = `${candidate.customerId}:${candidate.decisionType}`;
      if (seen.has(key)) return;
      seen.add(key);
      candidates.push(candidate);
    };

    for (const recommendation of recommendations) {
      const customer = memoryById.get(recommendation.customerId);
      if (!customer) continue;
      if (recommendation.recommendationType === 'retention_review') {
        add(this.decision(customer, 'retention_decision', 'قرار احتفاظ بعميل', recommendation.summary, 'متابعة احتفاظ يدوية', ['انتظار ومراقبة النشاط', 'مراجعة عرض خاص يدوي'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'reactivation_review') {
        add(this.decision(customer, 'reactivation_decision', 'قرار إعادة تنشيط عميل', recommendation.summary, 'خطة متابعة إعادة تنشيط يدوية', ['تأجيل المتابعة', 'مراجعة خصم يدوي'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'vip_offer_review') {
        add(this.decision(customer, 'vip_decision', 'قرار مراجعة عميل VIP', recommendation.summary, 'مراجعة عرض VIP يدوي', ['متابعة بدون عرض', 'مراجعة تاريخ مشتريات العميل أولًا'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'followup_review') {
        add(this.decision(customer, 'followup_decision', 'قرار متابعة عميل', recommendation.summary, 'متابعة يدوية من الإدارة', ['انتظار عملية شراء جديدة', 'مراجعة سجل العميل فقط'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      } else if (recommendation.recommendationType === 'loyalty_review' || recommendation.recommendationType === 'discount_review') {
        add(this.decision(customer, 'loyalty_decision', 'قرار ولاء أو عرض يدوي', recommendation.summary, 'مراجعة ولاء العميل يدويًا', ['عدم تغيير أي شيء', 'مراجعة العرض لاحقًا'], recommendation.impactScore, recommendation.urgencyScore, recommendation.confidenceScore));
      }
    }

    for (const alert of alerts) {
      const customer = memoryById.get(alert.customerId);
      if (!customer) continue;
      if (alert.alertType === 'high_churn_risk' || alert.alertType === 'vip_customer_inactive') {
        add(this.decision(customer, 'retention_decision', 'قرار احتفاظ عاجل بعميل', alert.summary, 'مراجعة احتفاظ يدوية عاجلة', ['متابعة نشاط العميل فقط', 'مراجعة عرض يدوي بدون حملة'], this.severityScore(alert.severity), this.severityScore(alert.severity), 70));
      }
      if (alert.alertType === 'dormant_customer') {
        add(this.decision(customer, 'reactivation_decision', 'قرار إعادة تنشيط عميل خامل', alert.summary, 'خطة تواصل يدوية آمنة', ['عدم التواصل الآن', 'مراجعة سجل العميل فقط'], this.severityScore(alert.severity), this.severityScore(alert.severity), 68));
      }
    }
    return candidates;
  }

  private recommendation(customer: CustomerMemoryRecord, recommendationType: string, title: string, summary: string, priority: CustomerPriority, impactScore: number, urgencyScore: number, confidenceScore: number, reason: Record<string, unknown>, suggestedAction: Record<string, unknown>): RecommendationCandidate {
    return { customerId: customer.customerId, recommendationType, title, summary, priority, impactScore, urgencyScore, confidenceScore, reason, suggestedAction };
  }

  private alert(customer: CustomerMemoryRecord, alertType: string, severity: CustomerPriority, title: string, summary: string, triggerRule: string, triggerValue: Record<string, unknown>, recommendedAction: Record<string, unknown>): AlertCandidate {
    return { customerId: customer.customerId, alertType, severity, title, summary, triggerRule, triggerValue, recommendedAction };
  }

  private decision(customer: CustomerMemoryRecord, decisionType: string, title: string, problemSummary: string, recommendedAction: string, alternatives: string[], impactScore: number, riskScore: number, confidenceScore: number): DecisionCandidate {
    return {
      customerId: customer.customerId,
      decisionType,
      title,
      problemSummary,
      recommendedOption: {
        optionName: recommendedAction,
        action: recommendedAction,
        autoExecution: false,
        autoWhatsapp: false,
        autoCampaign: false,
        autoSales: false,
        autoBalanceChange: false
      },
      alternatives: alternatives.map((item, index) => ({ optionName: item, rank: index + 2, autoExecution: false })),
      confidenceScore: round(clamp(confidenceScore)),
      riskScore: round(clamp(riskScore)),
      impactScore: round(clamp(impactScore))
    };
  }

  private upsertRecommendation(candidate: RecommendationCandidate, now: string): CustomerRecommendationRecord {
    const existing = db.prepare(`
      SELECT id
      FROM customer_recommendations
      WHERE customer_id = ? AND recommendation_type = ? AND status = 'active'
      LIMIT 1
    `).get(candidate.customerId, candidate.recommendationType) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE customer_recommendations
        SET title = ?, summary = ?, priority = ?, impact_score = ?, urgency_score = ?,
            confidence_score = ?, reason_json = ?, suggested_action_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.summary, candidate.priority, candidate.impactScore, candidate.urgencyScore, candidate.confidenceScore, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedAction), now, id);
    } else {
      db.prepare(`
        INSERT INTO customer_recommendations (
          id, customer_id, recommendation_type, title, summary, priority, impact_score,
          urgency_score, confidence_score, reason_json, suggested_action_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.customerId, candidate.recommendationType, candidate.title, candidate.summary, candidate.priority, candidate.impactScore, candidate.urgencyScore, candidate.confidenceScore, JSON.stringify(candidate.reason), JSON.stringify(candidate.suggestedAction), now, now);
      this.recordEvent('customer_intelligence.recommendation_created', { recommendationId: id, customerId: candidate.customerId, recommendationType: candidate.recommendationType });
    }
    const recommendation = this.findRecommendationByPrefix(id);
    if (!recommendation) throw new Error(`Customer recommendation could not be saved: ${id}`);
    return recommendation;
  }

  private upsertAlert(candidate: AlertCandidate, now: string): CustomerAlertRecord {
    const existing = db.prepare(`
      SELECT id
      FROM customer_alerts
      WHERE customer_id = ? AND alert_type = ? AND status = 'active'
      LIMIT 1
    `).get(candidate.customerId, candidate.alertType) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE customer_alerts
        SET severity = ?, title = ?, summary = ?, trigger_rule = ?, trigger_value_json = ?,
            recommended_action_json = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.severity, candidate.title, candidate.summary, candidate.triggerRule, JSON.stringify(candidate.triggerValue), JSON.stringify(candidate.recommendedAction), now, id);
    } else {
      db.prepare(`
        INSERT INTO customer_alerts (
          id, customer_id, alert_type, severity, title, summary, trigger_rule,
          trigger_value_json, recommended_action_json, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `).run(id, candidate.customerId, candidate.alertType, candidate.severity, candidate.title, candidate.summary, candidate.triggerRule, JSON.stringify(candidate.triggerValue), JSON.stringify(candidate.recommendedAction), now, now);
      this.recordEvent('customer_intelligence.alert_created', { alertId: id, customerId: candidate.customerId, alertType: candidate.alertType });
    }
    const alert = this.findAlertByPrefix(id);
    if (!alert) throw new Error(`Customer alert could not be saved: ${id}`);
    return alert;
  }

  private upsertDecision(candidate: DecisionCandidate, now: string): CustomerDecisionRecord {
    const existing = db.prepare(`
      SELECT id
      FROM customer_decisions
      WHERE customer_id = ? AND decision_type = ? AND status = 'recommended'
      LIMIT 1
    `).get(candidate.customerId, candidate.decisionType) as { id?: string } | undefined;
    const id = existing?.id ? String(existing.id) : crypto.randomUUID();
    if (existing?.id) {
      db.prepare(`
        UPDATE customer_decisions
        SET title = ?, problem_summary = ?, recommended_option_json = ?, alternatives_json = ?,
            confidence_score = ?, risk_score = ?, impact_score = ?, updated_at = ?
        WHERE id = ?
      `).run(candidate.title, candidate.problemSummary, JSON.stringify(candidate.recommendedOption), JSON.stringify(candidate.alternatives), candidate.confidenceScore, candidate.riskScore, candidate.impactScore, now, id);
    } else {
      db.prepare(`
        INSERT INTO customer_decisions (
          id, customer_id, decision_type, title, problem_summary, recommended_option_json,
          alternatives_json, confidence_score, risk_score, impact_score, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recommended', ?, ?)
      `).run(id, candidate.customerId, candidate.decisionType, candidate.title, candidate.problemSummary, JSON.stringify(candidate.recommendedOption), JSON.stringify(candidate.alternatives), candidate.confidenceScore, candidate.riskScore, candidate.impactScore, now, now);
      this.recordEvent('customer_intelligence.decision_created', { decisionId: id, customerId: candidate.customerId, decisionType: candidate.decisionType });
    }
    const decision = this.findDecisionByPrefix(id);
    if (!decision) throw new Error(`Customer decision could not be saved: ${id}`);
    return decision;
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

  private listForecasts(where: string, limit = 20, orderBy = 'churn_probability DESC, reactivation_probability DESC'): CustomerForecastRecord[] {
    if (!this.tableExists('customer_forecasts')) return [];
    const rows = db.prepare(`
      SELECT customer_id as customerId, purchase_probability as purchaseProbability,
             churn_probability as churnProbability, reactivation_probability as reactivationProbability,
             expected_value_next_30d as expectedValueNext30d, forecast_confidence as forecastConfidence,
             forecast_reason as forecastReason, updated_at as updatedAt
      FROM customer_forecasts
      WHERE ${where}
      ORDER BY ${orderBy}, updated_at DESC
      LIMIT ?
    `).all(normalizeLimit(limit, 20, 1000)) as Row[];
    return rows.map((row) => this.mapForecast(row));
  }

  private findMemoryById(customerId: string): CustomerMemoryRecord | null {
    if (!this.tableExists('customer_memory')) return null;
    const row = db.prepare(`SELECT ${this.memoryColumns()} FROM customer_memory WHERE customer_id = ? LIMIT 1`).get(customerId) as Row | undefined;
    return row ? this.mapMemory(row) : null;
  }

  private findRecommendationByPrefix(prefix: string): CustomerRecommendationRecord | null {
    if (!this.tableExists('customer_recommendations')) return null;
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, recommendation_type as recommendationType, title, summary,
             priority, impact_score as impactScore, urgency_score as urgencyScore, confidence_score as confidenceScore,
             reason_json as reasonJson, suggested_action_json as suggestedActionJson,
             status, created_at as createdAt, updated_at as updatedAt
      FROM customer_recommendations
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Customer recommendation id prefix is ambiguous');
    return this.mapRecommendation(rows[0]);
  }

  private findAlertByPrefix(prefix: string): CustomerAlertRecord | null {
    if (!this.tableExists('customer_alerts')) return null;
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, alert_type as alertType, severity, title, summary,
             trigger_rule as triggerRule, trigger_value_json as triggerValueJson,
             recommended_action_json as recommendedActionJson, status, created_at as createdAt, updated_at as updatedAt
      FROM customer_alerts
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Customer alert id prefix is ambiguous');
    return this.mapAlert(rows[0]);
  }

  private findDecisionByPrefix(prefix: string): CustomerDecisionRecord | null {
    if (!this.tableExists('customer_decisions')) return null;
    const rows = db.prepare(`
      SELECT id, customer_id as customerId, decision_type as decisionType, title, problem_summary as problemSummary,
             recommended_option_json as recommendedOptionJson, alternatives_json as alternativesJson,
             confidence_score as confidenceScore, risk_score as riskScore, impact_score as impactScore,
             status, created_at as createdAt, updated_at as updatedAt
      FROM customer_decisions
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${String(prefix).trim()}%`) as Row[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Customer decision id prefix is ambiguous');
    return this.mapDecision(rows[0]);
  }

  private mapMemory(row: Row): CustomerMemoryRecord {
    return {
      customerId: String(row.customerId),
      customerName: String(row.customerName),
      totalSales: safeNumber(row.totalSales, 0),
      invoicesCount: safeNumber(row.invoicesCount, 0),
      avgInvoiceValue: safeNumber(row.avgInvoiceValue, 0),
      lastPurchaseAt: row.lastPurchaseAt === null || row.lastPurchaseAt === undefined ? null : String(row.lastPurchaseAt),
      daysSinceLastPurchase: nullableNumber(row.daysSinceLastPurchase),
      sales30d: safeNumber(row.sales30d, 0),
      sales90d: safeNumber(row.sales90d, 0),
      lifetimeValue: safeNumber(row.lifetimeValue, 0),
      loyaltyScore: safeNumber(row.loyaltyScore, 0),
      vipScore: safeNumber(row.vipScore, 0),
      churnScore: safeNumber(row.churnScore, 0),
      growthScore: safeNumber(row.growthScore, 0),
      riskScore: safeNumber(row.riskScore, 0),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapForecast(row: Row): CustomerForecastRecord {
    return {
      customerId: String(row.customerId),
      purchaseProbability: safeNumber(row.purchaseProbability, 0),
      churnProbability: safeNumber(row.churnProbability, 0),
      reactivationProbability: safeNumber(row.reactivationProbability, 0),
      expectedValueNext30d: safeNumber(row.expectedValueNext30d, 0),
      forecastConfidence: safeNumber(row.forecastConfidence, 0),
      forecastReason: String(row.forecastReason ?? ''),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapRecommendation(row: Row): CustomerRecommendationRecord {
    return {
      id: String(row.id),
      customerId: String(row.customerId),
      recommendationType: String(row.recommendationType),
      title: String(row.title),
      summary: String(row.summary),
      priority: String(row.priority || 'low') as CustomerPriority,
      impactScore: safeNumber(row.impactScore, 0),
      urgencyScore: safeNumber(row.urgencyScore, 0),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      reason: parseRecord(row.reasonJson),
      suggestedAction: parseRecord(row.suggestedActionJson),
      status: String(row.status || 'active') as CustomerRecommendationStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapAlert(row: Row): CustomerAlertRecord {
    return {
      id: String(row.id),
      customerId: String(row.customerId),
      alertType: String(row.alertType),
      severity: String(row.severity || 'low') as CustomerPriority,
      title: String(row.title),
      summary: String(row.summary),
      triggerRule: String(row.triggerRule),
      triggerValue: parseRecord(row.triggerValueJson),
      recommendedAction: parseRecord(row.recommendedActionJson),
      status: String(row.status || 'active') as CustomerAlertStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private mapDecision(row: Row): CustomerDecisionRecord {
    return {
      id: String(row.id),
      customerId: String(row.customerId),
      decisionType: String(row.decisionType),
      title: String(row.title),
      problemSummary: String(row.problemSummary),
      recommendedOption: parseRecord(row.recommendedOptionJson),
      alternatives: parseRecordArray(row.alternativesJson),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      riskScore: safeNumber(row.riskScore, 0),
      impactScore: safeNumber(row.impactScore, 0),
      status: String(row.status || 'recommended') as CustomerDecisionStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private memoryColumns() {
    return `
      customer_id as customerId, customer_name as customerName,
      total_sales as totalSales, invoices_count as invoicesCount, avg_invoice_value as avgInvoiceValue,
      last_purchase_at as lastPurchaseAt, days_since_last_purchase as daysSinceLastPurchase,
      sales_30d as sales30d, sales_90d as sales90d, lifetime_value as lifetimeValue,
      loyalty_score as loyaltyScore, vip_score as vipScore, churn_score as churnScore,
      growth_score as growthScore, risk_score as riskScore, updated_at as updatedAt
    `;
  }

  private severityScore(severity: CustomerPriority) {
    if (severity === 'critical') return 95;
    if (severity === 'high') return 80;
    if (severity === 'medium') return 55;
    return 30;
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('customer_intelligence_events')) return;
    db.prepare(`
      INSERT INTO customer_intelligence_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('customer_intelligence_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO customer_intelligence_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'customer.intelligence',
      aggregateType: 'customer_intelligence',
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

  private scalar(sql: string) {
    try {
      const row = db.prepare(sql).get() as { value?: unknown } | undefined;
      return safeNumber(row?.value, 0);
    } catch {
      return 0;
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

export function formatCustomerMemoryForArabic(customer: CustomerMemoryRecord) {
  return `${customer.customerName} | مبيعات ${round(customer.totalSales)} | فواتير ${round(customer.invoicesCount, 0)} | VIP ${round(customer.vipScore)} | توقف ${round(customer.churnScore)}`;
}

export function formatCustomerDecisionForArabic(decision: CustomerDecisionRecord) {
  const option = String(decision.recommendedOption.optionName ?? decision.recommendedOption.action ?? 'مراجعة يدوية');
  return `${decision.id.slice(0, 8)} | ${decision.decisionType} | ${decision.title} | الخيار: ${option}`;
}
