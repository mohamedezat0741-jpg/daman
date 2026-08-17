import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import type { RuntimeHealthService } from '../runtime/runtime-health.service.js';

export type BusinessAlertSeverity = 'critical' | 'high' | 'medium' | 'low';
export type BusinessAlertStatus = 'active' | 'acknowledged' | 'dismissed' | 'resolved' | 'expired';

export interface BusinessAlertRecord {
  id: string;
  alertType: string;
  module: string;
  severity: BusinessAlertSeverity;
  title: string;
  summary: string;
  sourceType: string;
  sourceId: string | null;
  entityType: string | null;
  entityId: string | null;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  status: BusinessAlertStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessAlertFilters {
  alertType?: string | null;
  module?: string | null;
  severity?: BusinessAlertSeverity | null;
  status?: BusinessAlertStatus | null;
  sourceType?: string | null;
  entityType?: string | null;
  limit?: number;
  offset?: number;
}

export interface BusinessAlertSummary {
  updatedAt: string | null;
  activeCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  acknowledgedCount: number;
  dismissedCount: number;
  resolvedCount: number;
  inventoryCount: number;
  latestAlertAt: string | null;
  topAlerts: BusinessAlertRecord[];
}

export interface BusinessAlertRebuildResult {
  companyBrainAlerts: number;
  anomalyAlerts: number;
  recommendationAlerts: number;
  forecastAlerts: number;
  runtimeAlerts: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

type AlertCandidate = {
  alertType: string;
  module: string;
  severity: BusinessAlertSeverity;
  title: string;
  summary: string;
  sourceType: string;
  sourceId: string | null;
  entityType: string | null;
  entityId: string | null;
  triggerRule: string;
  triggerValue: Record<string, unknown>;
  recommendedAction: Record<string, unknown>;
  expiresAt: string | null;
};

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

function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(1, Math.ceil(days)));
  return date.toISOString();
}

export class BusinessAlertingService {
  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly runtimeHealthService?: RuntimeHealthService
  ) {}

  rebuildAlerts(): BusinessAlertRebuildResult {
    this.emitRuntimeEvent('business_alert.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const companyBrainAlerts = this.createAlertFromCompanyBrain();
        const anomalyAlerts = this.createAlertsFromAnomalies();
        const recommendationAlerts = this.createAlertsFromRecommendations();
        const forecastAlerts = this.createAlertsFromForecasts();
        const runtimeAlerts = this.createAlertsFromRuntimeHealth();
        const summary = this.getAlertSummary();
        const snapshot = this.recordSnapshot('all', {
          companyBrainAlerts,
          anomalyAlerts,
          recommendationAlerts,
          forecastAlerts,
          runtimeAlerts,
          activeCount: summary.activeCount,
          criticalCount: summary.criticalCount,
          highCount: summary.highCount,
          latestAlertAt: summary.latestAlertAt
        });

        return {
          companyBrainAlerts,
          anomalyAlerts,
          recommendationAlerts,
          forecastAlerts,
          runtimeAlerts,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.emitRuntimeEvent('business_alert.rebuild_completed', 'info', result);
      return result;
    } catch (error) {
      this.emitRuntimeEvent('business_alert.rebuild_failed', 'warning', {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  getAlertSummary(): BusinessAlertSummary {
    return {
      updatedAt: this.stringValue("SELECT MAX(updated_at) as value FROM business_alerts"),
      activeCount: this.countWhere("status = 'active'"),
      criticalCount: this.countWhere("status = 'active' AND severity = 'critical'"),
      highCount: this.countWhere("status = 'active' AND severity = 'high'"),
      mediumCount: this.countWhere("status = 'active' AND severity = 'medium'"),
      lowCount: this.countWhere("status = 'active' AND severity = 'low'"),
      acknowledgedCount: this.countWhere("status = 'acknowledged'"),
      dismissedCount: this.countWhere("status = 'dismissed'"),
      resolvedCount: this.countWhere("status = 'resolved'"),
      inventoryCount: this.countWhere("status = 'active' AND module = 'inventory'"),
      latestAlertAt: this.stringValue("SELECT MAX(created_at) as value FROM business_alerts WHERE status = 'active'"),
      topAlerts: this.listAlerts({ status: 'active', limit: 5 })
    };
  }

  listAlerts(filters: BusinessAlertFilters = {}): BusinessAlertRecord[] {
    if (!this.tableExists('business_alerts')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.alertType) {
      clauses.push('alert_type = ?');
      params.push(filters.alertType);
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
    if (filters.sourceType) {
      clauses.push('source_type = ?');
      params.push(filters.sourceType);
    }
    if (filters.entityType) {
      clauses.push('entity_type = ?');
      params.push(filters.entityType);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = normalizeLimit(filters.limit, 20);
    const offset = Math.max(0, Number(filters.offset ?? 0));
    const rows = db.prepare(`
      SELECT ${this.alertColumns()}
      FROM business_alerts
      ${where}
      ORDER BY
        CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        updated_at DESC,
        created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapAlertRow(row));
  }

  listCriticalAlerts(input: { limit?: number; offset?: number } = {}) {
    return this.listAlerts({ status: 'active', severity: 'critical', limit: input.limit ?? 10, offset: input.offset ?? 0 });
  }

  listActiveAlerts(input: { limit?: number; offset?: number } = {}) {
    return this.listAlerts({ status: 'active', limit: input.limit ?? 20, offset: input.offset ?? 0 });
  }

  acknowledgeAlert(id: string): BusinessAlertRecord {
    return this.transitionAlert(id, 'acknowledged', 'business_alert.acknowledged', 'acknowledged');
  }

  dismissAlert(id: string): BusinessAlertRecord {
    return this.transitionAlert(id, 'dismissed', 'business_alert.dismissed', 'dismissed');
  }

  resolveAlert(id: string): BusinessAlertRecord {
    return this.transitionAlert(id, 'resolved', 'business_alert.resolved', 'resolved');
  }

  createAlertFromAnomaly(anomalyId: string): BusinessAlertRecord | null {
    if (!this.tableExists('business_anomalies')) return null;
    const row = this.findRowByIdPrefix('business_anomalies', anomalyId, this.anomalyColumns());
    if (!row) return null;
    const severity = String(row.severity ?? 'low') as BusinessAlertSeverity;
    if (String(row.status ?? '') !== 'active' || !['critical', 'high'].includes(severity)) return null;
    return this.upsertAlert({
      alertType: `anomaly_${String(row.anomalyType ?? 'business')}`,
      module: String(row.module ?? 'runtime'),
      severity,
      title: String(row.title ?? 'تنبيه من حالة غير طبيعية'),
      summary: String(row.summary ?? 'تم رصد حالة غير طبيعية نشطة.'),
      sourceType: 'business_anomaly',
      sourceId: String(row.id),
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      triggerRule: `${severity}_anomaly_active`,
      triggerValue: {
        anomalyType: row.anomalyType,
        severity: row.severity,
        confidenceScore: row.confidenceScore
      },
      recommendedAction: parseRecord(row.recommendedActionJson),
      expiresAt: addDaysIso(severity === 'critical' ? 7 : 14)
    });
  }

  createAlertFromRecommendation(recommendationId: string): BusinessAlertRecord | null {
    if (!this.tableExists('business_recommendations')) return null;
    const row = this.findRowByIdPrefix('business_recommendations', recommendationId, this.recommendationColumns());
    if (!row) return null;
    if (String(row.status ?? '') !== 'active') return null;
    const priority = String(row.priority ?? 'low');
    const urgencyScore = Number(row.urgencyScore ?? 0);
    if (priority !== 'critical' && urgencyScore < 80) return null;
    const severity: BusinessAlertSeverity = priority === 'critical' ? 'critical' : 'high';
    return this.upsertAlert({
      alertType: priority === 'critical' ? `critical_recommendation_${String(row.recommendationType ?? 'review')}` : `high_urgency_recommendation_${String(row.recommendationType ?? 'review')}`,
      module: String(row.module ?? 'runtime'),
      severity,
      title: String(row.title ?? 'تنبيه من توصية نشطة'),
      summary: String(row.summary ?? 'توجد توصية عالية الأهمية تحتاج مراجعة.'),
      sourceType: 'business_recommendation',
      sourceId: String(row.id),
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      triggerRule: priority === 'critical' ? 'critical_recommendation_active' : 'recommendation_urgency_score_gte_80',
      triggerValue: {
        recommendationType: row.recommendationType,
        priority: row.priority,
        urgencyScore
      },
      recommendedAction: parseRecord(row.suggestedActionJson),
      expiresAt: addDaysIso(severity === 'critical' ? 7 : 14)
    });
  }

  createAlertFromCompanyBrain(): number {
    if (!this.tableExists('company_brain_snapshots')) return 0;
    const row = db.prepare(`
      SELECT id,
             overall_health_score as overallHealthScore,
             inventory_health_score as inventoryHealthScore,
             operations_risk_score as operationsRiskScore,
             critical_issues_count as criticalIssuesCount,
             high_issues_count as highIssuesCount,
             created_at as createdAt
      FROM company_brain_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `).get() as Record<string, unknown> | undefined;
    if (!row) return 0;

    const sourceId = 'company_brain';
    const candidates: AlertCandidate[] = [];
    const overall = Number(row.overallHealthScore ?? 100);
    const inventory = Number(row.inventoryHealthScore ?? 100);
    const operationsRisk = Number(row.operationsRiskScore ?? 0);
    const criticalIssues = Number(row.criticalIssuesCount ?? 0);
    const highIssues = Number(row.highIssuesCount ?? 0);

    if (overall < 60) {
      candidates.push(this.companyBrainCandidate('company_overall_health_low', 'runtime', 'high', 'Company health below 60', 'المؤشر العام للشركة أقل من 60 ويحتاج مراجعة تنفيذية.', sourceId, 'overall_health_score < 60', { overallHealthScore: overall, snapshotId: row.id }));
    }
    if (inventory === 0) {
      candidates.push(this.companyBrainCandidate('company_inventory_health_zero', 'inventory', 'critical', 'Inventory health is zero', 'مؤشر المخزون يساوي صفر، وهذا تنبيه حرج للمراجعة اليدوية.', sourceId, 'inventory_health_score = 0', { inventoryHealthScore: inventory, snapshotId: row.id }));
    }
    if (operationsRisk >= 90) {
      candidates.push(this.companyBrainCandidate('company_operations_risk_critical', 'runtime', 'critical', 'Operations risk is critical', 'مخاطر التشغيل تساوي أو تتجاوز 90.', sourceId, 'operations_risk_score >= 90', { operationsRiskScore: operationsRisk, snapshotId: row.id }));
    }
    if (criticalIssues >= 10) {
      candidates.push(this.companyBrainCandidate('company_critical_issues_pressure', 'runtime', 'critical', 'Critical issues pressure', 'عدد المشاكل الحرجة يساوي أو يتجاوز 10.', sourceId, 'critical_issues_count >= 10', { criticalIssuesCount: criticalIssues, snapshotId: row.id }));
    }
    if (highIssues >= 50) {
      candidates.push(this.companyBrainCandidate('company_high_issues_pressure', 'runtime', 'high', 'High issues pressure', 'عدد المشاكل عالية الخطورة يساوي أو يتجاوز 50.', sourceId, 'high_issues_count >= 50', { highIssuesCount: highIssues, snapshotId: row.id }));
    }

    let count = 0;
    for (const candidate of candidates) {
      this.upsertAlert(candidate);
      count += 1;
    }
    return count;
  }

  getAlert(id: string): BusinessAlertRecord | null {
    if (!this.tableExists('business_alerts')) return null;
    const row = db.prepare(`
      SELECT ${this.alertColumns()}
      FROM business_alerts
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapAlertRow(row) : null;
  }

  findAlertByIdPrefix(prefix: string): BusinessAlertRecord | null {
    if (!this.tableExists('business_alerts')) return null;
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${this.alertColumns()}
      FROM business_alerts
      WHERE id LIKE ?
      ORDER BY created_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Alert ID prefix is ambiguous');
    return this.mapAlertRow(rows[0]);
  }

  private createAlertsFromAnomalies() {
    if (!this.tableExists('business_anomalies')) return 0;
    const rows = db.prepare(`
      SELECT id
      FROM business_anomalies
      WHERE status = 'active' AND severity IN ('critical', 'high')
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 ELSE 1 END DESC, updated_at DESC
      LIMIT 100
    `).all() as Array<{ id?: string }>;
    let count = 0;
    for (const row of rows) {
      if (row.id && this.createAlertFromAnomaly(String(row.id))) count += 1;
    }
    return count;
  }

  private createAlertsFromRecommendations() {
    if (!this.tableExists('business_recommendations')) return 0;
    const rows = db.prepare(`
      SELECT id
      FROM business_recommendations
      WHERE status = 'active' AND (priority = 'critical' OR urgency_score >= 80)
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 ELSE 1 END DESC, urgency_score DESC, updated_at DESC
      LIMIT 100
    `).all() as Array<{ id?: string }>;
    let count = 0;
    for (const row of rows) {
      if (row.id && this.createAlertFromRecommendation(String(row.id))) count += 1;
    }
    return count;
  }

  private createAlertsFromForecasts() {
    if (!this.tableExists('business_product_forecasts')) return 0;
    const rows = db.prepare(`
      SELECT product_id as productId, product_name as productName, stock_qty as stockQty,
             stockout_probability as stockoutProbability, dead_stock_probability as deadStockProbability,
             forecast_confidence as forecastConfidence
      FROM business_product_forecasts
      WHERE stockout_probability >= 1 OR dead_stock_probability >= 0.9
      ORDER BY stockout_probability DESC, dead_stock_probability DESC
      LIMIT 100
    `).all() as Array<Record<string, unknown>>;
    let count = 0;
    for (const row of rows) {
      const productId = String(row.productId ?? '');
      if (!productId) continue;
      const productName = String(row.productName ?? productId);
      const stockoutProbability = Number(row.stockoutProbability ?? 0);
      const deadStockProbability = Number(row.deadStockProbability ?? 0);
      if (stockoutProbability >= 1) {
        this.upsertAlert({
          alertType: 'forecast_stockout_probability_one',
          module: 'inventory',
          severity: 'critical',
          title: `Stockout forecast: ${productName}`,
          summary: `احتمال نفاد المنتج ${productName} يساوي 100%. لا يتم إنشاء طلب شراء تلقائي.`,
          sourceType: 'business_product_forecast',
          sourceId: productId,
          entityType: 'product',
          entityId: productId,
          triggerRule: 'stockout_probability = 1',
          triggerValue: {
            productId,
            productName,
            stockQty: Number(row.stockQty ?? 0),
            stockoutProbability,
            forecastConfidence: Number(row.forecastConfidence ?? 0)
          },
          recommendedAction: {
            action: 'manual_stockout_review',
            noBusinessExecution: true
          },
          expiresAt: addDaysIso(7)
        });
        count += 1;
      }
      if (deadStockProbability >= 0.9) {
        this.upsertAlert({
          alertType: 'forecast_dead_stock_high',
          module: 'products',
          severity: 'high',
          title: `Dead stock forecast: ${productName}`,
          summary: `احتمال ركود المنتج ${productName} مرتفع جداً. لا يتم تعديل السعر أو إنشاء حملة تلقائياً.`,
          sourceType: 'business_product_forecast',
          sourceId: productId,
          entityType: 'product',
          entityId: productId,
          triggerRule: 'dead_stock_probability >= 0.9',
          triggerValue: {
            productId,
            productName,
            deadStockProbability,
            forecastConfidence: Number(row.forecastConfidence ?? 0)
          },
          recommendedAction: {
            action: 'manual_dead_stock_review',
            noBusinessExecution: true
          },
          expiresAt: addDaysIso(14)
        });
        count += 1;
      }
    }
    return count;
  }

  private createAlertsFromRuntimeHealth() {
    if (!this.runtimeHealthService) return 0;
    const health = this.runtimeHealthService.getRuntimeHealthSummary();
    const status = String((health as any).status ?? 'healthy');
    if (status !== 'critical' && status !== 'degraded') return 0;
    this.upsertAlert({
      alertType: `runtime_health_${status}`,
      module: 'runtime',
      severity: status === 'critical' ? 'critical' : 'high',
      title: status === 'critical' ? 'Runtime health critical' : 'Runtime health degraded',
      summary: status === 'critical'
        ? 'صحة النظام حرجة وتحتاج مراجعة فنية يدوية.'
        : 'صحة النظام بها تحذيرات وتحتاج مراجعة.',
      sourceType: 'runtime_health',
      sourceId: status,
      entityType: null,
      entityId: null,
      triggerRule: `runtime_health.status = ${status}`,
      triggerValue: {
        status,
        criticalCount: Number((health as any).criticalCount ?? 0),
        warningCount: Number((health as any).warningCount ?? 0)
      },
      recommendedAction: {
        action: 'manual_runtime_review',
        noBusinessExecution: true
      },
      expiresAt: addDaysIso(3)
    });
    return 1;
  }

  private companyBrainCandidate(
    alertType: string,
    module: string,
    severity: BusinessAlertSeverity,
    title: string,
    summary: string,
    sourceId: string,
    triggerRule: string,
    triggerValue: Record<string, unknown>
  ): AlertCandidate {
    return {
      alertType,
      module,
      severity,
      title,
      summary,
      sourceType: 'company_brain',
      sourceId,
      entityType: 'company',
      entityId: 'company',
      triggerRule,
      triggerValue,
      recommendedAction: {
        action: 'manual_executive_review',
        noBusinessExecution: true
      },
      expiresAt: addDaysIso(severity === 'critical' ? 7 : 14)
    };
  }

  private upsertAlert(candidate: AlertCandidate): BusinessAlertRecord {
    if (!this.tableExists('business_alerts')) throw new Error('business_alerts table is unavailable');
    const now = new Date().toISOString();
    const existing = this.findActiveDuplicate(candidate.alertType, candidate.sourceType, candidate.sourceId);
    if (existing) {
      db.prepare(`
        UPDATE business_alerts
        SET updated_at = ?
        WHERE id = ?
      `).run(now, existing.id);
      this.recordAlertEvent(existing.id, 'refreshed', {
        alertType: candidate.alertType,
        sourceType: candidate.sourceType,
        sourceId: candidate.sourceId
      });
      const refreshed = this.getAlert(existing.id);
      if (!refreshed) throw new Error(`Alert could not be loaded after refresh: ${existing.id}`);
      return refreshed;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO business_alerts (
        id, alert_type, module, severity, title, summary,
        source_type, source_id, entity_type, entity_id,
        trigger_rule, trigger_value_json, recommended_action_json,
        status, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      id,
      candidate.alertType,
      candidate.module,
      candidate.severity,
      candidate.title,
      candidate.summary,
      candidate.sourceType,
      candidate.sourceId,
      candidate.entityType,
      candidate.entityId,
      candidate.triggerRule,
      JSON.stringify(candidate.triggerValue),
      JSON.stringify(candidate.recommendedAction),
      now,
      now,
      candidate.expiresAt
    );
    this.recordAlertEvent(id, 'created', {
      alertType: candidate.alertType,
      severity: candidate.severity,
      sourceType: candidate.sourceType,
      sourceId: candidate.sourceId
    });
    this.emitRuntimeEvent('business_alert.created', candidate.severity === 'critical' ? 'critical' : 'warning', {
      alertId: id,
      alertType: candidate.alertType,
      severity: candidate.severity,
      module: candidate.module,
      sourceType: candidate.sourceType,
      sourceId: candidate.sourceId
    }, id);
    const created = this.getAlert(id);
    if (!created) throw new Error(`Alert could not be loaded after creation: ${id}`);
    return created;
  }

  private transitionAlert(id: string, status: BusinessAlertStatus, runtimeEventType: string, eventType: string): BusinessAlertRecord {
    const alert = this.findAlertByIdPrefix(id);
    if (!alert) throw new Error(`Alert not found: ${id}`);
    if (alert.status === status) return alert;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE business_alerts
      SET status = ?, updated_at = ?
      WHERE id = ?
    `).run(status, now, alert.id);
    this.recordAlertEvent(alert.id, eventType, { previousStatus: alert.status, status });
    this.emitRuntimeEvent(runtimeEventType, 'info', {
      alertId: alert.id,
      alertType: alert.alertType,
      severity: alert.severity,
      previousStatus: alert.status,
      status
    }, alert.id);
    const updated = this.getAlert(alert.id);
    if (!updated) throw new Error(`Alert could not be loaded after transition: ${alert.id}`);
    return updated;
  }

  private findActiveDuplicate(alertType: string, sourceType: string, sourceId: string | null): BusinessAlertRecord | null {
    const row = db.prepare(`
      SELECT ${this.alertColumns()}
      FROM business_alerts
      WHERE status = 'active'
        AND alert_type = ?
        AND source_type = ?
        AND (source_id = ? OR (source_id IS NULL AND ? IS NULL))
      ORDER BY updated_at DESC
      LIMIT 1
    `).get(alertType, sourceType, sourceId, sourceId) as Record<string, unknown> | undefined;
    return row ? this.mapAlertRow(row) : null;
  }

  private findRowByIdPrefix(tableName: string, id: string, columns: string): Record<string, unknown> | null {
    const cleaned = String(id || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${columns}
      FROM ${tableName}
      WHERE id LIKE ?
      ORDER BY created_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('ID prefix is ambiguous');
    return rows[0];
  }

  private alertColumns() {
    return `
      id,
      alert_type as alertType,
      module,
      severity,
      title,
      summary,
      source_type as sourceType,
      source_id as sourceId,
      entity_type as entityType,
      entity_id as entityId,
      trigger_rule as triggerRule,
      trigger_value_json as triggerValueJson,
      recommended_action_json as recommendedActionJson,
      status,
      created_at as createdAt,
      updated_at as updatedAt,
      expires_at as expiresAt
    `;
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
      confidence_score as confidenceScore,
      recommended_action_json as recommendedActionJson,
      status,
      created_at as createdAt
    `;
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
      urgency_score as urgencyScore,
      suggested_action_json as suggestedActionJson,
      status,
      created_at as createdAt
    `;
  }

  private mapAlertRow(row: Record<string, unknown>): BusinessAlertRecord {
    return {
      id: String(row.id),
      alertType: String(row.alertType),
      module: String(row.module),
      severity: String(row.severity) as BusinessAlertSeverity,
      title: String(row.title),
      summary: String(row.summary),
      sourceType: String(row.sourceType),
      sourceId: row.sourceId === null || row.sourceId === undefined ? null : String(row.sourceId),
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      triggerRule: String(row.triggerRule),
      triggerValue: parseRecord(row.triggerValueJson),
      recommendedAction: parseRecord(row.recommendedActionJson),
      status: String(row.status) as BusinessAlertStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private recordAlertEvent(alertId: string, eventType: string, details: Record<string, unknown>) {
    if (!this.tableExists('business_alert_events')) return;
    db.prepare(`
      INSERT INTO business_alert_events (id, alert_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), alertId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_alert_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_alert_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.alerting',
      aggregateType: 'business_alert',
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

  private countWhere(where: string) {
    if (!this.tableExists('business_alerts')) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM business_alerts WHERE ${where}`);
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
}
