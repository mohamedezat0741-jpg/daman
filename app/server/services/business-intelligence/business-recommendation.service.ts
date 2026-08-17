import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from '../assistant/assistant-planning.service.js';
import type { AssistantModule } from '../assistant/assistant-intent-registry.js';

export type BusinessRecommendationPriority = 'critical' | 'high' | 'medium' | 'low';
export type BusinessRecommendationStatus = 'active' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface BusinessRecommendationRecord {
  id: string;
  recommendationType: string;
  module: AssistantModule | 'supplier';
  title: string;
  summary: string;
  entityType: string | null;
  entityId: string | null;
  priority: BusinessRecommendationPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  estimatedValue: number | null;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  sourceMemory: Record<string, unknown>;
  sourceForecast: Record<string, unknown>;
  status: BusinessRecommendationStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessRecommendationFilters {
  recommendationType?: string | null;
  module?: string | null;
  status?: BusinessRecommendationStatus | null;
  priority?: BusinessRecommendationPriority | null;
  entityType?: string | null;
  limit?: number;
  offset?: number;
}

export interface BusinessRecommendationSummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highImpactCount: number;
  highUrgencyCount: number;
  estimatedValueTotal: number;
  restockCount: number;
  deadStockCount: number;
  customerCount: number;
  supplierCount: number;
  staffCount: number;
  marketingCount: number;
  topRecommendations: BusinessRecommendationRecord[];
}

export interface BusinessRecommendationRebuildResult {
  inventoryRecommendations: number;
  purchasingRecommendations: number;
  customerRecommendations: number;
  supplierRecommendations: number;
  staffRecommendations: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

type ProductForecastRow = {
  productId: string;
  productName: string | null;
  stockQty: number;
  avgDailyQty30d: number;
  forecastQty30d: number;
  daysToStockout: number | null;
  reorderQtySuggested: number;
  deadStockProbability: number;
  stockoutProbability: number;
  forecastConfidence: number;
  forecastReason: string | null;
};

type CustomerForecastRow = {
  customerId: string;
  customerName: string | null;
  segment: string | null;
  lastSaleAt: string | null;
  churnRisk: number;
  expectedNextPurchaseAt: string | null;
  expectedSpend30d: number;
  customerHealthScore: number;
  forecastConfidence: number;
  forecastReason: string | null;
};

type SupplierForecastRow = {
  supplierId: string;
  supplierName: string | null;
  riskLevel: string | null;
  dependencyScore: number;
  purchaseRecommendationScore: number;
  forecastConfidence: number;
  forecastReason: string | null;
};

type StaffForecastRow = {
  staffId: string;
  staffName: string | null;
  sales30d: number;
  performanceTrend: string | null;
  targetProbability: number;
  commissionForecast: number | null;
  performanceRisk: number;
  forecastConfidence: number;
  forecastReason: string | null;
};

type RecommendationCandidate = {
  recommendationType: string;
  module: string;
  title: string;
  summary: string;
  entityType: string | null;
  entityId: string | null;
  priority: BusinessRecommendationPriority;
  impactScore: number;
  urgencyScore: number;
  confidenceScore: number;
  estimatedValue: number | null;
  reason: Record<string, unknown>;
  suggestedAction: Record<string, unknown>;
  sourceMemory: Record<string, unknown>;
  sourceForecast: Record<string, unknown>;
  expiresAt: string | null;
};

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(1, Math.ceil(days)));
  return date.toISOString();
}

export class BusinessRecommendationService {
  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly assistantPlanningService: AssistantPlanningService
  ) {}

  rebuildAllRecommendations(): BusinessRecommendationRebuildResult {
    this.emitRuntimeEvent('business_recommendation.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const inventoryRecommendations = this.rebuildInventoryRecommendations();
        const purchasingRecommendations = this.rebuildPurchasingRecommendations();
        const customerRecommendations = this.rebuildCustomerRecommendations();
        const supplierRecommendations = this.rebuildSupplierRecommendations();
        const staffRecommendations = this.rebuildStaffRecommendations();
        const summary = this.getRecommendationSummary();
        const snapshot = this.recordSnapshot('all', {
          inventoryRecommendations,
          purchasingRecommendations,
          customerRecommendations,
          supplierRecommendations,
          staffRecommendations,
          activeCount: summary.activeCount,
          criticalCount: summary.criticalCount,
          highImpactCount: summary.highImpactCount,
          highUrgencyCount: summary.highUrgencyCount,
          estimatedValueTotal: summary.estimatedValueTotal
        });

        return {
          inventoryRecommendations,
          purchasingRecommendations,
          customerRecommendations,
          supplierRecommendations,
          staffRecommendations,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.emitRuntimeEvent('business_recommendation.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      this.emitRuntimeEvent('business_recommendation.rebuild_failed', 'warning', {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  rebuildInventoryRecommendations(): number {
    if (!this.tableExists('business_product_forecasts') || !this.tableExists('business_recommendations')) return 0;
    const rows = this.productForecastRows(`
      SELECT
        product_id as productId,
        product_name as productName,
        stock_qty as stockQty,
        avg_daily_qty_30d as avgDailyQty30d,
        forecast_qty_30d as forecastQty30d,
        days_to_stockout as daysToStockout,
        reorder_qty_suggested as reorderQtySuggested,
        dead_stock_probability as deadStockProbability,
        stockout_probability as stockoutProbability,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_product_forecasts
      ORDER BY stockout_probability DESC, dead_stock_probability DESC
    `);

    let count = 0;
    for (const row of rows) {
      const stockoutProbability = Number(row.stockoutProbability ?? 0);
      const deadStockProbability = Number(row.deadStockProbability ?? 0);
      const stockQty = Number(row.stockQty ?? 0);
      const daysToStockout = row.daysToStockout === null || row.daysToStockout === undefined ? null : Number(row.daysToStockout);
      const productName = row.productName ?? row.productId;

      if (stockoutProbability >= 0.9 || stockQty <= 0) {
        this.upsertRecommendation(this.productRestockCandidate('restock_now', row, {
          title: `إعادة طلب فورية: ${productName}`,
          summary: `المنتج ${productName} معرض لنفاد مؤكد أو نفد بالفعل. راجع كمية إعادة الطلب المقترحة قبل أي تنفيذ يدوي.`,
          urgencyScore: 100
        }));
        count += 1;
      } else if (daysToStockout !== null && daysToStockout <= 14) {
        this.upsertRecommendation(this.productRestockCandidate('restock_soon', row, {
          title: `إعادة طلب قريبة: ${productName}`,
          summary: `المنتج ${productName} قد ينفد خلال ${round(daysToStockout)} يوم تقريباً. التوصية للمراجعة فقط.`,
          urgencyScore: this.urgencyFromDays(daysToStockout)
        }));
        count += 1;
      } else if (stockoutProbability >= 0.7) {
        this.upsertRecommendation(this.productRestockCandidate('review_stockout', row, {
          title: `مراجعة خطر نفاد: ${productName}`,
          summary: `يوجد خطر نفاد مرتفع للمنتج ${productName}. راجع المخزون قبل إنشاء أي طلب يدوي.`,
          urgencyScore: round(stockoutProbability * 100)
        }));
        count += 1;
      }

      if (deadStockProbability >= 0.8) {
        this.upsertRecommendation(this.productDeadStockCandidate(row));
        this.upsertRecommendation(this.marketingDeadStockCandidate(row));
        count += 2;
      }
    }
    return count;
  }

  rebuildPurchasingRecommendations(): number {
    if (!this.tableExists('business_supplier_forecasts') || !this.tableExists('business_recommendations')) return 0;
    const rows = this.supplierForecastRows(`
      SELECT
        supplier_id as supplierId,
        supplier_name as supplierName,
        risk_level as riskLevel,
        dependency_score as dependencyScore,
        purchase_recommendation_score as purchaseRecommendationScore,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_supplier_forecasts
      ORDER BY purchase_recommendation_score DESC
    `);

    let count = 0;
    for (const row of rows) {
      const score = Number(row.purchaseRecommendationScore ?? 0);
      const risk = String(row.riskLevel ?? 'unknown').toLowerCase();
      const name = row.supplierName ?? row.supplierId;
      if (score >= 0.75 && risk !== 'high' && risk !== 'critical') {
        this.upsertRecommendation(this.supplierCandidate('buy_from_supplier', 'suppliers', row, {
          title: `مورد مناسب للشراء القادم: ${name}`,
          summary: `المورد ${name} لديه درجة توصية شراء مرتفعة. راجع الشروط والكميات قبل إنشاء طلب شراء يدوي.`,
          action: 'review_supplier_purchase'
        }));
        count += 1;
      } else if (score < 0.3) {
        this.upsertRecommendation(this.supplierCandidate('delay_purchase', 'suppliers', row, {
          title: `تأجيل شراء مقترح من المورد: ${name}`,
          summary: `درجة توصية الشراء من ${name} منخفضة حالياً. راجع الحاجة الفعلية قبل أي طلب يدوي.`,
          action: 'delay_purchase_review'
        }));
        count += 1;
      }
      if (risk === 'high' || risk === 'critical') {
        this.upsertRecommendation(this.supplierCandidate('review_supplier', 'suppliers', row, {
          title: `مراجعة مورد عالي المخاطر: ${name}`,
          summary: `المورد ${name} مصنف بمخاطر ${risk}. التوصية للمراجعة فقط ولا تنشئ طلب شراء.`,
          action: 'review_supplier_risk'
        }));
        count += 1;
      }
    }
    return count;
  }

  rebuildCustomerRecommendations(): number {
    if (!this.tableExists('business_customer_forecasts') || !this.tableExists('business_recommendations')) return 0;
    const rows = this.customerForecastRows(`
      SELECT
        customer_id as customerId,
        customer_name as customerName,
        segment,
        last_sale_at as lastSaleAt,
        churn_risk as churnRisk,
        expected_next_purchase_at as expectedNextPurchaseAt,
        expected_spend_30d as expectedSpend30d,
        customer_health_score as customerHealthScore,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_customer_forecasts
      ORDER BY churn_risk DESC, customer_health_score ASC
    `);

    let count = 0;
    for (const row of rows) {
      const churn = Number(row.churnRisk ?? 0);
      const segment = String(row.segment ?? '').toLowerCase();
      const name = row.customerName ?? row.customerId;
      if (churn >= 0.7) {
        this.upsertRecommendation(this.customerCandidate('reactivate_customer', row, {
          title: `إعادة تنشيط عميل: ${name}`,
          summary: `العميل ${name} لديه خطر توقف مرتفع. راجع التواصل اليدوي أو حملة مراجعة بدون إرسال تلقائي.`,
          module: 'marketing',
          action: 'review_customer_reactivation'
        }));
        this.upsertRecommendation(this.customerCampaignCandidate(row));
        count += 2;
      } else if (segment === 'vip' && churn >= 0.3) {
        this.upsertRecommendation(this.customerCandidate('vip_retention', row, {
          title: `مراجعة احتفاظ VIP: ${name}`,
          summary: `عميل VIP يحتاج مراجعة احتفاظ. لا يتم إنشاء حملة أو رسالة تلقائياً.`,
          module: 'marketing',
          action: 'review_vip_retention'
        }));
        count += 1;
      } else if (churn >= 0.2 && segment !== 'anonymous') {
        this.upsertRecommendation(this.customerCandidate('customer_followup', row, {
          title: `متابعة عميل: ${name}`,
          summary: `العميل ${name} مناسب للمتابعة اليدوية بناءً على توقعات النشاط.`,
          module: 'sales',
          action: 'review_customer_followup'
        }));
        count += 1;
      }
    }
    return count;
  }

  rebuildSupplierRecommendations(): number {
    if (!this.tableExists('business_supplier_forecasts') || !this.tableExists('business_recommendations')) return 0;
    const rows = this.supplierForecastRows(`
      SELECT
        supplier_id as supplierId,
        supplier_name as supplierName,
        risk_level as riskLevel,
        dependency_score as dependencyScore,
        purchase_recommendation_score as purchaseRecommendationScore,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_supplier_forecasts
      ORDER BY purchase_recommendation_score DESC, dependency_score DESC
    `);

    let count = 0;
    for (const row of rows) {
      const risk = String(row.riskLevel ?? 'unknown').toLowerCase();
      const score = Number(row.purchaseRecommendationScore ?? 0);
      const name = row.supplierName ?? row.supplierId;
      if (risk === 'low' && score >= 0.75) {
        this.upsertRecommendation(this.supplierCandidate('preferred_supplier', 'suppliers', row, {
          title: `مورد مفضل للمراجعة: ${name}`,
          summary: `المورد ${name} منخفض المخاطر ودرجة الشراء منه مرتفعة. هذه توصية مراجعة فقط.`,
          action: 'review_preferred_supplier'
        }));
        count += 1;
      }
      if (risk === 'high' || risk === 'critical') {
        this.upsertRecommendation(this.supplierCandidate('supplier_risk_review', 'suppliers', row, {
          title: `مراجعة مخاطر المورد: ${name}`,
          summary: `المورد ${name} يحتاج مراجعة مخاطر قبل أي شراء يدوي.`,
          action: 'review_supplier_risk'
        }));
        count += 1;
      }
    }
    return count;
  }

  rebuildStaffRecommendations(): number {
    if (!this.tableExists('business_staff_forecasts') || !this.tableExists('business_recommendations')) return 0;
    const rows = this.staffForecastRows(`
      SELECT
        staff_id as staffId,
        staff_name as staffName,
        sales_30d as sales30d,
        performance_trend as performanceTrend,
        target_probability as targetProbability,
        commission_forecast as commissionForecast,
        performance_risk as performanceRisk,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_staff_forecasts
      ORDER BY performance_risk DESC, target_probability DESC
    `);

    let count = 0;
    for (const row of rows) {
      const risk = Number(row.performanceRisk ?? 0);
      const trend = String(row.performanceTrend ?? 'unknown').toLowerCase();
      const name = row.staffName ?? row.staffId;
      if (trend === 'high') {
        this.upsertRecommendation(this.staffCandidate('staff_bonus_review', row, {
          title: `مراجعة مكافأة موظف: ${name}`,
          summary: `أداء ${name} مرتفع حسب التوقعات. راجع المكافأة يدوياً بدون تغيير عمولات تلقائي.`,
          action: 'review_staff_bonus',
          urgencyScore: 45
        }));
        count += 1;
      }
      if (risk >= 0.7) {
        this.upsertRecommendation(this.staffCandidate('staff_training_review', row, {
          title: `مراجعة تدريب موظف: ${name}`,
          summary: `مخاطر الأداء لدى ${name} مرتفعة. هذه توصية مراجعة فقط.`,
          action: 'review_staff_training',
          urgencyScore: round(risk * 100)
        }));
        count += 1;
      } else if (risk >= 0.4) {
        this.upsertRecommendation(this.staffCandidate('target_review', row, {
          title: `مراجعة هدف موظف: ${name}`,
          summary: `هدف ${name} يحتاج مراجعة بناءً على المبيعات المتوقعة.`,
          action: 'review_staff_target',
          urgencyScore: round(risk * 100)
        }));
        count += 1;
      }
    }
    return count;
  }

  getRecommendationSummary(): BusinessRecommendationSummary {
    return {
      updatedAt: this.stringValue('SELECT MAX(updated_at) as value FROM business_recommendations'),
      activeCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active'"),
      criticalCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND priority = 'critical'"),
      highImpactCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND impact_score >= 80"),
      highUrgencyCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND urgency_score >= 80"),
      estimatedValueTotal: this.scalar("SELECT COALESCE(SUM(estimated_value), 0) as value FROM business_recommendations WHERE status = 'active'"),
      restockCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type IN ('restock_now','restock_soon','review_stockout')"),
      deadStockCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type = 'reduce_dead_stock'"),
      customerCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type IN ('reactivate_customer','vip_retention','customer_followup')"),
      supplierCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type IN ('buy_from_supplier','delay_purchase','review_supplier','preferred_supplier','supplier_risk_review')"),
      staffCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND recommendation_type IN ('staff_bonus_review','staff_training_review','target_review')"),
      marketingCount: this.scalar("SELECT COUNT(1) as value FROM business_recommendations WHERE status = 'active' AND module = 'marketing'"),
      topRecommendations: this.listRecommendations({ status: 'active', limit: 5 })
    };
  }

  listRecommendations(filters: BusinessRecommendationFilters = {}): BusinessRecommendationRecord[] {
    if (!this.tableExists('business_recommendations')) return [];
    const whereClauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.recommendationType) {
      whereClauses.push('recommendation_type = ?');
      params.push(filters.recommendationType);
    }
    if (filters.module) {
      whereClauses.push('module = ?');
      params.push(filters.module);
    }
    if (filters.status) {
      whereClauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.priority) {
      whereClauses.push('priority = ?');
      params.push(filters.priority);
    }
    if (filters.entityType) {
      whereClauses.push('entity_type = ?');
      params.push(filters.entityType);
    }
    const limit = normalizeLimit(filters.limit, 20);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const where = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT ${this.recommendationColumns()}
      FROM business_recommendations
      ${where}
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        urgency_score DESC,
        impact_score DESC,
        updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapRecommendationRow(row));
  }

  listCriticalRecommendations(input: { limit?: number; offset?: number } = {}) {
    return this.listRecommendations({ status: 'active', priority: 'critical', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  listRestockRecommendations(input: { limit?: number; offset?: number } = {}) {
    return this.listByTypes(['restock_now', 'restock_soon', 'review_stockout'], input);
  }

  listDeadStockRecommendations(input: { limit?: number; offset?: number } = {}) {
    return this.listByTypes(['reduce_dead_stock'], input);
  }

  listCustomerRecommendations(input: { limit?: number; offset?: number } = {}) {
    return this.listByTypes(['reactivate_customer', 'vip_retention', 'customer_followup'], input);
  }

  listSupplierRecommendations(input: { limit?: number; offset?: number } = {}) {
    return this.listByTypes(['buy_from_supplier', 'delay_purchase', 'review_supplier', 'preferred_supplier', 'supplier_risk_review'], input);
  }

  listStaffRecommendations(input: { limit?: number; offset?: number } = {}) {
    return this.listByTypes(['staff_bonus_review', 'staff_training_review', 'target_review'], input);
  }

  dismissRecommendation(id: string): BusinessRecommendationRecord {
    const recommendation = this.findRecommendationByIdPrefix(id);
    if (!recommendation) throw new Error(`Recommendation not found: ${id}`);
    if (recommendation.status !== 'active') return recommendation;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE business_recommendations
      SET status = 'dismissed', updated_at = ?
      WHERE id = ?
    `).run(now, recommendation.id);
    this.recordRecommendationEvent(recommendation.id, 'dismissed', { previousStatus: recommendation.status });
    this.emitRuntimeEvent('business_recommendation.dismissed', 'info', {
      recommendationId: recommendation.id,
      recommendationType: recommendation.recommendationType
    });
    const updated = this.getRecommendation(recommendation.id);
    if (!updated) throw new Error(`Recommendation could not be loaded after dismiss: ${recommendation.id}`);
    return updated;
  }

  convertRecommendationToAssistantPlan(id: string): { recommendation: BusinessRecommendationRecord; plan: AssistantPlanRecord } {
    const recommendation = this.findRecommendationByIdPrefix(id);
    if (!recommendation) throw new Error(`Recommendation not found: ${id}`);
    const planType = this.planTypeForRecommendation(recommendation);
    const plan = this.assistantPlanningService.createPlan({
      planType,
      text: `${recommendation.title}\n${recommendation.summary}`,
      channel: 'in_app',
      userId: null,
      chatId: null,
      context: {
        source: 'business_recommendation',
        recommendationId: recommendation.id,
        recommendationType: recommendation.recommendationType,
        priority: recommendation.priority,
        reason: recommendation.reason,
        suggestedAction: recommendation.suggestedAction,
        sourceForecast: recommendation.sourceForecast,
        noDraftInBI3: true,
        noBusinessExecution: true
      }
    });
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE business_recommendations
      SET status = 'converted_to_plan', updated_at = ?
      WHERE id = ?
    `).run(now, recommendation.id);
    this.recordRecommendationEvent(recommendation.id, 'converted_to_plan', { planId: plan.id, planType });
    this.emitRuntimeEvent('business_recommendation.converted_to_plan', 'info', {
      recommendationId: recommendation.id,
      recommendationType: recommendation.recommendationType,
      planId: plan.id,
      planType
    });
    const updated = this.getRecommendation(recommendation.id);
    if (!updated) throw new Error(`Recommendation could not be loaded after conversion: ${recommendation.id}`);
    return { recommendation: updated, plan };
  }

  getRecommendation(id: string): BusinessRecommendationRecord | null {
    if (!this.tableExists('business_recommendations')) return null;
    const row = db.prepare(`
      SELECT ${this.recommendationColumns()}
      FROM business_recommendations
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRecommendationRow(row) : null;
  }

  findRecommendationByIdPrefix(prefix: string): BusinessRecommendationRecord | null {
    if (!this.tableExists('business_recommendations')) return null;
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${this.recommendationColumns()}
      FROM business_recommendations
      WHERE id LIKE ?
      ORDER BY created_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Recommendation ID prefix is ambiguous');
    return this.mapRecommendationRow(rows[0]);
  }

  private productRestockCandidate(row: ProductForecastRow, input: { title: string; summary: string; urgencyScore: number; recommendationType?: string }): RecommendationCandidate;
  private productRestockCandidate(recommendationType: string, row: ProductForecastRow, input: { title: string; summary: string; urgencyScore: number }): RecommendationCandidate;
  private productRestockCandidate(
    first: string | ProductForecastRow,
    second: ProductForecastRow | { title: string; summary: string; urgencyScore: number; recommendationType?: string },
    third?: { title: string; summary: string; urgencyScore: number }
  ): RecommendationCandidate {
    const recommendationType = typeof first === 'string' ? first : (second as { recommendationType?: string }).recommendationType ?? 'restock_soon';
    const row = typeof first === 'string' ? second as ProductForecastRow : first;
    const input = typeof first === 'string' ? third : second as { title: string; summary: string; urgencyScore: number };
    if (!input) throw new Error('Recommendation input is required');
    const impactScore = clamp(Number(row.forecastQty30d ?? 0) * 8 + Number(row.reorderQtySuggested ?? 0) * 3);
    const urgencyScore = clamp(input.urgencyScore);
    const priority = this.priorityFromSignals(Number(row.stockoutProbability ?? 0), Number(row.stockQty ?? 0), urgencyScore);
    return {
      recommendationType,
      module: 'inventory',
      title: input.title,
      summary: input.summary,
      entityType: 'product',
      entityId: row.productId,
      priority,
      impactScore,
      urgencyScore,
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: Number(row.reorderQtySuggested ?? 0),
      reason: {
        stockQty: row.stockQty,
        daysToStockout: row.daysToStockout,
        stockoutProbability: row.stockoutProbability,
        forecastReason: row.forecastReason
      },
      suggestedAction: {
        action: 'review_restock',
        reorderQtySuggested: row.reorderQtySuggested,
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(priority === 'critical' ? 7 : 14)
    };
  }

  private productDeadStockCandidate(row: ProductForecastRow): RecommendationCandidate {
    const productName = row.productName ?? row.productId;
    const urgencyScore = round(Number(row.deadStockProbability ?? 0) * 100);
    return {
      recommendationType: 'reduce_dead_stock',
      module: 'products',
      title: `مراجعة مخزون راكد: ${productName}`,
      summary: `المنتج ${productName} لديه احتمال ركود مرتفع. راجع خطة تصريف أو تسعير يدوياً بدون تعديل تلقائي.`,
      entityType: 'product',
      entityId: row.productId,
      priority: this.priorityFromUrgency(urgencyScore),
      impactScore: clamp(Number(row.stockQty ?? 0) * 4),
      urgencyScore,
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: Number(row.stockQty ?? 0),
      reason: {
        deadStockProbability: row.deadStockProbability,
        avgDailyQty30d: row.avgDailyQty30d,
        forecastReason: row.forecastReason
      },
      suggestedAction: {
        action: 'review_dead_stock_reduction',
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(21)
    };
  }

  private marketingDeadStockCandidate(row: ProductForecastRow): RecommendationCandidate {
    const productName = row.productName ?? row.productId;
    const urgencyScore = round(Number(row.deadStockProbability ?? 0) * 100);
    return {
      recommendationType: 'campaign_opportunity',
      module: 'marketing',
      title: `فرصة تسويقية للمخزون الراكد: ${productName}`,
      summary: `يمكن مراجعة فرصة حملة أو كوبون للمنتج ${productName}. لا يتم إنشاء حملة ولا إرسال رسائل تلقائياً.`,
      entityType: 'product',
      entityId: row.productId,
      priority: this.priorityFromUrgency(urgencyScore),
      impactScore: clamp(Number(row.stockQty ?? 0) * 3),
      urgencyScore,
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: Number(row.stockQty ?? 0),
      reason: {
        deadStockProbability: row.deadStockProbability,
        stockQty: row.stockQty,
        forecastReason: row.forecastReason
      },
      suggestedAction: {
        action: 'review_campaign_opportunity',
        target: 'dead_stock',
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(21)
    };
  }

  private customerCandidate(type: string, row: CustomerForecastRow, input: { title: string; summary: string; module: string; action: string }): RecommendationCandidate {
    const urgencyScore = round(Number(row.churnRisk ?? 0) * 100);
    return {
      recommendationType: type,
      module: input.module,
      title: input.title,
      summary: input.summary,
      entityType: 'customer',
      entityId: row.customerId,
      priority: this.priorityFromUrgency(urgencyScore),
      impactScore: clamp(Number(row.expectedSpend30d ?? 0) / 50 + urgencyScore * 0.5),
      urgencyScore,
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: Number(row.expectedSpend30d ?? 0),
      reason: {
        segment: row.segment,
        churnRisk: row.churnRisk,
        customerHealthScore: row.customerHealthScore,
        forecastReason: row.forecastReason
      },
      suggestedAction: {
        action: input.action,
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_customer_memory', 'customer_id', row.customerId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(14)
    };
  }

  private customerCampaignCandidate(row: CustomerForecastRow): RecommendationCandidate {
    const name = row.customerName ?? row.customerId;
    const urgencyScore = round(Number(row.churnRisk ?? 0) * 100);
    return {
      recommendationType: 'coupon_opportunity',
      module: 'marketing',
      title: `فرصة كوبون مراجعة: ${name}`,
      summary: `العميل ${name} معرض للتوقف وقد يناسبه عرض يدوي. لا يتم إنشاء كوبون أو رسالة تلقائياً.`,
      entityType: 'customer',
      entityId: row.customerId,
      priority: this.priorityFromUrgency(urgencyScore),
      impactScore: clamp(Number(row.expectedSpend30d ?? 0) / 40 + urgencyScore * 0.4),
      urgencyScore,
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: Number(row.expectedSpend30d ?? 0),
      reason: {
        segment: row.segment,
        churnRisk: row.churnRisk,
        expectedSpend30d: row.expectedSpend30d
      },
      suggestedAction: {
        action: 'review_coupon_opportunity',
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_customer_memory', 'customer_id', row.customerId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(14)
    };
  }

  private supplierCandidate(type: string, module: string, row: SupplierForecastRow, input: { title: string; summary: string; action: string }): RecommendationCandidate {
    const urgencyScore = type.includes('risk')
      ? this.riskUrgency(row.riskLevel)
      : round(Number(row.purchaseRecommendationScore ?? 0) * 100);
    return {
      recommendationType: type,
      module,
      title: input.title,
      summary: input.summary,
      entityType: 'supplier',
      entityId: row.supplierId,
      priority: this.priorityFromUrgency(urgencyScore),
      impactScore: clamp(Number(row.dependencyScore ?? 0) * 100),
      urgencyScore,
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: null,
      reason: {
        riskLevel: row.riskLevel,
        dependencyScore: row.dependencyScore,
        purchaseRecommendationScore: row.purchaseRecommendationScore,
        forecastReason: row.forecastReason
      },
      suggestedAction: {
        action: input.action,
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_supplier_memory', 'supplier_id', row.supplierId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(21)
    };
  }

  private staffCandidate(type: string, row: StaffForecastRow, input: { title: string; summary: string; action: string; urgencyScore: number }): RecommendationCandidate {
    return {
      recommendationType: type,
      module: 'staff',
      title: input.title,
      summary: input.summary,
      entityType: 'staff',
      entityId: row.staffId,
      priority: this.priorityFromUrgency(input.urgencyScore),
      impactScore: clamp(Number(row.sales30d ?? 0) / 100),
      urgencyScore: clamp(input.urgencyScore),
      confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
      estimatedValue: row.commissionForecast === null || row.commissionForecast === undefined ? null : Number(row.commissionForecast),
      reason: {
        performanceTrend: row.performanceTrend,
        performanceRisk: row.performanceRisk,
        targetProbability: row.targetProbability,
        forecastReason: row.forecastReason
      },
      suggestedAction: {
        action: input.action,
        requiresManualReview: true,
        noBusinessExecution: true
      },
      sourceMemory: this.memoryFor('business_staff_memory', 'staff_id', row.staffId),
      sourceForecast: { ...row },
      expiresAt: addDaysIso(30)
    };
  }

  private upsertRecommendation(candidate: RecommendationCandidate) {
    const now = new Date().toISOString();
    const existing = this.findActiveByKey(candidate.recommendationType, candidate.entityType, candidate.entityId);
    if (existing) {
      db.prepare(`
        UPDATE business_recommendations
        SET module = ?, title = ?, summary = ?, priority = ?,
            impact_score = ?, urgency_score = ?, confidence_score = ?,
            estimated_value = ?, reason_json = ?, suggested_action_json = ?,
            source_memory_json = ?, source_forecast_json = ?,
            updated_at = ?, expires_at = ?
        WHERE id = ?
      `).run(
        candidate.module,
        candidate.title,
        candidate.summary,
        candidate.priority,
        candidate.impactScore,
        candidate.urgencyScore,
        candidate.confidenceScore,
        candidate.estimatedValue,
        JSON.stringify(candidate.reason),
        JSON.stringify(candidate.suggestedAction),
        JSON.stringify(candidate.sourceMemory),
        JSON.stringify(candidate.sourceForecast),
        now,
        candidate.expiresAt,
        existing.id
      );
      this.recordRecommendationEvent(existing.id, 'updated', { recommendationType: candidate.recommendationType, priority: candidate.priority });
      return existing.id;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO business_recommendations (
        id, recommendation_type, module, title, summary,
        entity_type, entity_id, priority, impact_score, urgency_score,
        confidence_score, estimated_value, reason_json, suggested_action_json,
        source_memory_json, source_forecast_json, status, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      id,
      candidate.recommendationType,
      candidate.module,
      candidate.title,
      candidate.summary,
      candidate.entityType,
      candidate.entityId,
      candidate.priority,
      candidate.impactScore,
      candidate.urgencyScore,
      candidate.confidenceScore,
      candidate.estimatedValue,
      JSON.stringify(candidate.reason),
      JSON.stringify(candidate.suggestedAction),
      JSON.stringify(candidate.sourceMemory),
      JSON.stringify(candidate.sourceForecast),
      now,
      now,
      candidate.expiresAt
    );
    this.recordRecommendationEvent(id, 'created', { recommendationType: candidate.recommendationType, priority: candidate.priority });
    return id;
  }

  private findActiveByKey(recommendationType: string, entityType: string | null, entityId: string | null) {
    const row = db.prepare(`
      SELECT id
      FROM business_recommendations
      WHERE status = 'active'
        AND recommendation_type = ?
        AND COALESCE(entity_type, '') = COALESCE(?, '')
        AND COALESCE(entity_id, '') = COALESCE(?, '')
      ORDER BY created_at DESC
      LIMIT 1
    `).get(recommendationType, entityType, entityId) as { id?: string } | undefined;
    return row?.id ? { id: String(row.id) } : null;
  }

  private listByTypes(types: string[], input: { limit?: number; offset?: number } = {}) {
    if (!this.tableExists('business_recommendations') || !types.length) return [];
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    const placeholders = types.map(() => '?').join(', ');
    const rows = db.prepare(`
      SELECT ${this.recommendationColumns()}
      FROM business_recommendations
      WHERE status = 'active' AND recommendation_type IN (${placeholders})
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        urgency_score DESC,
        impact_score DESC,
        updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...types, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapRecommendationRow(row));
  }

  private productForecastRows(sql: string): ProductForecastRow[] {
    try {
      return db.prepare(sql).all() as ProductForecastRow[];
    } catch {
      return [];
    }
  }

  private customerForecastRows(sql: string): CustomerForecastRow[] {
    try {
      return db.prepare(sql).all() as CustomerForecastRow[];
    } catch {
      return [];
    }
  }

  private supplierForecastRows(sql: string): SupplierForecastRow[] {
    try {
      return db.prepare(sql).all() as SupplierForecastRow[];
    } catch {
      return [];
    }
  }

  private staffForecastRows(sql: string): StaffForecastRow[] {
    try {
      return db.prepare(sql).all() as StaffForecastRow[];
    } catch {
      return [];
    }
  }

  private priorityFromSignals(stockoutProbability: number, stockQty: number, urgencyScore: number): BusinessRecommendationPriority {
    if (stockoutProbability >= 0.9 || stockQty <= 0) return 'critical';
    return this.priorityFromUrgency(urgencyScore);
  }

  private priorityFromUrgency(urgencyScore: number): BusinessRecommendationPriority {
    if (urgencyScore >= 80) return 'high';
    if (urgencyScore >= 50) return 'medium';
    return 'low';
  }

  private urgencyFromDays(daysToStockout: number) {
    if (daysToStockout <= 7) return 90;
    if (daysToStockout <= 14) return 70;
    if (daysToStockout <= 30) return 45;
    return 20;
  }

  private riskUrgency(riskLevel: string | null) {
    const risk = String(riskLevel ?? '').toLowerCase();
    if (risk === 'critical') return 95;
    if (risk === 'high') return 85;
    if (risk === 'medium') return 55;
    if (risk === 'low') return 25;
    return 35;
  }

  private planTypeForRecommendation(recommendation: BusinessRecommendationRecord) {
    if (['restock_now', 'restock_soon', 'review_stockout'].includes(recommendation.recommendationType)) return 'inventory.plan_reorder';
    if (['buy_from_supplier', 'delay_purchase', 'review_supplier', 'preferred_supplier', 'supplier_risk_review'].includes(recommendation.recommendationType)) return 'purchase.plan_supplier_order';
    if (['reduce_dead_stock'].includes(recommendation.recommendationType)) return 'products.plan_dead_stock';
    if (['reactivate_customer', 'vip_retention', 'customer_followup', 'campaign_opportunity', 'coupon_opportunity'].includes(recommendation.recommendationType)) return 'marketing.plan_campaign';
    if (['staff_bonus_review', 'staff_training_review', 'target_review'].includes(recommendation.recommendationType)) return 'staff.plan_performance';
    return 'finance.plan_cash_summary';
  }

  private memoryFor(tableName: string, idColumn: string, id: string | null): Record<string, unknown> {
    if (!id || !this.tableExists(tableName)) return {};
    try {
      const row = db.prepare(`SELECT * FROM ${tableName} WHERE ${idColumn} = ? LIMIT 1`).get(id) as Record<string, unknown> | undefined;
      return row ?? {};
    } catch {
      return {};
    }
  }

  private recommendationColumns() {
    return `
      id,
      recommendation_type as recommendationType,
      module,
      title,
      summary,
      entity_type as entityType,
      entity_id as entityId,
      priority,
      impact_score as impactScore,
      urgency_score as urgencyScore,
      confidence_score as confidenceScore,
      estimated_value as estimatedValue,
      reason_json as reasonJson,
      suggested_action_json as suggestedActionJson,
      source_memory_json as sourceMemoryJson,
      source_forecast_json as sourceForecastJson,
      status,
      created_at as createdAt,
      updated_at as updatedAt,
      expires_at as expiresAt
    `;
  }

  private mapRecommendationRow(row: Record<string, unknown>): BusinessRecommendationRecord {
    return {
      id: String(row.id),
      recommendationType: String(row.recommendationType),
      module: String(row.module) as AssistantModule | 'supplier',
      title: String(row.title),
      summary: String(row.summary),
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      priority: String(row.priority) as BusinessRecommendationPriority,
      impactScore: Number(row.impactScore ?? 0),
      urgencyScore: Number(row.urgencyScore ?? 0),
      confidenceScore: Number(row.confidenceScore ?? 0),
      estimatedValue: row.estimatedValue === null || row.estimatedValue === undefined ? null : Number(row.estimatedValue),
      reason: this.parseRecord(row.reasonJson),
      suggestedAction: this.parseRecord(row.suggestedActionJson),
      sourceMemory: this.parseRecord(row.sourceMemoryJson),
      sourceForecast: this.parseRecord(row.sourceForecastJson),
      status: String(row.status) as BusinessRecommendationStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private parseRecord(value: unknown): Record<string, unknown> {
    if (!value) return {};
    try {
      const parsed = JSON.parse(String(value));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }

  private recordRecommendationEvent(recommendationId: string, eventType: string, details: Record<string, unknown> = {}) {
    if (!this.tableExists('business_recommendation_events')) return;
    db.prepare(`
      INSERT INTO business_recommendation_events (id, recommendation_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), recommendationId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_recommendation_snapshots')) return { id: null, createdAt: null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_recommendation_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.recommendation',
      aggregateType: 'business_recommendation',
      severity
    });
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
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
      const value = row?.value;
      return value === null || value === undefined || value === '' ? null : String(value);
    } catch {
      return null;
    }
  }
}
