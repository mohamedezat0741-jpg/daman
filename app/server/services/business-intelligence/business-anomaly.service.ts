import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';

export type BusinessAnomalySeverity = 'critical' | 'high' | 'medium' | 'low';
export type BusinessAnomalyStatus = 'active' | 'acknowledged' | 'resolved' | 'dismissed' | 'expired';

export interface BusinessAnomalyRecord {
  id: string;
  anomalyType: string;
  module: string;
  severity: BusinessAnomalySeverity;
  entityType: string | null;
  entityId: string | null;
  title: string;
  summary: string;
  baselineValue: number | null;
  currentValue: number | null;
  deltaPercent: number | null;
  confidenceScore: number;
  explanation: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  sourceMemory: Record<string, unknown>;
  sourceForecast: Record<string, unknown>;
  sourceRecommendation: Record<string, unknown>;
  status: BusinessAnomalyStatus;
  firstDetectedAt: string;
  lastDetectedAt: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessAnomalyFilters {
  anomalyType?: string | null;
  module?: string | null;
  severity?: BusinessAnomalySeverity | null;
  status?: BusinessAnomalyStatus | null;
  entityType?: string | null;
  limit?: number;
  offset?: number;
}

export interface BusinessAnomalySummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  newCount: number;
  inventoryCount: number;
  salesCount: number;
  customerCount: number;
  supplierCount: number;
  staffCount: number;
  latestDetectedAt: string | null;
  topAnomalies: BusinessAnomalyRecord[];
}

export interface BusinessAnomalyRebuildResult {
  inventoryAnomalies: number;
  salesAnomalies: number;
  customerAnomalies: number;
  supplierAnomalies: number;
  staffAnomalies: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

type AnomalyCandidate = {
  anomalyType: string;
  module: string;
  severity: BusinessAnomalySeverity;
  entityType: string | null;
  entityId: string | null;
  title: string;
  summary: string;
  baselineValue: number | null;
  currentValue: number | null;
  deltaPercent: number | null;
  confidenceScore: number;
  explanation: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  sourceMemory: Record<string, unknown>;
  sourceForecast: Record<string, unknown>;
  sourceRecommendation: Record<string, unknown>;
  expiresAt: string | null;
};

type ProductForecastRow = {
  productId: string;
  productName: string | null;
  stockQty: number;
  avgDailyQty30d: number;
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

function deltaPercent(current: number, baseline: number) {
  if (!Number.isFinite(current) || !Number.isFinite(baseline) || baseline === 0) return null;
  return round(((current - baseline) / Math.abs(baseline)) * 100);
}

export class BusinessAnomalyService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildAllAnomalies(): BusinessAnomalyRebuildResult {
    this.emitRuntimeEvent('business_anomaly.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const inventoryAnomalies = this.detectInventoryAnomalies();
        const salesAnomalies = this.detectSalesAnomalies();
        const customerAnomalies = this.detectCustomerAnomalies();
        const supplierAnomalies = this.detectSupplierAnomalies();
        const staffAnomalies = this.detectStaffAnomalies();
        const summary = this.getAnomalySummary();
        const snapshot = this.recordSnapshot('all', {
          inventoryAnomalies,
          salesAnomalies,
          customerAnomalies,
          supplierAnomalies,
          staffAnomalies,
          activeCount: summary.activeCount,
          criticalCount: summary.criticalCount,
          highCount: summary.highCount,
          latestDetectedAt: summary.latestDetectedAt
        });

        return {
          inventoryAnomalies,
          salesAnomalies,
          customerAnomalies,
          supplierAnomalies,
          staffAnomalies,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.emitRuntimeEvent('business_anomaly.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      this.emitRuntimeEvent('business_anomaly.rebuild_failed', 'warning', {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  detectInventoryAnomalies(): number {
    if (!this.tableExists('business_anomalies') || !this.tableExists('business_product_forecasts')) return 0;
    let count = 0;
    const rows = this.productForecastRows(`
      SELECT
        product_id as productId,
        product_name as productName,
        stock_qty as stockQty,
        avg_daily_qty_30d as avgDailyQty30d,
        days_to_stockout as daysToStockout,
        reorder_qty_suggested as reorderQtySuggested,
        dead_stock_probability as deadStockProbability,
        stockout_probability as stockoutProbability,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_product_forecasts
      ORDER BY stockout_probability DESC, dead_stock_probability DESC
    `);

    for (const row of rows) {
      const productName = row.productName ?? row.productId;
      const stockQty = Number(row.stockQty ?? 0);
      const stockoutProbability = Number(row.stockoutProbability ?? 0);
      const deadStockProbability = Number(row.deadStockProbability ?? 0);

      if (stockoutProbability >= 0.9 && stockQty <= 0) {
        const sourceRecommendation = this.recommendationFor('product', row.productId, ['restock_now', 'review_stockout']);
        this.upsertAnomaly({
          anomalyType: 'inventory_stockout_spike',
          module: 'inventory',
          severity: 'critical',
          entityType: 'product',
          entityId: row.productId,
          title: `نفاد مخزون مؤكد: ${productName}`,
          summary: `المنتج ${productName} نفد أو يساوي صفر مع احتمال نفاد مرتفع. هذه قراءة فقط ولا تنشئ طلب شراء.`,
          baselineValue: row.avgDailyQty30d,
          currentValue: stockQty,
          deltaPercent: null,
          confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
          explanation: {
            stockQty,
            stockoutProbability,
            daysToStockout: row.daysToStockout,
            forecastReason: row.forecastReason
          },
          recommendedAction: {
            action: 'review_stockout',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
          sourceForecast: { ...row },
          sourceRecommendation,
          expiresAt: addDaysIso(7)
        });
        count += 1;
      }

      if (deadStockProbability >= 0.9) {
        const sourceRecommendation = this.recommendationFor('product', row.productId, ['reduce_dead_stock', 'campaign_opportunity']);
        this.upsertAnomaly({
          anomalyType: 'dead_stock_cluster',
          module: 'inventory',
          severity: this.severityFromRecommendation(sourceRecommendation, 'high'),
          entityType: 'product',
          entityId: row.productId,
          title: `مخزون راكد عالي الاحتمال: ${productName}`,
          summary: `المنتج ${productName} لديه احتمال ركود مرتفع. لا يتم تعديل السعر أو إنشاء حملة تلقائيًا.`,
          baselineValue: row.avgDailyQty30d,
          currentValue: deadStockProbability,
          deltaPercent: null,
          confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
          explanation: {
            deadStockProbability,
            avgDailyQty30d: row.avgDailyQty30d,
            stockQty,
            forecastReason: row.forecastReason
          },
          recommendedAction: {
            action: 'review_dead_stock',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
          sourceForecast: { ...row },
          sourceRecommendation,
          expiresAt: addDaysIso(21)
        });
        count += 1;
      }
    }

    if (this.tableExists('business_recommendations')) {
      const pressure = this.row<{ criticalCount: number; highCount: number; totalCount: number }>(`
        SELECT
          SUM(CASE WHEN priority = 'critical' THEN 1 ELSE 0 END) as criticalCount,
          SUM(CASE WHEN priority = 'high' THEN 1 ELSE 0 END) as highCount,
          COUNT(1) as totalCount
        FROM business_recommendations
        WHERE status = 'active'
          AND recommendation_type IN ('restock_now', 'restock_soon', 'review_stockout')
      `);
      const total = Number(pressure?.totalCount ?? 0);
      const critical = Number(pressure?.criticalCount ?? 0);
      const high = Number(pressure?.highCount ?? 0);
      if (total >= 5 || critical >= 2 || critical + high >= 4) {
        this.upsertAnomaly({
          anomalyType: 'high_restock_pressure',
          module: 'inventory',
          severity: critical >= 2 ? 'critical' : 'high',
          entityType: 'module',
          entityId: 'inventory',
          title: 'ضغط إعادة طلب مرتفع',
          summary: `يوجد ${total} توصيات إعادة طلب نشطة، منها ${critical} حرجة و${high} عالية. لا يتم إنشاء طلب شراء تلقائيًا.`,
          baselineValue: null,
          currentValue: total,
          deltaPercent: null,
          confidenceScore: 78,
          explanation: { total, critical, high },
          recommendedAction: {
            action: 'review_restock_pressure',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: {},
          sourceForecast: {},
          sourceRecommendation: { total, critical, high },
          expiresAt: addDaysIso(7)
        });
        count += 1;
      }
    }

    return count;
  }

  detectSalesAnomalies(): number {
    if (!this.tableExists('business_anomalies') || !this.tableExists('sales')) return 0;
    let count = 0;

    const activity = this.row<{ total7: number; count7: number; total30: number; count30: number }>(`
      SELECT
        COALESCE(SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN total ELSE 0 END), 0) as total7,
        COALESCE(SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END), 0) as count7,
        COALESCE(SUM(total), 0) as total30,
        COUNT(1) as count30
      FROM sales
      WHERE status = 'posted'
        AND created_at >= datetime('now', '-30 days')
    `);

    const total30 = Number(activity?.total30 ?? 0);
    const total7 = Number(activity?.total7 ?? 0);
    const count30 = Number(activity?.count30 ?? 0);
    const expected7 = round((total30 / 30) * 7);
    if (count30 >= 4 && total30 > 0 && total7 < expected7 * 0.5) {
      this.upsertAnomaly({
        anomalyType: 'low_sales_activity',
        module: 'sales',
        severity: 'medium',
        entityType: 'module',
        entityId: 'sales',
        title: 'انخفاض نشاط المبيعات',
        summary: `مبيعات آخر 7 أيام أقل من نصف المتوسط المتوقع من آخر 30 يوم. قراءة فقط بدون أي إجراء.`,
        baselineValue: expected7,
        currentValue: total7,
        deltaPercent: deltaPercent(total7, expected7),
        confidenceScore: count30 >= 10 ? 75 : 55,
        explanation: {
          total7,
          total30,
          expected7,
          count7: activity?.count7 ?? 0,
          count30
        },
        recommendedAction: {
          action: 'review_sales_activity',
          requiresManualReview: true,
          noBusinessExecution: true
        },
        sourceMemory: {},
        sourceForecast: {},
        sourceRecommendation: {},
        expiresAt: addDaysIso(14)
      });
      count += 1;
    }

    if (!this.tableExists('sale_items')) return count;

    const productRows = this.rows<{
      productId: string;
      productName: string | null;
      qty7: number;
      qty30: number;
      prevQty: number;
    }>(`
      SELECT
        si.product_id as productId,
        MAX(si.name_snapshot) as productName,
        COALESCE(SUM(CASE WHEN s.created_at >= datetime('now', '-7 days') THEN si.qty ELSE 0 END), 0) as qty7,
        COALESCE(SUM(si.qty), 0) as qty30,
        COALESCE(SUM(CASE WHEN s.created_at < datetime('now', '-7 days') THEN si.qty ELSE 0 END), 0) as prevQty
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.status = 'posted'
        AND s.created_at >= datetime('now', '-30 days')
      GROUP BY si.product_id
      HAVING qty30 >= 2
      ORDER BY qty30 DESC
      LIMIT 100
    `);

    for (const row of productRows) {
      const qty7 = Number(row.qty7 ?? 0);
      const qty30 = Number(row.qty30 ?? 0);
      const previousQty = Number(row.prevQty ?? 0);
      const avgWeekly = round((qty30 / 30) * 7);
      const name = row.productName ?? row.productId;

      if (qty7 >= 2 && avgWeekly > 0 && qty7 >= avgWeekly * 2.5) {
        this.upsertAnomaly({
          anomalyType: 'product_sales_spike',
          module: 'sales',
          severity: qty7 >= avgWeekly * 4 ? 'high' : 'medium',
          entityType: 'product',
          entityId: row.productId,
          title: `ارتفاع مبيعات مفاجئ: ${name}`,
          summary: `مبيعات ${name} خلال آخر 7 أيام أعلى من متوسطه الحديث بشكل واضح. لا يتم تعديل مخزون أو سعر.`,
          baselineValue: avgWeekly,
          currentValue: qty7,
          deltaPercent: deltaPercent(qty7, avgWeekly),
          confidenceScore: qty30 >= 10 ? 72 : 58,
          explanation: { qty7, qty30, avgWeekly },
          recommendedAction: {
            action: 'review_product_sales_spike',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
          sourceForecast: this.forecastFor('business_product_forecasts', 'product_id', row.productId),
          sourceRecommendation: this.recommendationFor('product', row.productId, ['restock_now', 'restock_soon', 'review_stockout']),
          expiresAt: addDaysIso(7)
        });
        count += 1;
      }

      if (previousQty >= 3 && qty7 <= 0) {
        this.upsertAnomaly({
          anomalyType: 'product_sales_drop',
          module: 'sales',
          severity: previousQty >= 10 ? 'high' : 'medium',
          entityType: 'product',
          entityId: row.productId,
          title: `توقف حركة منتج: ${name}`,
          summary: `المنتج ${name} كان يتحرك خلال آخر 30 يوم ثم توقف في آخر 7 أيام. لا يتم إنشاء حملة أو تعديل سعر تلقائيًا.`,
          baselineValue: previousQty,
          currentValue: qty7,
          deltaPercent: deltaPercent(qty7, previousQty),
          confidenceScore: previousQty >= 10 ? 70 : 55,
          explanation: { qty7, previousQty, qty30 },
          recommendedAction: {
            action: 'review_product_sales_drop',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_product_memory', 'product_id', row.productId),
          sourceForecast: this.forecastFor('business_product_forecasts', 'product_id', row.productId),
          sourceRecommendation: this.recommendationFor('product', row.productId, ['reduce_dead_stock', 'campaign_opportunity']),
          expiresAt: addDaysIso(14)
        });
        count += 1;
      }
    }

    return count;
  }

  detectCustomerAnomalies(): number {
    if (!this.tableExists('business_anomalies') || !this.tableExists('business_customer_forecasts')) return 0;
    let count = 0;
    const rows = this.customerForecastRows(`
      SELECT
        customer_id as customerId,
        customer_name as customerName,
        segment,
        last_sale_at as lastSaleAt,
        churn_risk as churnRisk,
        expected_spend_30d as expectedSpend30d,
        customer_health_score as customerHealthScore,
        forecast_confidence as forecastConfidence,
        forecast_reason as forecastReason
      FROM business_customer_forecasts
      ORDER BY churn_risk DESC, expected_spend_30d DESC
    `);

    for (const row of rows) {
      const churnRisk = Number(row.churnRisk ?? 0);
      const segment = String(row.segment ?? '').toLowerCase();
      const memory = this.memoryFor('business_customer_memory', 'customer_id', row.customerId);
      const totalSales = Number(memory.total_sales ?? memory.totalSales ?? 0);
      const highValue = segment === 'vip' || totalSales >= 10000;
      if (highValue && churnRisk >= 0.7) {
        const sourceRecommendation = this.recommendationFor('customer', row.customerId, ['reactivate_customer', 'vip_retention']);
        this.upsertAnomaly({
          anomalyType: 'vip_churn_risk',
          module: 'sales',
          severity: churnRisk >= 0.8 ? 'high' : 'medium',
          entityType: 'customer',
          entityId: row.customerId,
          title: `خطر توقف عميل مهم: ${row.customerName ?? row.customerId}`,
          summary: `عميل عالي القيمة لديه خطر توقف مرتفع. لا يتم إنشاء حملة أو إرسال WhatsApp تلقائيًا.`,
          baselineValue: null,
          currentValue: churnRisk,
          deltaPercent: null,
          confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
          explanation: {
            segment: row.segment,
            churnRisk,
            customerHealthScore: row.customerHealthScore,
            totalSales,
            forecastReason: row.forecastReason
          },
          recommendedAction: {
            action: 'review_vip_churn',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: memory,
          sourceForecast: { ...row },
          sourceRecommendation,
          expiresAt: addDaysIso(14)
        });
        count += 1;
      }
    }

    if (this.tableExists('business_customer_memory')) {
      const summary = this.row<{ dormantCount: number; totalCount: number }>(`
        SELECT
          SUM(CASE WHEN status = 'dormant' THEN 1 ELSE 0 END) as dormantCount,
          COUNT(1) as totalCount
        FROM business_customer_memory
      `);
      const dormant = Number(summary?.dormantCount ?? 0);
      const total = Number(summary?.totalCount ?? 0);
      const ratio = total > 0 ? dormant / total : 0;
      if (total >= 5 && dormant >= 3 && ratio >= 0.6) {
        this.upsertAnomaly({
          anomalyType: 'dormant_growth',
          module: 'sales',
          severity: ratio >= 0.8 ? 'high' : 'medium',
          entityType: 'module',
          entityId: 'customers',
          title: 'نسبة عملاء خاملين مرتفعة',
          summary: `عدد العملاء الخاملين ${dormant} من أصل ${total}. لا يتم إنشاء حملة تلقائيًا.`,
          baselineValue: total,
          currentValue: dormant,
          deltaPercent: round(ratio * 100),
          confidenceScore: 55,
          explanation: { dormant, total, ratio: round(ratio) },
          recommendedAction: {
            action: 'review_dormant_customers',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: { dormant, total },
          sourceForecast: {},
          sourceRecommendation: {},
          expiresAt: addDaysIso(21)
        });
        count += 1;
      }
    }

    return count;
  }

  detectSupplierAnomalies(): number {
    if (!this.tableExists('business_anomalies') || !this.tableExists('business_supplier_forecasts')) return 0;
    let count = 0;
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
      ORDER BY dependency_score DESC, purchase_recommendation_score ASC
    `);

    for (const row of rows) {
      const dependencyScore = Number(row.dependencyScore ?? 0);
      const purchaseScore = Number(row.purchaseRecommendationScore ?? 0);
      const risk = String(row.riskLevel ?? 'unknown').toLowerCase();
      const name = row.supplierName ?? row.supplierId;

      if (dependencyScore >= 0.8) {
        const sourceRecommendation = this.recommendationFor('supplier', row.supplierId, ['review_supplier', 'supplier_risk_review']);
        this.upsertAnomaly({
          anomalyType: 'supplier_dependency_risk',
          module: 'suppliers',
          severity: 'high',
          entityType: 'supplier',
          entityId: row.supplierId,
          title: `اعتماد مرتفع على مورد: ${name}`,
          summary: `درجة الاعتماد على المورد ${name} مرتفعة. لا يتم إنشاء طلب شراء تلقائيًا.`,
          baselineValue: 0.8,
          currentValue: dependencyScore,
          deltaPercent: deltaPercent(dependencyScore, 0.8),
          confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
          explanation: {
            dependencyScore,
            riskLevel: row.riskLevel,
            purchaseRecommendationScore: purchaseScore,
            forecastReason: row.forecastReason
          },
          recommendedAction: {
            action: 'review_supplier_dependency',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_supplier_memory', 'supplier_id', row.supplierId),
          sourceForecast: { ...row },
          sourceRecommendation,
          expiresAt: addDaysIso(21)
        });
        count += 1;
      }

      if (risk === 'high' || risk === 'critical' || purchaseScore <= 0.25) {
        const severity: BusinessAnomalySeverity = risk === 'critical' || purchaseScore <= 0.15 ? 'high' : 'medium';
        const sourceRecommendation = this.recommendationFor('supplier', row.supplierId, ['delay_purchase', 'review_supplier', 'supplier_risk_review']);
        this.upsertAnomaly({
          anomalyType: 'supplier_low_recommendation',
          module: 'suppliers',
          severity,
          entityType: 'supplier',
          entityId: row.supplierId,
          title: `مورد يحتاج مراجعة: ${name}`,
          summary: `المورد ${name} لديه مخاطرة أو درجة توصية شراء منخفضة. لا يتم إنشاء طلب شراء تلقائيًا.`,
          baselineValue: 0.3,
          currentValue: purchaseScore,
          deltaPercent: deltaPercent(purchaseScore, 0.3),
          confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
          explanation: {
            riskLevel: row.riskLevel,
            dependencyScore,
            purchaseRecommendationScore: purchaseScore,
            forecastReason: row.forecastReason
          },
          recommendedAction: {
            action: 'review_supplier_risk',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_supplier_memory', 'supplier_id', row.supplierId),
          sourceForecast: { ...row },
          sourceRecommendation,
          expiresAt: addDaysIso(21)
        });
        count += 1;
      }
    }

    return count;
  }

  detectStaffAnomalies(): number {
    if (!this.tableExists('business_anomalies') || !this.tableExists('business_staff_forecasts')) return 0;
    let count = 0;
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
      ORDER BY performance_risk DESC
    `);

    for (const row of rows) {
      const risk = Number(row.performanceRisk ?? 0);
      const trend = String(row.performanceTrend ?? '').toLowerCase();
      if (trend === 'low' || risk >= 0.7) {
        const name = row.staffName ?? row.staffId;
        const sourceRecommendation = this.recommendationFor('staff', row.staffId, ['staff_training_review', 'target_review']);
        this.upsertAnomaly({
          anomalyType: 'staff_performance_drop',
          module: 'staff',
          severity: risk >= 0.8 ? 'high' : 'medium',
          entityType: 'staff',
          entityId: row.staffId,
          title: `أداء موظف يحتاج مراجعة: ${name}`,
          summary: `أداء ${name} يظهر خطرًا أو اتجاهًا منخفضًا. لا يتم تعديل أهداف أو عمولات تلقائيًا.`,
          baselineValue: null,
          currentValue: risk,
          deltaPercent: null,
          confidenceScore: round(Number(row.forecastConfidence ?? 0) * 100),
          explanation: {
            performanceTrend: row.performanceTrend,
            performanceRisk: risk,
            targetProbability: row.targetProbability,
            sales30d: row.sales30d,
            forecastReason: row.forecastReason
          },
          recommendedAction: {
            action: 'review_staff_performance',
            requiresManualReview: true,
            noBusinessExecution: true
          },
          sourceMemory: this.memoryFor('business_staff_memory', 'staff_id', row.staffId),
          sourceForecast: { ...row },
          sourceRecommendation,
          expiresAt: addDaysIso(30)
        });
        count += 1;
      }
    }

    if (this.tableExists('business_staff_memory')) {
      const staffRows = this.rows<{ staffId: string; staffName: string | null; totalSales30d: number }>(`
        SELECT staff_id as staffId, name as staffName, COALESCE(total_sales_30d, 0) as totalSales30d
        FROM business_staff_memory
        WHERE COALESCE(total_sales_30d, 0) > 0
        ORDER BY total_sales_30d DESC
      `);
      const totalSales = staffRows.reduce((sum, row) => sum + Number(row.totalSales30d ?? 0), 0);
      const top = staffRows[0] ?? null;
      if (top && staffRows.length > 1 && totalSales > 0) {
        const share = Number(top.totalSales30d ?? 0) / totalSales;
        if (share >= 0.75) {
          this.upsertAnomaly({
            anomalyType: 'staff_single_point_dependency',
            module: 'staff',
            severity: share >= 0.85 ? 'high' : 'medium',
            entityType: 'staff',
            entityId: top.staffId,
            title: `اعتماد مبيعات مرتفع على موظف: ${top.staffName ?? top.staffId}`,
            summary: `موظف واحد يمثل ${round(share * 100)}% من مبيعات آخر 30 يوم. قراءة فقط ولا تغير الأهداف.`,
            baselineValue: totalSales,
            currentValue: Number(top.totalSales30d ?? 0),
            deltaPercent: round(share * 100),
            confidenceScore: 70,
            explanation: {
              staffCount: staffRows.length,
              totalSales,
              topSales: top.totalSales30d,
              share: round(share)
            },
            recommendedAction: {
              action: 'review_staff_dependency',
              requiresManualReview: true,
              noBusinessExecution: true
            },
            sourceMemory: this.memoryFor('business_staff_memory', 'staff_id', top.staffId),
            sourceForecast: this.forecastFor('business_staff_forecasts', 'staff_id', top.staffId),
            sourceRecommendation: this.recommendationFor('staff', top.staffId, ['target_review', 'staff_training_review']),
            expiresAt: addDaysIso(30)
          });
          count += 1;
        }
      }
    }

    return count;
  }

  getAnomalySummary(): BusinessAnomalySummary {
    if (!this.tableExists('business_anomalies')) {
      return {
        updatedAt: null,
        activeCount: 0,
        criticalCount: 0,
        highCount: 0,
        mediumCount: 0,
        lowCount: 0,
        newCount: 0,
        inventoryCount: 0,
        salesCount: 0,
        customerCount: 0,
        supplierCount: 0,
        staffCount: 0,
        latestDetectedAt: null,
        topAnomalies: []
      };
    }

    return {
      updatedAt: this.stringValue('SELECT MAX(updated_at) as value FROM business_anomalies'),
      activeCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active'"),
      criticalCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND severity = 'critical'"),
      highCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND severity = 'high'"),
      mediumCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND severity = 'medium'"),
      lowCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND severity = 'low'"),
      newCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND first_detected_at >= datetime('now', '-1 day')"),
      inventoryCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND module = 'inventory'"),
      salesCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND module = 'sales'"),
      customerCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND anomaly_type IN ('vip_churn_risk','dormant_growth')"),
      supplierCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND module = 'suppliers'"),
      staffCount: this.scalar("SELECT COUNT(1) as value FROM business_anomalies WHERE status = 'active' AND module = 'staff'"),
      latestDetectedAt: this.stringValue("SELECT MAX(last_detected_at) as value FROM business_anomalies WHERE status = 'active'"),
      topAnomalies: this.listAnomalies({ status: 'active', limit: 5 })
    };
  }

  listAnomalies(filters: BusinessAnomalyFilters = {}): BusinessAnomalyRecord[] {
    if (!this.tableExists('business_anomalies')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.anomalyType) {
      clauses.push('anomaly_type = ?');
      params.push(filters.anomalyType);
    }
    if (filters.module) {
      clauses.push('module = ?');
      params.push(filters.module);
    }
    if (filters.severity) {
      clauses.push('severity = ?');
      params.push(filters.severity);
    }
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.entityType) {
      clauses.push('entity_type = ?');
      params.push(filters.entityType);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = normalizeLimit(filters.limit, 20);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const rows = db.prepare(`
      SELECT ${this.anomalyColumns()}
      FROM business_anomalies
      ${where}
      ORDER BY
        CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        last_detected_at DESC,
        updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapAnomalyRow(row));
  }

  listCriticalAnomalies(input: { limit?: number; offset?: number } = {}) {
    return this.listAnomalies({ status: 'active', severity: 'critical', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  listInventoryAnomalies(input: { limit?: number; offset?: number } = {}) {
    return this.listAnomalies({ status: 'active', module: 'inventory', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  listSalesAnomalies(input: { limit?: number; offset?: number } = {}) {
    return this.listAnomalies({ status: 'active', module: 'sales', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  listCustomerAnomalies(input: { limit?: number; offset?: number } = {}) {
    if (!this.tableExists('business_anomalies')) return [];
    const limit = normalizeLimit(input.limit, 10);
    const offset = Math.max(0, Number(input.offset ?? 0));
    const rows = db.prepare(`
      SELECT ${this.anomalyColumns()}
      FROM business_anomalies
      WHERE status = 'active' AND anomaly_type IN ('vip_churn_risk','dormant_growth')
      ORDER BY
        CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        last_detected_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapAnomalyRow(row));
  }

  listSupplierAnomalies(input: { limit?: number; offset?: number } = {}) {
    return this.listAnomalies({ status: 'active', module: 'suppliers', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  listStaffAnomalies(input: { limit?: number; offset?: number } = {}) {
    return this.listAnomalies({ status: 'active', module: 'staff', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  acknowledgeAnomaly(id: string): BusinessAnomalyRecord {
    const anomaly = this.findAnomalyByIdPrefix(id);
    if (!anomaly) throw new Error(`Anomaly not found: ${id}`);
    if (anomaly.status !== 'active') return anomaly;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE business_anomalies
      SET status = 'acknowledged', updated_at = ?
      WHERE id = ?
    `).run(now, anomaly.id);
    this.recordAnomalyEvent(anomaly.id, 'acknowledged', { previousStatus: anomaly.status });
    this.emitRuntimeEvent('business_anomaly.acknowledged', 'info', {
      anomalyId: anomaly.id,
      anomalyType: anomaly.anomalyType,
      severity: anomaly.severity
    }, anomaly.id);
    const updated = this.getAnomaly(anomaly.id);
    if (!updated) throw new Error(`Anomaly could not be loaded after acknowledge: ${anomaly.id}`);
    return updated;
  }

  dismissAnomaly(id: string): BusinessAnomalyRecord {
    const anomaly = this.findAnomalyByIdPrefix(id);
    if (!anomaly) throw new Error(`Anomaly not found: ${id}`);
    if (anomaly.status === 'dismissed') return anomaly;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE business_anomalies
      SET status = 'dismissed', updated_at = ?
      WHERE id = ?
    `).run(now, anomaly.id);
    this.recordAnomalyEvent(anomaly.id, 'dismissed', { previousStatus: anomaly.status });
    this.emitRuntimeEvent('business_anomaly.dismissed', 'info', {
      anomalyId: anomaly.id,
      anomalyType: anomaly.anomalyType,
      severity: anomaly.severity
    }, anomaly.id);
    const updated = this.getAnomaly(anomaly.id);
    if (!updated) throw new Error(`Anomaly could not be loaded after dismiss: ${anomaly.id}`);
    return updated;
  }

  convertAnomalyToRecommendation(id: string): { anomaly: BusinessAnomalyRecord; recommendationId: string } {
    const anomaly = this.findAnomalyByIdPrefix(id);
    if (!anomaly) throw new Error(`Anomaly not found: ${id}`);
    if (!this.tableExists('business_recommendations')) throw new Error('business_recommendations table is unavailable');
    const recommendationId = this.upsertRecommendationFromAnomaly(anomaly);
    this.recordAnomalyEvent(anomaly.id, 'converted_to_recommendation', { recommendationId });
    this.emitRuntimeEvent('business_anomaly.converted_to_recommendation', 'info', {
      anomalyId: anomaly.id,
      anomalyType: anomaly.anomalyType,
      recommendationId
    }, anomaly.id);
    const updated = this.getAnomaly(anomaly.id);
    if (!updated) throw new Error(`Anomaly could not be loaded after conversion: ${anomaly.id}`);
    return { anomaly: updated, recommendationId };
  }

  getAnomaly(id: string): BusinessAnomalyRecord | null {
    if (!this.tableExists('business_anomalies')) return null;
    const row = db.prepare(`
      SELECT ${this.anomalyColumns()}
      FROM business_anomalies
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAnomalyRow(row) : null;
  }

  findAnomalyByIdPrefix(prefix: string): BusinessAnomalyRecord | null {
    if (!this.tableExists('business_anomalies')) return null;
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${this.anomalyColumns()}
      FROM business_anomalies
      WHERE id LIKE ?
      ORDER BY created_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Anomaly ID prefix is ambiguous');
    return this.mapAnomalyRow(rows[0]);
  }

  private upsertAnomaly(candidate: AnomalyCandidate) {
    const now = new Date().toISOString();
    const existing = this.findOpenByKey(candidate.anomalyType, candidate.entityType, candidate.entityId);
    if (existing) {
      db.prepare(`
        UPDATE business_anomalies
        SET module = ?, severity = ?, title = ?, summary = ?,
            baseline_value = ?, current_value = ?, delta_percent = ?,
            confidence_score = ?, explanation_json = ?, recommended_action_json = ?,
            source_memory_json = ?, source_forecast_json = ?, source_recommendation_json = ?,
            last_detected_at = ?, updated_at = ?, expires_at = ?
        WHERE id = ?
      `).run(
        candidate.module,
        candidate.severity,
        candidate.title,
        candidate.summary,
        candidate.baselineValue,
        candidate.currentValue,
        candidate.deltaPercent,
        clamp(candidate.confidenceScore),
        JSON.stringify(candidate.explanation),
        JSON.stringify(candidate.recommendedAction),
        JSON.stringify(candidate.sourceMemory),
        JSON.stringify(candidate.sourceForecast),
        JSON.stringify(candidate.sourceRecommendation),
        now,
        now,
        candidate.expiresAt,
        existing.id
      );
      this.recordAnomalyEvent(existing.id, 'updated', { anomalyType: candidate.anomalyType, severity: candidate.severity });
      return existing.id;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO business_anomalies (
        id, anomaly_type, module, severity, entity_type, entity_id,
        title, summary, baseline_value, current_value, delta_percent,
        confidence_score, explanation_json, recommended_action_json,
        source_memory_json, source_forecast_json, source_recommendation_json,
        status, first_detected_at, last_detected_at, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
    `).run(
      id,
      candidate.anomalyType,
      candidate.module,
      candidate.severity,
      candidate.entityType,
      candidate.entityId,
      candidate.title,
      candidate.summary,
      candidate.baselineValue,
      candidate.currentValue,
      candidate.deltaPercent,
      clamp(candidate.confidenceScore),
      JSON.stringify(candidate.explanation),
      JSON.stringify(candidate.recommendedAction),
      JSON.stringify(candidate.sourceMemory),
      JSON.stringify(candidate.sourceForecast),
      JSON.stringify(candidate.sourceRecommendation),
      now,
      now,
      now,
      now,
      candidate.expiresAt
    );
    this.recordAnomalyEvent(id, 'detected', { anomalyType: candidate.anomalyType, severity: candidate.severity });
    this.emitRuntimeEvent('business_anomaly.detected', 'warning', {
      anomalyId: id,
      anomalyType: candidate.anomalyType,
      severity: candidate.severity,
      module: candidate.module,
      entityType: candidate.entityType,
      entityId: candidate.entityId
    }, id);
    return id;
  }

  private upsertRecommendationFromAnomaly(anomaly: BusinessAnomalyRecord) {
    const now = new Date().toISOString();
    const recommendationType = this.recommendationTypeForAnomaly(anomaly.anomalyType);
    const priority = anomaly.severity;
    const existing = db.prepare(`
      SELECT id
      FROM business_recommendations
      WHERE status = 'active'
        AND recommendation_type = ?
        AND entity_type = 'business_anomaly'
        AND entity_id = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(recommendationType, anomaly.id) as { id?: string } | undefined;
    const reason = {
      source: 'business_anomaly',
      anomalyId: anomaly.id,
      anomalyType: anomaly.anomalyType,
      severity: anomaly.severity,
      explanation: anomaly.explanation
    };
    const suggestedAction = {
      action: 'review_anomaly',
      anomalyId: anomaly.id,
      anomalyType: anomaly.anomalyType,
      requiresManualReview: true,
      noBusinessExecution: true
    };
    const title = `توصية مراجعة مشكلة: ${anomaly.title}`;
    const summary = `${anomaly.summary} تم إنشاء هذه التوصية للمراجعة فقط بدون خطة أو مسودة أو تنفيذ.`;
    if (existing?.id) {
      db.prepare(`
        UPDATE business_recommendations
        SET module = ?, title = ?, summary = ?, priority = ?,
            impact_score = ?, urgency_score = ?, confidence_score = ?,
            estimated_value = NULL, reason_json = ?, suggested_action_json = ?,
            source_memory_json = ?, source_forecast_json = ?,
            updated_at = ?, expires_at = ?
        WHERE id = ?
      `).run(
        anomaly.module,
        title,
        summary,
        priority,
        this.impactFromSeverity(anomaly.severity),
        this.urgencyFromSeverity(anomaly.severity),
        anomaly.confidenceScore,
        JSON.stringify(reason),
        JSON.stringify(suggestedAction),
        JSON.stringify(anomaly.sourceMemory),
        JSON.stringify(anomaly.sourceForecast),
        now,
        addDaysIso(14),
        existing.id
      );
      this.recordRecommendationEvent(existing.id, 'updated_from_anomaly', { anomalyId: anomaly.id, anomalyType: anomaly.anomalyType });
      return String(existing.id);
    }

    const recommendationId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO business_recommendations (
        id, recommendation_type, module, title, summary,
        entity_type, entity_id, priority, impact_score, urgency_score,
        confidence_score, estimated_value, reason_json, suggested_action_json,
        source_memory_json, source_forecast_json, status, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, 'business_anomaly', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      recommendationId,
      recommendationType,
      anomaly.module,
      title,
      summary,
      anomaly.id,
      priority,
      this.impactFromSeverity(anomaly.severity),
      this.urgencyFromSeverity(anomaly.severity),
      anomaly.confidenceScore,
      JSON.stringify(reason),
      JSON.stringify(suggestedAction),
      JSON.stringify(anomaly.sourceMemory),
      JSON.stringify(anomaly.sourceForecast),
      now,
      now,
      addDaysIso(14)
    );
    this.recordRecommendationEvent(recommendationId, 'created_from_anomaly', { anomalyId: anomaly.id, anomalyType: anomaly.anomalyType });
    return recommendationId;
  }

  private recommendationTypeForAnomaly(anomalyType: string) {
    switch (anomalyType) {
      case 'inventory_stockout_spike':
      case 'high_restock_pressure':
        return 'review_stockout';
      case 'dead_stock_cluster':
        return 'reduce_dead_stock';
      case 'vip_churn_risk':
      case 'dormant_growth':
        return 'customer_followup';
      case 'supplier_dependency_risk':
      case 'supplier_low_recommendation':
        return 'supplier_risk_review';
      case 'staff_performance_drop':
      case 'staff_single_point_dependency':
        return 'staff_training_review';
      case 'product_sales_spike':
      case 'product_sales_drop':
      case 'low_sales_activity':
        return 'campaign_opportunity';
      default:
        return 'target_review';
    }
  }

  private findOpenByKey(anomalyType: string, entityType: string | null, entityId: string | null) {
    const row = db.prepare(`
      SELECT id
      FROM business_anomalies
      WHERE status IN ('active', 'acknowledged')
        AND anomaly_type = ?
        AND COALESCE(entity_type, '') = COALESCE(?, '')
        AND COALESCE(entity_id, '') = COALESCE(?, '')
      ORDER BY created_at DESC
      LIMIT 1
    `).get(anomalyType, entityType, entityId) as { id?: string } | undefined;
    return row?.id ? { id: String(row.id) } : null;
  }

  private severityFromRecommendation(sourceRecommendation: Record<string, unknown>, fallback: BusinessAnomalySeverity) {
    const priority = String(sourceRecommendation.priority ?? '');
    if (priority === 'critical') return 'critical';
    if (priority === 'high') return 'high';
    return fallback;
  }

  private impactFromSeverity(severity: BusinessAnomalySeverity) {
    if (severity === 'critical') return 95;
    if (severity === 'high') return 82;
    if (severity === 'medium') return 55;
    return 30;
  }

  private urgencyFromSeverity(severity: BusinessAnomalySeverity) {
    if (severity === 'critical') return 100;
    if (severity === 'high') return 85;
    if (severity === 'medium') return 60;
    return 30;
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

  private memoryFor(tableName: string, idColumn: string, id: string | null): Record<string, unknown> {
    if (!id || !this.tableExists(tableName)) return {};
    try {
      const row = db.prepare(`SELECT * FROM ${tableName} WHERE ${idColumn} = ? LIMIT 1`).get(id) as Record<string, unknown> | undefined;
      return row ?? {};
    } catch {
      return {};
    }
  }

  private forecastFor(tableName: string, idColumn: string, id: string | null): Record<string, unknown> {
    if (!id || !this.tableExists(tableName)) return {};
    try {
      const row = db.prepare(`SELECT * FROM ${tableName} WHERE ${idColumn} = ? LIMIT 1`).get(id) as Record<string, unknown> | undefined;
      return row ?? {};
    } catch {
      return {};
    }
  }

  private recommendationFor(entityType: string, entityId: string | null, types: string[]) {
    if (!entityId || !this.tableExists('business_recommendations') || !types.length) return {};
    try {
      const placeholders = types.map(() => '?').join(', ');
      const row = db.prepare(`
        SELECT *
        FROM business_recommendations
        WHERE status = 'active'
          AND entity_type = ?
          AND entity_id = ?
          AND recommendation_type IN (${placeholders})
        ORDER BY
          CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
          urgency_score DESC,
          updated_at DESC
        LIMIT 1
      `).get(entityType, entityId, ...types) as Record<string, unknown> | undefined;
      return row ?? {};
    } catch {
      return {};
    }
  }

  private rows<T extends Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    try {
      return db.prepare(sql).all(...(params as any[])) as T[];
    } catch {
      return [];
    }
  }

  private row<T extends Record<string, unknown>>(sql: string, ...params: unknown[]): T | null {
    try {
      return (db.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
    } catch {
      return null;
    }
  }

  private anomalyColumns() {
    return `
      id,
      anomaly_type as anomalyType,
      module,
      severity,
      entity_type as entityType,
      entity_id as entityId,
      title,
      summary,
      baseline_value as baselineValue,
      current_value as currentValue,
      delta_percent as deltaPercent,
      confidence_score as confidenceScore,
      explanation_json as explanationJson,
      recommended_action_json as recommendedActionJson,
      source_memory_json as sourceMemoryJson,
      source_forecast_json as sourceForecastJson,
      source_recommendation_json as sourceRecommendationJson,
      status,
      first_detected_at as firstDetectedAt,
      last_detected_at as lastDetectedAt,
      created_at as createdAt,
      updated_at as updatedAt,
      expires_at as expiresAt
    `;
  }

  private mapAnomalyRow(row: Record<string, unknown>): BusinessAnomalyRecord {
    return {
      id: String(row.id),
      anomalyType: String(row.anomalyType),
      module: String(row.module),
      severity: String(row.severity) as BusinessAnomalySeverity,
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      title: String(row.title),
      summary: String(row.summary),
      baselineValue: row.baselineValue === null || row.baselineValue === undefined ? null : Number(row.baselineValue),
      currentValue: row.currentValue === null || row.currentValue === undefined ? null : Number(row.currentValue),
      deltaPercent: row.deltaPercent === null || row.deltaPercent === undefined ? null : Number(row.deltaPercent),
      confidenceScore: Number(row.confidenceScore ?? 0),
      explanation: this.parseRecord(row.explanationJson),
      recommendedAction: this.parseRecord(row.recommendedActionJson),
      sourceMemory: this.parseRecord(row.sourceMemoryJson),
      sourceForecast: this.parseRecord(row.sourceForecastJson),
      sourceRecommendation: this.parseRecord(row.sourceRecommendationJson),
      status: String(row.status) as BusinessAnomalyStatus,
      firstDetectedAt: String(row.firstDetectedAt),
      lastDetectedAt: String(row.lastDetectedAt),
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

  private recordAnomalyEvent(anomalyId: string, eventType: string, details: Record<string, unknown> = {}) {
    if (!this.tableExists('business_anomaly_events')) return;
    db.prepare(`
      INSERT INTO business_anomaly_events (id, anomaly_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), anomalyId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private recordRecommendationEvent(recommendationId: string, eventType: string, details: Record<string, unknown> = {}) {
    if (!this.tableExists('business_recommendation_events')) return;
    db.prepare(`
      INSERT INTO business_recommendation_events (id, recommendation_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), recommendationId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_anomaly_snapshots')) return { id: null, createdAt: null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_anomaly_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.anomaly',
      aggregateType: 'business_anomaly',
      aggregateId: aggregateId ?? null,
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
