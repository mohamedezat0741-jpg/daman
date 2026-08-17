import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';

export type BusinessRootCauseSeverity = 'critical' | 'high' | 'medium' | 'low';
export type BusinessRootCauseStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';

export interface BusinessRootCauseRecord {
  id: string;
  rootCauseType: string;
  module: string;
  severity: BusinessRootCauseSeverity;
  title: string;
  summary: string;
  primaryCause: string;
  contributingFactors: string[];
  evidence: Record<string, unknown>;
  impact: Record<string, unknown>;
  confidenceScore: number;
  recommendedAction: Record<string, unknown>;
  sourceAlertGroupId: string | null;
  sourceAnomalyId: string | null;
  sourceRecommendationId: string | null;
  status: BusinessRootCauseStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessRootCauseFilters {
  rootCauseType?: string | null;
  module?: string | null;
  severity?: BusinessRootCauseSeverity | null;
  status?: BusinessRootCauseStatus | null;
  limit?: number;
  offset?: number;
}

export interface BusinessRootCauseSummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  inventoryCount: number;
  salesCount: number;
  supplierCount: number;
  customerCount: number;
  staffCount: number;
  companyCount: number;
  topRootCauses: BusinessRootCauseRecord[];
}

export interface BusinessRootCauseRebuildResult {
  causesCreatedOrUpdated: number;
  activeCount: number;
  criticalCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

type RootCauseCandidate = {
  rootCauseType: string;
  module: string;
  severity: BusinessRootCauseSeverity;
  title: string;
  summary: string;
  primaryCause: string;
  contributingFactors: string[];
  evidence: Record<string, unknown>;
  impact: Record<string, unknown>;
  confidenceScore: number;
  recommendedAction: Record<string, unknown>;
  sourceAlertGroupId: string | null;
  sourceAnomalyId: string | null;
  sourceRecommendationId: string | null;
};

function normalizeLimit(value: unknown, fallback = 20, max = 100) {
  const numeric = Number(value ?? fallback);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.min(Math.floor(numeric), max);
}

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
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

function parseStringArray(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((item) => String(item));
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

function severityRank(severity: string) {
  switch (severity) {
    case 'critical':
      return 4;
    case 'high':
      return 3;
    case 'medium':
      return 2;
    default:
      return 1;
  }
}

export class BusinessRootCauseService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildRootCauses(): BusinessRootCauseRebuildResult {
    this.emitRuntimeEvent('business_root_cause.rebuild_started', 'info', { scope: 'all' });
    this.recordEvent(null, 'business_root_cause.rebuild_started', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const now = new Date().toISOString();
        const candidates = [
          ...this.detectInventoryCauses(),
          ...this.detectSupplierCauses(),
          ...this.detectCompanyCauses(),
          ...this.detectSalesCauses(),
          ...this.detectCustomerCauses(),
          ...this.detectStaffCauses()
        ];
        const touchedIds: string[] = [];
        for (const candidate of candidates) {
          const row = this.upsertRootCause(candidate, now);
          touchedIds.push(row.id);
        }

        if (touchedIds.length > 0) {
          const placeholders = touchedIds.map(() => '?').join(', ');
          db.prepare(`
            UPDATE business_root_causes
            SET status = 'expired', updated_at = ?
            WHERE status = 'active' AND id NOT IN (${placeholders})
          `).run(now, ...touchedIds);
        } else {
          db.prepare(`UPDATE business_root_causes SET status = 'expired', updated_at = ? WHERE status = 'active'`).run(now);
        }

        const summary = this.getRootCauseSummary();
        const snapshot = this.recordSnapshot('all', {
          candidateCount: candidates.length,
          activeCount: summary.activeCount,
          criticalCount: summary.criticalCount,
          highCount: summary.highCount,
          inventoryCount: summary.inventoryCount,
          supplierCount: summary.supplierCount,
          companyCount: summary.companyCount
        });

        return {
          causesCreatedOrUpdated: candidates.length,
          activeCount: summary.activeCount,
          criticalCount: summary.criticalCount,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.emitRuntimeEvent('business_root_cause.rebuild_completed', 'info', result);
      this.recordEvent(null, 'business_root_cause.rebuild_completed', result);
      return result;
    } catch (error) {
      const payload = {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      };
      this.emitRuntimeEvent('business_root_cause.rebuild_failed', 'warning', payload);
      this.recordEvent(null, 'business_root_cause.rebuild_failed', payload);
      throw error;
    }
  }

  getRootCauseSummary(): BusinessRootCauseSummary {
    return {
      updatedAt: this.stringValue(`SELECT MAX(updated_at) as value FROM business_root_causes`),
      activeCount: this.countWhere(`status = 'active'`),
      criticalCount: this.countWhere(`status = 'active' AND severity = 'critical'`),
      highCount: this.countWhere(`status = 'active' AND severity = 'high'`),
      inventoryCount: this.countWhere(`status = 'active' AND module = 'inventory'`),
      salesCount: this.countWhere(`status = 'active' AND module = 'sales'`),
      supplierCount: this.countWhere(`status = 'active' AND module IN ('supplier', 'suppliers')`),
      customerCount: this.countWhere(`status = 'active' AND module = 'customer'`),
      staffCount: this.countWhere(`status = 'active' AND module = 'staff'`),
      companyCount: this.countWhere(`status = 'active' AND module = 'company'`),
      topRootCauses: this.listRootCauses({ status: 'active', limit: 5 })
    };
  }

  listRootCauses(filters: BusinessRootCauseFilters = {}): BusinessRootCauseRecord[] {
    if (!this.tableExists('business_root_causes')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.rootCauseType) {
      clauses.push('root_cause_type = ?');
      params.push(filters.rootCauseType);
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
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = normalizeLimit(filters.limit, 20);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const rows = db.prepare(`
      SELECT ${this.rootCauseColumns()}
      FROM business_root_causes
      ${where}
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               confidence_score DESC,
               updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapRootCauseRow(row));
  }

  listInventoryCauses() {
    return this.listRootCauses({ status: 'active', module: 'inventory', limit: 20 });
  }

  listSalesCauses() {
    return this.listRootCauses({ status: 'active', module: 'sales', limit: 20 });
  }

  listSupplierCauses() {
    if (!this.tableExists('business_root_causes')) return [];
    const rows = db.prepare(`
      SELECT ${this.rootCauseColumns()}
      FROM business_root_causes
      WHERE status = 'active' AND module IN ('supplier', 'suppliers')
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               confidence_score DESC,
               updated_at DESC
      LIMIT 20
    `).all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapRootCauseRow(row));
  }

  listCustomerCauses() {
    return this.listRootCauses({ status: 'active', module: 'customer', limit: 20 });
  }

  listStaffCauses() {
    return this.listRootCauses({ status: 'active', module: 'staff', limit: 20 });
  }

  listCompanyCauses() {
    return this.listRootCauses({ status: 'active', module: 'company', limit: 20 });
  }

  acknowledgeRootCause(id: string) {
    return this.transitionRootCause(id, 'acknowledged', 'business_root_cause.acknowledged');
  }

  dismissRootCause(id: string) {
    return this.transitionRootCause(id, 'dismissed', 'business_root_cause.dismissed');
  }

  getRootCause(id: string): BusinessRootCauseRecord | null {
    if (!this.tableExists('business_root_causes')) return null;
    const row = db.prepare(`
      SELECT ${this.rootCauseColumns()}
      FROM business_root_causes
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRootCauseRow(row) : null;
  }

  findRootCauseByIdPrefix(prefix: string): BusinessRootCauseRecord | null {
    if (!this.tableExists('business_root_causes')) return null;
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${this.rootCauseColumns()}
      FROM business_root_causes
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Root cause ID prefix is ambiguous');
    return this.mapRootCauseRow(rows[0]);
  }

  private detectInventoryCauses(): RootCauseCandidate[] {
    const candidates: RootCauseCandidate[] = [];
    const stockoutGroup = this.getAlertGroupByKey('inventory.stockout_pressure');
    const stockoutEvidence = this.getStockoutEvidence();
    if (stockoutEvidence.zeroStockProducts > 0 && stockoutEvidence.stockoutForecasts > 0 && stockoutEvidence.restockRecommendations > 0) {
      candidates.push({
        rootCauseType: 'inventory.stockout_pressure',
        module: 'inventory',
        severity: stockoutEvidence.zeroStockProducts >= 5 ? 'critical' : 'high',
        title: 'سبب ضغط نفاد المخزون',
        summary: `يوجد ${stockoutEvidence.zeroStockProducts} منتج بمخزون صفر مع احتمال نفاد مرتفع وتوصيات إعادة طلب نشطة.`,
        primaryCause: 'zero_stock_with_high_stockout_probability_and_restock_pressure',
        contributingFactors: [
          'منتجات بمخزون صفر',
          'احتمال نفاد مرتفع في التوقعات',
          'توصيات إعادة طلب نشطة',
          stockoutGroup ? 'مجموعة تنبيهات نفاد مخزون موجودة' : 'لا توجد مجموعة تنبيه مرفقة'
        ],
        evidence: stockoutEvidence,
        impact: {
          affectedProducts: stockoutEvidence.zeroStockProducts,
          alertGroupPriorityScore: stockoutGroup?.priorityScore ?? null,
          alertGroupCount: stockoutGroup?.alertCount ?? null
        },
        confidenceScore: clamp(75 + Math.min(stockoutEvidence.zeroStockProducts, 10) * 2),
        recommendedAction: {
          action: 'review_restock_recommendations',
          createPurchasePlanAllowed: true,
          noBusinessExecution: true
        },
        sourceAlertGroupId: stockoutGroup?.id ?? null,
        sourceAnomalyId: stockoutEvidence.sampleAnomalyId,
        sourceRecommendationId: stockoutEvidence.sampleRecommendationId
      });
    }

    const deadStockGroup = this.getAlertGroupByKey('inventory.dead_stock_pressure');
    const deadStockEvidence = this.getDeadStockEvidence();
    if (deadStockEvidence.highDeadStockForecasts > 0 && (deadStockGroup || deadStockEvidence.deadMovementProducts > 0)) {
      candidates.push({
        rootCauseType: 'inventory.dead_stock_pressure',
        module: 'inventory',
        severity: deadStockEvidence.highDeadStockForecasts >= 20 ? 'high' : 'medium',
        title: 'سبب ضغط المخزون الراكد',
        summary: `يوجد ${deadStockEvidence.highDeadStockForecasts} منتج باحتمال ركود مرتفع وحركة منخفضة أو معدومة.`,
        primaryCause: 'high_dead_stock_probability_with_low_movement',
        contributingFactors: [
          'احتمال ركود مرتفع في التوقعات',
          'حركة مبيعات منخفضة أو معدومة',
          deadStockGroup ? 'مجموعة تنبيهات مخزون راكد موجودة' : 'لا توجد مجموعة تنبيه مرفقة'
        ],
        evidence: deadStockEvidence,
        impact: {
          affectedProducts: deadStockEvidence.highDeadStockForecasts,
          alertGroupPriorityScore: deadStockGroup?.priorityScore ?? null,
          alertGroupCount: deadStockGroup?.alertCount ?? null
        },
        confidenceScore: clamp(deadStockEvidence.deadMovementProducts > 0 ? 78 : 65),
        recommendedAction: {
          action: 'review_dead_stock',
          considerDiscountCampaign: true,
          noCampaignCreation: true,
          noBusinessExecution: true
        },
        sourceAlertGroupId: deadStockGroup?.id ?? null,
        sourceAnomalyId: deadStockEvidence.sampleAnomalyId,
        sourceRecommendationId: deadStockEvidence.sampleRecommendationId
      });
    }

    return candidates;
  }

  private detectSupplierCauses(): RootCauseCandidate[] {
    const evidence = this.getSupplierDependencyEvidence();
    if (evidence.highDependencySuppliers <= 0) return [];
    return [{
      rootCauseType: 'supplier.dependency_risk',
      module: 'supplier',
      severity: evidence.maxDependencyScore >= 0.9 ? 'high' : 'medium',
      title: 'سبب خطر الاعتماد على الموردين',
      summary: `يوجد ${evidence.highDependencySuppliers} مورد بدرجة اعتماد مرتفعة حسب توقعات الموردين.`,
      primaryCause: 'single_supplier_or_supplier_concentration',
      contributingFactors: [
        'درجة اعتماد مرتفعة على مورد',
        'توصيات أو مخاطر موردين موجودة في طبقة الذكاء'
      ],
      evidence,
      impact: {
        highDependencySuppliers: evidence.highDependencySuppliers,
        maxDependencyScore: evidence.maxDependencyScore
      },
      confidenceScore: clamp(65 + Math.round(evidence.maxDependencyScore * 20)),
      recommendedAction: {
        action: 'review_supplier_dependency',
        noPurchaseCreation: true,
        noBusinessExecution: true
      },
      sourceAlertGroupId: evidence.sampleAlertGroupId,
      sourceAnomalyId: evidence.sampleAnomalyId,
      sourceRecommendationId: evidence.sampleRecommendationId
    }];
  }

  private detectCompanyCauses(): RootCauseCandidate[] {
    const brain = this.getLatestCompanyBrain();
    if (!brain) return [];
    const overall = safeNumber(brain.overallHealthScore, 100);
    const inventory = safeNumber(brain.inventoryHealthScore, 100);
    const operationsRisk = safeNumber(brain.operationsRiskScore, 0);
    const criticalIssues = safeNumber(brain.criticalIssuesCount, 0);
    const alertGroup = this.getAlertGroupByKey('company_brain.health');
    if (overall >= 60 && inventory > 0 && operationsRisk < 90 && criticalIssues < 10) return [];
    return [{
      rootCauseType: 'company.low_health_score',
      module: 'company',
      severity: operationsRisk >= 90 || criticalIssues >= 10 ? 'critical' : 'high',
      title: 'سبب انخفاض الصحة العامة للشركة',
      summary: `الصحة العامة ${overall}/100 متأثرة بالمخزون ${inventory}/100 ومخاطر التشغيل ${operationsRisk}/100.`,
      primaryCause: 'low_inventory_health_and_high_operations_risk',
      contributingFactors: [
        'مؤشر مخزون منخفض',
        'مخاطر تشغيل مرتفعة',
        'تنبيهات حرجة أو عالية موجودة',
        alertGroup ? 'مجموعة Company Brain موجودة' : 'لا توجد مجموعة Company Brain مرفقة'
      ],
      evidence: {
        snapshotId: brain.id,
        overallHealthScore: overall,
        inventoryHealthScore: inventory,
        operationsRiskScore: operationsRisk,
        criticalIssuesCount: criticalIssues,
        highIssuesCount: safeNumber(brain.highIssuesCount, 0),
        alertGroupId: alertGroup?.id ?? null,
        alertGroupPriorityScore: alertGroup?.priorityScore ?? null
      },
      impact: {
        overallHealthScore: overall,
        operationsRiskScore: operationsRisk,
        criticalIssuesCount: criticalIssues
      },
      confidenceScore: clamp(80 + (alertGroup ? 8 : 0)),
      recommendedAction: {
        action: 'open_company_brain_and_review_top_risks',
        noBusinessExecution: true
      },
      sourceAlertGroupId: alertGroup?.id ?? null,
      sourceAnomalyId: null,
      sourceRecommendationId: null
    }];
  }

  private detectSalesCauses(): RootCauseCandidate[] {
    if (!this.tableExists('sales')) return [];
    const last7 = this.salesWindowMetric(7);
    const previous30 = this.salesWindowMetric(37, 7);
    if (previous30.daysWithSales < 7 || previous30.avgDailyTotal <= 0) return [];
    if (last7.avgDailyTotal >= previous30.avgDailyTotal * 0.5) return [];
    return [{
      rootCauseType: 'sales.low_activity',
      module: 'sales',
      severity: 'medium',
      title: 'سبب انخفاض نشاط المبيعات',
      summary: 'آخر 7 أيام أقل من نصف متوسط فترة المقارنة المدعومة بالبيانات.',
      primaryCause: 'recent_sales_activity_below_supported_baseline',
      contributingFactors: [
        'انخفاض متوسط مبيعات آخر 7 أيام',
        'وجود فترة مقارنة كافية'
      ],
      evidence: {
        last7,
        previous30
      },
      impact: {
        avgDailyDropPercent: previous30.avgDailyTotal > 0 ? ((last7.avgDailyTotal - previous30.avgDailyTotal) / previous30.avgDailyTotal) * 100 : null
      },
      confidenceScore: 65,
      recommendedAction: {
        action: 'review_sales_activity',
        noBusinessExecution: true
      },
      sourceAlertGroupId: null,
      sourceAnomalyId: null,
      sourceRecommendationId: null
    }];
  }

  private detectCustomerCauses(): RootCauseCandidate[] {
    const row = this.activeAnomalyByModule('customer');
    if (!row) return [];
    return [this.causeFromAnomaly(row, 'customer.churn_or_dormancy', 'customer', 'سبب مخاطر العملاء', 'customer_anomaly_supported_by_existing_detection')];
  }

  private detectStaffCauses(): RootCauseCandidate[] {
    const row = this.activeAnomalyByModule('staff');
    if (!row) return [];
    return [this.causeFromAnomaly(row, 'staff.performance_risk', 'staff', 'سبب مخاطر أداء الموظفين', 'staff_anomaly_supported_by_existing_detection')];
  }

  private causeFromAnomaly(row: Record<string, unknown>, rootCauseType: string, module: string, title: string, primaryCause: string): RootCauseCandidate {
    return {
      rootCauseType,
      module,
      severity: String(row.severity ?? 'medium') as BusinessRootCauseSeverity,
      title,
      summary: String(row.summary ?? row.title ?? 'سبب مدعوم بحالة غير طبيعية موجودة.'),
      primaryCause,
      contributingFactors: ['حالة غير طبيعية نشطة ومدعومة ببيانات سابقة'],
      evidence: {
        anomalyId: row.id,
        anomalyType: row.anomalyType,
        confidenceScore: safeNumber(row.confidenceScore, 0),
        explanation: parseRecord(row.explanationJson)
      },
      impact: {
        severity: row.severity,
        entityType: row.entityType,
        entityId: row.entityId
      },
      confidenceScore: clamp(safeNumber(row.confidenceScore, 55)),
      recommendedAction: parseRecord(row.recommendedActionJson),
      sourceAlertGroupId: null,
      sourceAnomalyId: String(row.id),
      sourceRecommendationId: null
    };
  }

  private getStockoutEvidence() {
    const forecastRows = this.tableExists('business_product_forecasts') ? db.prepare(`
      SELECT product_id as productId, product_name as productName, stock_qty as stockQty,
             stockout_probability as stockoutProbability, forecast_confidence as forecastConfidence
      FROM business_product_forecasts
      WHERE stock_qty <= 0 AND stockout_probability >= 0.9
      ORDER BY stockout_probability DESC, forecast_confidence DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const recRows = this.tableExists('business_recommendations') ? db.prepare(`
      SELECT id, title, recommendation_type as recommendationType, priority
      FROM business_recommendations
      WHERE status = 'active' AND recommendation_type IN ('restock_now', 'restock_soon', 'review_stockout')
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 ELSE 1 END DESC, urgency_score DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const anomalyRows = this.tableExists('business_anomalies') ? db.prepare(`
      SELECT id, title, anomaly_type as anomalyType, severity
      FROM business_anomalies
      WHERE status = 'active' AND anomaly_type IN ('inventory_stockout_spike', 'high_restock_pressure')
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 ELSE 1 END DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    return {
      zeroStockProducts: forecastRows.length,
      stockoutForecasts: forecastRows.length,
      restockRecommendations: recRows.length,
      stockoutAnomalies: anomalyRows.length,
      sampleProducts: forecastRows.slice(0, 5).map((row) => ({
        productId: row.productId,
        productName: row.productName,
        stockQty: safeNumber(row.stockQty, 0),
        stockoutProbability: safeNumber(row.stockoutProbability, 0)
      })),
      sampleRecommendations: recRows.slice(0, 5),
      sampleAnomalies: anomalyRows.slice(0, 5),
      sampleRecommendationId: recRows[0]?.id ? String(recRows[0].id) : null,
      sampleAnomalyId: anomalyRows[0]?.id ? String(anomalyRows[0].id) : null
    };
  }

  private getDeadStockEvidence() {
    const forecastRows = this.tableExists('business_product_forecasts') ? db.prepare(`
      SELECT product_id as productId, product_name as productName, dead_stock_probability as deadStockProbability,
             avg_daily_qty_30d as avgDailyQty30d, forecast_confidence as forecastConfidence
      FROM business_product_forecasts
      WHERE dead_stock_probability >= 0.9
      ORDER BY dead_stock_probability DESC, forecast_confidence DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const recRows = this.tableExists('business_recommendations') ? db.prepare(`
      SELECT id, title, recommendation_type as recommendationType, priority
      FROM business_recommendations
      WHERE status = 'active' AND recommendation_type IN ('reduce_dead_stock', 'campaign_opportunity', 'coupon_opportunity')
      ORDER BY impact_score DESC, urgency_score DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const anomalyRows = this.tableExists('business_anomalies') ? db.prepare(`
      SELECT id, title, anomaly_type as anomalyType, severity
      FROM business_anomalies
      WHERE status = 'active' AND anomaly_type IN ('dead_stock_cluster', 'product_sales_drop')
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 ELSE 1 END DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const deadMovementProducts = forecastRows.filter((row) => safeNumber(row.avgDailyQty30d, 0) <= 0.01).length;
    return {
      highDeadStockForecasts: forecastRows.length,
      deadMovementProducts,
      deadStockRecommendations: recRows.length,
      deadStockAnomalies: anomalyRows.length,
      sampleProducts: forecastRows.slice(0, 5).map((row) => ({
        productId: row.productId,
        productName: row.productName,
        deadStockProbability: safeNumber(row.deadStockProbability, 0),
        avgDailyQty30d: safeNumber(row.avgDailyQty30d, 0)
      })),
      sampleRecommendations: recRows.slice(0, 5),
      sampleAnomalies: anomalyRows.slice(0, 5),
      sampleRecommendationId: recRows[0]?.id ? String(recRows[0].id) : null,
      sampleAnomalyId: anomalyRows[0]?.id ? String(anomalyRows[0].id) : null
    };
  }

  private getSupplierDependencyEvidence() {
    const supplierRows = this.tableExists('business_supplier_forecasts') ? db.prepare(`
      SELECT supplier_id as supplierId, supplier_name as supplierName, risk_level as riskLevel,
             dependency_score as dependencyScore, purchase_recommendation_score as purchaseRecommendationScore,
             forecast_confidence as forecastConfidence
      FROM business_supplier_forecasts
      WHERE dependency_score >= 0.8 OR risk_level = 'high'
      ORDER BY dependency_score DESC, purchase_recommendation_score DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const recRows = this.tableExists('business_recommendations') ? db.prepare(`
      SELECT id, title, recommendation_type as recommendationType, priority
      FROM business_recommendations
      WHERE status = 'active' AND recommendation_type IN ('supplier_risk_review', 'preferred_supplier', 'review_supplier')
      ORDER BY urgency_score DESC, impact_score DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const anomalyRows = this.tableExists('business_anomalies') ? db.prepare(`
      SELECT id, title, anomaly_type as anomalyType, severity
      FROM business_anomalies
      WHERE status = 'active' AND anomaly_type IN ('supplier_dependency_risk', 'supplier_low_recommendation')
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 ELSE 1 END DESC
      LIMIT 10
    `).all() as Array<Record<string, unknown>> : [];
    const alertGroup = this.findSupplierAlertGroup();
    return {
      highDependencySuppliers: supplierRows.length,
      maxDependencyScore: supplierRows.reduce((max, row) => Math.max(max, safeNumber(row.dependencyScore, 0)), 0),
      suppliers: supplierRows.slice(0, 5),
      supplierRecommendations: recRows.length,
      supplierAnomalies: anomalyRows.length,
      sampleAlertGroupId: alertGroup?.id ?? null,
      sampleRecommendationId: recRows[0]?.id ? String(recRows[0].id) : null,
      sampleAnomalyId: anomalyRows[0]?.id ? String(anomalyRows[0].id) : null
    };
  }

  private salesWindowMetric(daysBack: number, excludeRecentDays = 0) {
    const row = db.prepare(`
      SELECT COUNT(1) as count,
             COUNT(DISTINCT substr(created_at, 1, 10)) as daysWithSales,
             COALESCE(SUM(total), 0) as total
      FROM sales
      WHERE status = 'posted'
        AND date(substr(created_at, 1, 10)) >= date('now', ?)
        AND date(substr(created_at, 1, 10)) < date('now', ?)
    `).get(`-${daysBack} days`, `-${excludeRecentDays} days`) as Record<string, unknown> | undefined;
    const total = safeNumber(row?.total, 0);
    const windowDays = Math.max(1, daysBack - excludeRecentDays);
    return {
      count: safeNumber(row?.count, 0),
      daysWithSales: safeNumber(row?.daysWithSales, 0),
      total,
      avgDailyTotal: total / windowDays
    };
  }

  private getLatestCompanyBrain() {
    if (!this.tableExists('company_brain_snapshots')) return null;
    return db.prepare(`
      SELECT id,
             overall_health_score as overallHealthScore,
             inventory_health_score as inventoryHealthScore,
             sales_health_score as salesHealthScore,
             customer_health_score as customerHealthScore,
             supplier_health_score as supplierHealthScore,
             staff_health_score as staffHealthScore,
             operations_risk_score as operationsRiskScore,
             critical_issues_count as criticalIssuesCount,
             high_issues_count as highIssuesCount,
             created_at as createdAt
      FROM company_brain_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `).get() as Record<string, unknown> | undefined ?? null;
  }

  private getAlertGroupByKey(groupKey: string) {
    if (!this.tableExists('business_alert_groups')) return null;
    const row = db.prepare(`
      SELECT id, group_key as groupKey, severity, alert_count as alertCount, priority_score as priorityScore, status
      FROM business_alert_groups
      WHERE group_key = ? AND status IN ('active', 'acknowledged', 'dismissed')
      ORDER BY updated_at DESC
      LIMIT 1
    `).get(groupKey) as Record<string, unknown> | undefined;
    return row ? {
      id: String(row.id),
      groupKey: String(row.groupKey),
      severity: String(row.severity),
      alertCount: safeNumber(row.alertCount, 0),
      priorityScore: safeNumber(row.priorityScore, 0),
      status: String(row.status)
    } : null;
  }

  private findSupplierAlertGroup() {
    if (!this.tableExists('business_alert_groups')) return null;
    const row = db.prepare(`
      SELECT id, group_key as groupKey
      FROM business_alert_groups
      WHERE status IN ('active', 'acknowledged', 'dismissed') AND (group_type = 'supplier' OR group_key LIKE 'supplier.%')
      ORDER BY priority_score DESC, updated_at DESC
      LIMIT 1
    `).get() as { id?: string; groupKey?: string } | undefined;
    return row?.id ? { id: String(row.id), groupKey: String(row.groupKey ?? '') } : null;
  }

  private activeAnomalyByModule(moduleName: string) {
    if (!this.tableExists('business_anomalies')) return null;
    return db.prepare(`
      SELECT id, anomaly_type as anomalyType, module, severity, entity_type as entityType, entity_id as entityId,
             title, summary, confidence_score as confidenceScore, explanation_json as explanationJson,
             recommended_action_json as recommendedActionJson
      FROM business_anomalies
      WHERE status = 'active' AND module = ?
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               confidence_score DESC,
               updated_at DESC
      LIMIT 1
    `).get(moduleName) as Record<string, unknown> | undefined ?? null;
  }

  private upsertRootCause(candidate: RootCauseCandidate, now: string): BusinessRootCauseRecord {
    const existing = this.findExistingCandidate(candidate);
    if (existing) {
      const nextStatus = existing.status === 'expired' ? 'active' : existing.status;
      db.prepare(`
        UPDATE business_root_causes
        SET severity = ?, title = ?, summary = ?, primary_cause = ?,
            contributing_factors_json = ?, evidence_json = ?, impact_json = ?,
            confidence_score = ?, recommended_action_json = ?,
            source_alert_group_id = ?, source_anomaly_id = ?, source_recommendation_id = ?,
            status = ?, updated_at = ?
        WHERE id = ?
      `).run(
        candidate.severity,
        candidate.title,
        candidate.summary,
        candidate.primaryCause,
        JSON.stringify(candidate.contributingFactors),
        JSON.stringify(candidate.evidence),
        JSON.stringify(candidate.impact),
        candidate.confidenceScore,
        JSON.stringify(candidate.recommendedAction),
        candidate.sourceAlertGroupId,
        candidate.sourceAnomalyId,
        candidate.sourceRecommendationId,
        nextStatus,
        now,
        existing.id
      );
      const updated = this.getRootCause(existing.id);
      if (!updated) throw new Error(`Root cause could not be loaded after update: ${existing.id}`);
      return updated;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO business_root_causes (
        id, root_cause_type, module, severity, title, summary, primary_cause,
        contributing_factors_json, evidence_json, impact_json, confidence_score,
        recommended_action_json, source_alert_group_id, source_anomaly_id,
        source_recommendation_id, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(
      id,
      candidate.rootCauseType,
      candidate.module,
      candidate.severity,
      candidate.title,
      candidate.summary,
      candidate.primaryCause,
      JSON.stringify(candidate.contributingFactors),
      JSON.stringify(candidate.evidence),
      JSON.stringify(candidate.impact),
      candidate.confidenceScore,
      JSON.stringify(candidate.recommendedAction),
      candidate.sourceAlertGroupId,
      candidate.sourceAnomalyId,
      candidate.sourceRecommendationId,
      now,
      now
    );
    const payload = {
      rootCauseId: id,
      rootCauseType: candidate.rootCauseType,
      module: candidate.module,
      severity: candidate.severity
    };
    this.recordEvent(id, 'business_root_cause.created', payload);
    this.emitRuntimeEvent('business_root_cause.created', candidate.severity === 'critical' ? 'warning' : 'info', payload, id);
    const created = this.getRootCause(id);
    if (!created) throw new Error(`Root cause could not be loaded after creation: ${id}`);
    return created;
  }

  private findExistingCandidate(candidate: RootCauseCandidate): BusinessRootCauseRecord | null {
    const row = db.prepare(`
      SELECT ${this.rootCauseColumns()}
      FROM business_root_causes
      WHERE root_cause_type = ?
        AND module = ?
        AND (source_alert_group_id = ? OR (source_alert_group_id IS NULL AND ? IS NULL))
        AND (source_anomaly_id = ? OR (source_anomaly_id IS NULL AND ? IS NULL))
        AND (source_recommendation_id = ? OR (source_recommendation_id IS NULL AND ? IS NULL))
      ORDER BY updated_at DESC
      LIMIT 1
    `).get(
      candidate.rootCauseType,
      candidate.module,
      candidate.sourceAlertGroupId,
      candidate.sourceAlertGroupId,
      candidate.sourceAnomalyId,
      candidate.sourceAnomalyId,
      candidate.sourceRecommendationId,
      candidate.sourceRecommendationId
    ) as Record<string, unknown> | undefined;
    return row ? this.mapRootCauseRow(row) : null;
  }

  private transitionRootCause(id: string, status: BusinessRootCauseStatus, runtimeEventType: string): BusinessRootCauseRecord {
    const cause = this.findRootCauseByIdPrefix(id);
    if (!cause) throw new Error(`Root cause not found: ${id}`);
    if (cause.status === status) return cause;
    const now = new Date().toISOString();
    db.prepare(`UPDATE business_root_causes SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, cause.id);
    const payload = { rootCauseId: cause.id, rootCauseType: cause.rootCauseType, previousStatus: cause.status, status };
    this.recordEvent(cause.id, runtimeEventType, payload);
    this.emitRuntimeEvent(runtimeEventType, 'info', payload, cause.id);
    const updated = this.getRootCause(cause.id);
    if (!updated) throw new Error(`Root cause could not be loaded after transition: ${cause.id}`);
    return updated;
  }

  private rootCauseColumns() {
    return `
      id,
      root_cause_type as rootCauseType,
      module,
      severity,
      title,
      summary,
      primary_cause as primaryCause,
      contributing_factors_json as contributingFactorsJson,
      evidence_json as evidenceJson,
      impact_json as impactJson,
      confidence_score as confidenceScore,
      recommended_action_json as recommendedActionJson,
      source_alert_group_id as sourceAlertGroupId,
      source_anomaly_id as sourceAnomalyId,
      source_recommendation_id as sourceRecommendationId,
      status,
      created_at as createdAt,
      updated_at as updatedAt
    `;
  }

  private mapRootCauseRow(row: Record<string, unknown>): BusinessRootCauseRecord {
    return {
      id: String(row.id),
      rootCauseType: String(row.rootCauseType),
      module: String(row.module),
      severity: String(row.severity) as BusinessRootCauseSeverity,
      title: String(row.title),
      summary: String(row.summary),
      primaryCause: String(row.primaryCause),
      contributingFactors: parseStringArray(row.contributingFactorsJson),
      evidence: parseRecord(row.evidenceJson),
      impact: parseRecord(row.impactJson),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      recommendedAction: parseRecord(row.recommendedActionJson),
      sourceAlertGroupId: row.sourceAlertGroupId === null || row.sourceAlertGroupId === undefined ? null : String(row.sourceAlertGroupId),
      sourceAnomalyId: row.sourceAnomalyId === null || row.sourceAnomalyId === undefined ? null : String(row.sourceAnomalyId),
      sourceRecommendationId: row.sourceRecommendationId === null || row.sourceRecommendationId === undefined ? null : String(row.sourceRecommendationId),
      status: String(row.status) as BusinessRootCauseStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt)
    };
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_root_cause_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_root_cause_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private recordEvent(rootCauseId: string | null, eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('business_root_cause_events')) return;
    db.prepare(`
      INSERT INTO business_root_cause_events (id, root_cause_id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), rootCauseId, eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.root_cause',
      aggregateType: 'business_root_cause',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private countWhere(where: string) {
    if (!this.tableExists('business_root_causes')) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM business_root_causes WHERE ${where}`);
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

export function formatRootCauseForArabic(row: BusinessRootCauseRecord) {
  return `${row.id.slice(0, 8)} | ${row.rootCauseType} | ${row.severity} | ${row.title} | confidence ${Math.round(row.confidenceScore)}%`;
}
