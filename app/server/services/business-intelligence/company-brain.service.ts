import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';

export interface CompanyBrainPriority {
  rank: number;
  title: string;
  summary: string;
  module: string;
  severity: string;
  sourceType: string;
  sourceId: string | null;
}

export interface CompanyBrainOpportunity {
  rank: number;
  title: string;
  summary: string;
  module: string;
  priority: string;
  sourceType: string;
  sourceId: string | null;
}

export interface CompanyDepartmentScores {
  overall: number;
  inventory: number;
  sales: number;
  customer: number;
  supplier: number;
  staff: number;
  operationsRisk: number;
}

export interface CompanyBrainSnapshotRecord {
  id: string;
  overallHealthScore: number;
  inventoryHealthScore: number;
  salesHealthScore: number;
  customerHealthScore: number;
  supplierHealthScore: number;
  staffHealthScore: number;
  operationsRiskScore: number;
  criticalIssuesCount: number;
  highIssuesCount: number;
  recommendationsCount: number;
  anomalyCount: number;
  summary: Record<string, unknown>;
  topPriorities: CompanyBrainPriority[];
  topOpportunities: CompanyBrainOpportunity[];
  createdAt: string;
}

export interface CompanyBrainRebuildResult {
  snapshotId: string;
  snapshotAt: string;
  overallHealthScore: number;
  operationsRiskScore: number;
  criticalIssuesCount: number;
  highIssuesCount: number;
  recommendationsCount: number;
  anomalyCount: number;
}

export interface CompanyExecutiveSummary {
  statusLabel: string;
  overallScore: number;
  departmentScores: CompanyDepartmentScores;
  risks: CompanyBrainPriority[];
  opportunities: CompanyBrainOpportunity[];
  priorityActions: CompanyBrainPriority[];
  text: string;
}

type BrainData = {
  scores: CompanyDepartmentScores;
  criticalIssuesCount: number;
  highIssuesCount: number;
  recommendationsCount: number;
  anomalyCount: number;
  summary: Record<string, unknown>;
  topRisks: CompanyBrainPriority[];
  topOpportunities: CompanyBrainOpportunity[];
  priorityActions: CompanyBrainPriority[];
};

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 0) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function parseArray<T>(value: unknown): T[] {
  if (!value) return [];
  if (Array.isArray(value)) return value as T[];
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed as T[] : [];
  } catch {
    return [];
  }
}

export class CompanyBrainService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildCompanyBrain(): CompanyBrainRebuildResult {
    this.recordCompanyEvent('company_brain.rebuild_started', { scope: 'all' });
    this.emitRuntimeEvent('company_brain.rebuild_started', 'info', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const data = this.buildBrainData();
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();
        db.prepare(`
          INSERT INTO company_brain_snapshots (
            id, overall_health_score, inventory_health_score, sales_health_score,
            customer_health_score, supplier_health_score, staff_health_score,
            operations_risk_score, critical_issues_count, high_issues_count,
            recommendations_count, anomaly_count, summary_json,
            top_priorities_json, top_opportunities_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          data.scores.overall,
          data.scores.inventory,
          data.scores.sales,
          data.scores.customer,
          data.scores.supplier,
          data.scores.staff,
          data.scores.operationsRisk,
          data.criticalIssuesCount,
          data.highIssuesCount,
          data.recommendationsCount,
          data.anomalyCount,
          JSON.stringify({
            ...data.summary,
            topRisks: data.topRisks,
            priorityActions: data.priorityActions
          }),
          JSON.stringify(data.priorityActions),
          JSON.stringify(data.topOpportunities),
          createdAt
        );

        this.recordCompanyEvent('company_brain.snapshot_created', {
          snapshotId: id,
          overallHealthScore: data.scores.overall,
          operationsRiskScore: data.scores.operationsRisk
        });
        return {
          snapshotId: id,
          snapshotAt: createdAt,
          overallHealthScore: data.scores.overall,
          operationsRiskScore: data.scores.operationsRisk,
          criticalIssuesCount: data.criticalIssuesCount,
          highIssuesCount: data.highIssuesCount,
          recommendationsCount: data.recommendationsCount,
          anomalyCount: data.anomalyCount
        };
      });
      this.emitRuntimeEvent('company_brain.snapshot_created', 'info', result, result.snapshotId);
      this.recordCompanyEvent('company_brain.rebuild_completed', result);
      this.emitRuntimeEvent('company_brain.rebuild_completed', 'info', result, result.snapshotId);
      return result;
    } catch (error) {
      const payload = { scope: 'all', error: error instanceof Error ? error.message : String(error) };
      this.recordCompanyEvent('company_brain.rebuild_failed', payload);
      this.emitRuntimeEvent('company_brain.rebuild_failed', 'warning', payload);
      throw error;
    }
  }

  getLatestBrainSnapshot(): CompanyBrainSnapshotRecord | null {
    if (!this.tableExists('company_brain_snapshots')) return null;
    const row = db.prepare(`
      SELECT ${this.snapshotColumns()}
      FROM company_brain_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `).get() as Record<string, unknown> | undefined;
    return row ? this.mapSnapshot(row) : null;
  }

  getCompanyHealth() {
    const snapshot = this.getLatestBrainSnapshot();
    const data = snapshot ? this.dataFromSnapshot(snapshot) : this.buildBrainData();
    return {
      statusLabel: this.statusLabel(data.scores.overall),
      departmentScores: data.scores,
      overallScore: data.scores.overall,
      operationsRiskScore: data.scores.operationsRisk,
      criticalIssuesCount: data.criticalIssuesCount,
      highIssuesCount: data.highIssuesCount,
      recommendationsCount: data.recommendationsCount,
      anomalyCount: data.anomalyCount,
      latestSnapshotAt: snapshot?.createdAt ?? null
    };
  }

  getTopRisks() {
    const snapshot = this.getLatestBrainSnapshot();
    if (snapshot) {
      const risks = parseArray<CompanyBrainPriority>(snapshot.summary.topRisks);
      if (risks.length) return risks.slice(0, 3);
      return snapshot.topPriorities.slice(0, 3);
    }
    return this.buildBrainData().topRisks.slice(0, 3);
  }

  getTopOpportunities() {
    const snapshot = this.getLatestBrainSnapshot();
    if (snapshot) return snapshot.topOpportunities.slice(0, 3);
    return this.buildBrainData().topOpportunities.slice(0, 3);
  }

  getExecutiveSummary(): CompanyExecutiveSummary {
    const snapshot = this.getLatestBrainSnapshot();
    const data = snapshot ? this.dataFromSnapshot(snapshot) : this.buildBrainData();
    const statusLabel = this.statusLabel(data.scores.overall);
    const firstRisk = data.topRisks[0]?.title ?? 'لا توجد مخاطر حرجة حالياً';
    const firstOpportunity = data.topOpportunities[0]?.title ?? 'لا توجد فرصة بارزة حالياً';
    const firstPriority = data.priorityActions[0]?.title ?? 'المتابعة اليومية للقراءات';
    const text = [
      `الحالة العامة: ${statusLabel}`,
      `المؤشر العام: ${data.scores.overall}/100`,
      '',
      'المخاطر:',
      `- ${data.criticalIssuesCount} مشاكل حرجة`,
      `- ${data.highIssuesCount} مشاكل عالية`,
      `- ${firstRisk}`,
      '',
      'الفرص:',
      `- ${firstOpportunity}`,
      '',
      'الأولوية الأولى:',
      firstPriority,
      '',
      'قراءة تنفيذية فقط: لا يتم تنفيذ أي إجراء تجاري تلقائياً.'
    ].join('\n');

    return {
      statusLabel,
      overallScore: data.scores.overall,
      departmentScores: data.scores,
      risks: data.topRisks.slice(0, 3),
      opportunities: data.topOpportunities.slice(0, 3),
      priorityActions: data.priorityActions.slice(0, 3),
      text
    };
  }

  getPriorityActions() {
    const snapshot = this.getLatestBrainSnapshot();
    if (snapshot) return snapshot.topPriorities.slice(0, 3);
    return this.buildBrainData().priorityActions.slice(0, 3);
  }

  getDepartmentScores(): CompanyDepartmentScores {
    const snapshot = this.getLatestBrainSnapshot();
    if (snapshot) return this.scoresFromSnapshot(snapshot);
    return this.buildBrainData().scores;
  }

  private buildBrainData(): BrainData {
    const facts = this.collectFacts();
    const scores = this.computeScores(facts);
    const topRisks = this.computeTopRisks();
    const topOpportunities = this.computeTopOpportunities();
    const priorityActions = this.computePriorityActions(topRisks, topOpportunities);
    const summary = {
      statusLabel: this.statusLabel(scores.overall),
      facts,
      topRisks,
      topOpportunities,
      priorityActions
    };

    return {
      scores,
      criticalIssuesCount: facts.criticalAnomalies + facts.criticalRecommendations,
      highIssuesCount: facts.highAnomalies + facts.highRecommendations,
      recommendationsCount: facts.activeRecommendations,
      anomalyCount: facts.activeAnomalies,
      summary,
      topRisks,
      topOpportunities,
      priorityActions
    };
  }

  private collectFacts() {
    const productForecastCount = this.scalar('SELECT COUNT(1) as value FROM business_product_forecasts');
    const deadStockHigh = this.scalar('SELECT COUNT(1) as value FROM business_product_forecasts WHERE dead_stock_probability >= 0.8');
    const churnHigh = this.scalar('SELECT COUNT(1) as value FROM business_customer_forecasts WHERE churn_risk >= 0.7');
    const supplierDependencyHigh = this.scalar('SELECT COUNT(1) as value FROM business_supplier_forecasts WHERE dependency_score >= 0.8');
    const staffRiskHigh = this.scalar('SELECT COUNT(1) as value FROM business_staff_forecasts WHERE performance_risk >= 0.7');
    const forecastConfidenceAvg = this.scalar(`
      SELECT AVG(value) as value
      FROM (
        SELECT forecast_confidence as value FROM business_product_forecasts
        UNION ALL SELECT forecast_confidence as value FROM business_customer_forecasts
        UNION ALL SELECT forecast_confidence as value FROM business_supplier_forecasts
        UNION ALL SELECT forecast_confidence as value FROM business_staff_forecasts
      )
    `, 0.65);

    const customerMemory = this.row<{ dormantCount: number; totalCount: number }>(`
      SELECT
        SUM(CASE WHEN status = 'dormant' THEN 1 ELSE 0 END) as dormantCount,
        COUNT(1) as totalCount
      FROM business_customer_memory
    `);
    const dormantCustomers = Number(customerMemory?.dormantCount ?? 0);
    const customerCount = Number(customerMemory?.totalCount ?? 0);
    const dormantRatio = customerCount > 0 ? dormantCustomers / customerCount : 0;

    const salesActivity = this.row<{ total7: number; total30: number; count30: number }>(`
      SELECT
        COALESCE(SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN total ELSE 0 END), 0) as total7,
        COALESCE(SUM(total), 0) as total30,
        COUNT(1) as count30
      FROM sales
      WHERE status = 'posted'
        AND created_at >= datetime('now', '-30 days')
    `);
    const total30 = Number(salesActivity?.total30 ?? 0);
    const total7 = Number(salesActivity?.total7 ?? 0);
    const expected7 = total30 > 0 ? (total30 / 30) * 7 : 0;
    const salesActivityPenalty = Number(salesActivity?.count30 ?? 0) >= 4 && expected7 > 0 && total7 < expected7 * 0.5 ? 18 : 0;

    return {
      activeAnomalies: this.countWhere('business_anomalies', "status = 'active'"),
      criticalAnomalies: this.countWhere('business_anomalies', "status = 'active' AND severity = 'critical'"),
      highAnomalies: this.countWhere('business_anomalies', "status = 'active' AND severity = 'high'"),
      activeRecommendations: this.countWhere('business_recommendations', "status = 'active'"),
      criticalRecommendations: this.countWhere('business_recommendations', "status = 'active' AND priority = 'critical'"),
      highRecommendations: this.countWhere('business_recommendations', "status = 'active' AND priority = 'high'"),
      inventoryCriticalAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'inventory' AND severity = 'critical'"),
      inventoryHighAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'inventory' AND severity = 'high'"),
      inventoryCriticalRecommendations: this.countWhere('business_recommendations', "status = 'active' AND module = 'inventory' AND priority = 'critical'"),
      salesCriticalAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'sales' AND severity = 'critical'"),
      salesHighAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'sales' AND severity = 'high'"),
      salesMediumAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'sales' AND severity = 'medium'"),
      customerHighAnomalies: this.countWhere('business_anomalies', "status = 'active' AND anomaly_type IN ('vip_churn_risk','dormant_growth') AND severity IN ('critical','high')"),
      supplierHighAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'suppliers' AND severity IN ('critical','high')"),
      supplierCriticalRecommendations: this.countWhere('business_recommendations', "status = 'active' AND module = 'suppliers' AND priority = 'critical'"),
      staffHighAnomalies: this.countWhere('business_anomalies', "status = 'active' AND module = 'staff' AND severity IN ('critical','high')"),
      staffRecommendations: this.countWhere('business_recommendations', "status = 'active' AND module = 'staff'"),
      runtimeIssues: this.countWhere('runtime_events', "severity IN ('warning','error','critical') AND created_at >= datetime('now', '-1 day')"),
      productForecastCount,
      deadStockHigh,
      deadStockRatio: productForecastCount > 0 ? deadStockHigh / productForecastCount : 0,
      churnHigh,
      dormantCustomers,
      customerCount,
      dormantRatio,
      supplierDependencyHigh,
      staffRiskHigh,
      forecastConfidenceAvg,
      salesActivityPenalty,
      salesTotals: { total7, total30, expected7 }
    };
  }

  private computeScores(facts: any): CompanyDepartmentScores {
    const inventory = clamp(100
      - facts.inventoryCriticalAnomalies * 8
      - facts.inventoryHighAnomalies * 4
      - facts.inventoryCriticalRecommendations * 5
      - facts.deadStockRatio * 20);
    const sales = clamp(100
      - facts.salesCriticalAnomalies * 10
      - facts.salesHighAnomalies * 7
      - facts.salesMediumAnomalies * 4
      - facts.salesActivityPenalty
      - (facts.forecastConfidenceAvg < 0.5 ? 10 : 0));
    const customer = clamp(100
      - facts.customerHighAnomalies * 8
      - facts.churnHigh * 5
      - facts.dormantRatio * 20);
    const supplier = clamp(100
      - facts.supplierHighAnomalies * 10
      - facts.supplierCriticalRecommendations * 6
      - facts.supplierDependencyHigh * 8);
    const staff = clamp(100
      - facts.staffHighAnomalies * 10
      - facts.staffRiskHigh * 6
      - facts.staffRecommendations * 3);
    const operationsRisk = clamp(
      facts.criticalAnomalies * 8
      + facts.highAnomalies * 4
      + facts.criticalRecommendations * 5
      + facts.runtimeIssues * 3
    );
    const overall = clamp(round((inventory + sales + customer + supplier + staff + (100 - operationsRisk)) / 6));
    return {
      overall,
      inventory: round(inventory),
      sales: round(sales),
      customer: round(customer),
      supplier: round(supplier),
      staff: round(staff),
      operationsRisk: round(operationsRisk)
    };
  }

  private computeTopRisks(): CompanyBrainPriority[] {
    const risks: CompanyBrainPriority[] = [];
    if (this.tableExists('business_anomalies')) {
      const rows = db.prepare(`
        SELECT id, anomaly_type as anomalyType, module, severity, title, summary
        FROM business_anomalies
        WHERE status = 'active'
        ORDER BY
          CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
          last_detected_at DESC
        LIMIT 8
      `).all() as Array<Record<string, unknown>>;
      for (const row of rows) {
        risks.push({
          rank: risks.length + 1,
          title: String(row.title),
          summary: String(row.summary),
          module: String(row.module),
          severity: String(row.severity),
          sourceType: 'business_anomaly',
          sourceId: String(row.id)
        });
      }
    }

    if (risks.length < 3 && this.tableExists('business_recommendations')) {
      const rows = db.prepare(`
        SELECT id, recommendation_type as recommendationType, module, priority, title, summary
        FROM business_recommendations
        WHERE status = 'active' AND priority IN ('critical', 'high')
        ORDER BY
          CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
          urgency_score DESC,
          impact_score DESC
        LIMIT 5
      `).all() as Array<Record<string, unknown>>;
      for (const row of rows) {
        if (risks.length >= 3) break;
        risks.push({
          rank: risks.length + 1,
          title: String(row.title),
          summary: String(row.summary),
          module: String(row.module),
          severity: String(row.priority),
          sourceType: 'business_recommendation',
          sourceId: String(row.id)
        });
      }
    }

    return risks.slice(0, 3).map((risk, index) => ({ ...risk, rank: index + 1 }));
  }

  private computeTopOpportunities(): CompanyBrainOpportunity[] {
    if (!this.tableExists('business_recommendations')) return [];
    const rows = db.prepare(`
      SELECT id, recommendation_type as recommendationType, module, priority, title, summary
      FROM business_recommendations
      WHERE status = 'active'
      ORDER BY
        impact_score DESC,
        urgency_score DESC,
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        updated_at DESC
      LIMIT 6
    `).all() as Array<Record<string, unknown>>;
    return rows.slice(0, 3).map((row, index) => ({
      rank: index + 1,
      title: String(row.title),
      summary: String(row.summary),
      module: String(row.module),
      priority: String(row.priority),
      sourceType: 'business_recommendation',
      sourceId: String(row.id)
    }));
  }

  private computePriorityActions(risks: CompanyBrainPriority[], opportunities: CompanyBrainOpportunity[]): CompanyBrainPriority[] {
    const actions = risks.map((risk, index) => ({
      ...risk,
      rank: index + 1,
      title: this.actionTitleForRisk(risk),
      summary: `${risk.summary} يجب أن تتم المراجعة يدوياً بدون تنفيذ تلقائي.`
    }));
    if (actions.length >= 3) return actions.slice(0, 3);

    for (const opportunity of opportunities) {
      if (actions.length >= 3) break;
      actions.push({
        rank: actions.length + 1,
        title: `راجع الفرصة: ${opportunity.title}`,
        summary: `${opportunity.summary} هذه فرصة قراءة فقط ولا تنفذ أي إجراء.`,
        module: opportunity.module,
        severity: opportunity.priority,
        sourceType: opportunity.sourceType,
        sourceId: opportunity.sourceId
      });
    }
    return actions.slice(0, 3);
  }

  private actionTitleForRisk(risk: CompanyBrainPriority) {
    const type = String(risk.title).toLowerCase();
    if (risk.module === 'inventory' || type.includes('مخزون') || type.includes('نفاد')) return 'إعادة تعبئة المنتجات الحرجة بعد مراجعة يدوية';
    if (risk.module === 'suppliers') return 'مراجعة الاعتماد على الموردين قبل أي شراء';
    if (risk.module === 'sales') return 'مراجعة حركة المبيعات والمنتجات المتوقفة';
    if (risk.module === 'staff') return 'مراجعة أداء الفريق والأهداف يدوياً';
    return `راجع الخطر: ${risk.title}`;
  }

  private dataFromSnapshot(snapshot: CompanyBrainSnapshotRecord): BrainData {
    const topRisks = parseArray<CompanyBrainPriority>(snapshot.summary.topRisks);
    const priorityActions = snapshot.topPriorities.length ? snapshot.topPriorities : parseArray<CompanyBrainPriority>(snapshot.summary.priorityActions);
    return {
      scores: this.scoresFromSnapshot(snapshot),
      criticalIssuesCount: snapshot.criticalIssuesCount,
      highIssuesCount: snapshot.highIssuesCount,
      recommendationsCount: snapshot.recommendationsCount,
      anomalyCount: snapshot.anomalyCount,
      summary: snapshot.summary,
      topRisks: topRisks.slice(0, 3),
      topOpportunities: snapshot.topOpportunities.slice(0, 3),
      priorityActions: priorityActions.slice(0, 3)
    };
  }

  private scoresFromSnapshot(snapshot: CompanyBrainSnapshotRecord): CompanyDepartmentScores {
    return {
      overall: snapshot.overallHealthScore,
      inventory: snapshot.inventoryHealthScore,
      sales: snapshot.salesHealthScore,
      customer: snapshot.customerHealthScore,
      supplier: snapshot.supplierHealthScore,
      staff: snapshot.staffHealthScore,
      operationsRisk: snapshot.operationsRiskScore
    };
  }

  private statusLabel(score: number) {
    if (score >= 85) return 'ممتازة';
    if (score >= 70) return 'جيدة';
    if (score >= 55) return 'متوسطة';
    return 'حرجة';
  }

  private snapshotColumns() {
    return `
      id,
      overall_health_score as overallHealthScore,
      inventory_health_score as inventoryHealthScore,
      sales_health_score as salesHealthScore,
      customer_health_score as customerHealthScore,
      supplier_health_score as supplierHealthScore,
      staff_health_score as staffHealthScore,
      operations_risk_score as operationsRiskScore,
      critical_issues_count as criticalIssuesCount,
      high_issues_count as highIssuesCount,
      recommendations_count as recommendationsCount,
      anomaly_count as anomalyCount,
      summary_json as summaryJson,
      top_priorities_json as topPrioritiesJson,
      top_opportunities_json as topOpportunitiesJson,
      created_at as createdAt
    `;
  }

  private mapSnapshot(row: Record<string, unknown>): CompanyBrainSnapshotRecord {
    return {
      id: String(row.id),
      overallHealthScore: Number(row.overallHealthScore ?? 0),
      inventoryHealthScore: Number(row.inventoryHealthScore ?? 0),
      salesHealthScore: Number(row.salesHealthScore ?? 0),
      customerHealthScore: Number(row.customerHealthScore ?? 0),
      supplierHealthScore: Number(row.supplierHealthScore ?? 0),
      staffHealthScore: Number(row.staffHealthScore ?? 0),
      operationsRiskScore: Number(row.operationsRiskScore ?? 0),
      criticalIssuesCount: Number(row.criticalIssuesCount ?? 0),
      highIssuesCount: Number(row.highIssuesCount ?? 0),
      recommendationsCount: Number(row.recommendationsCount ?? 0),
      anomalyCount: Number(row.anomalyCount ?? 0),
      summary: parseRecord(row.summaryJson),
      topPriorities: parseArray<CompanyBrainPriority>(row.topPrioritiesJson),
      topOpportunities: parseArray<CompanyBrainOpportunity>(row.topOpportunitiesJson),
      createdAt: String(row.createdAt)
    };
  }

  private recordCompanyEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('company_brain_events')) return;
    db.prepare(`
      INSERT INTO company_brain_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'company.brain',
      aggregateType: 'company_brain',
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

  private countWhere(tableName: string, where: string) {
    if (!this.tableExists(tableName)) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ${tableName} WHERE ${where}`);
  }

  private row<T extends Record<string, unknown>>(sql: string): T | null {
    try {
      return (db.prepare(sql).get() as T | undefined) ?? null;
    } catch {
      return null;
    }
  }
}
