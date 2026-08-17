import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from '../assistant/assistant-planning.service.js';

export type BusinessDecisionStatus = 'recommended' | 'reviewed' | 'dismissed' | 'converted_to_plan' | 'expired';

export interface BusinessDecisionOptionRecord {
  id: string;
  decisionId: string;
  optionName: string;
  optionType: string;
  summary: string;
  pros: string[];
  cons: string[];
  riskScore: number;
  impactScore: number;
  confidenceScore: number;
  estimatedValue: number | null;
  recommended: boolean;
  rankOrder: number;
  createdAt: string;
}

export interface BusinessDecisionRecord {
  id: string;
  decisionType: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  title: string;
  problemSummary: string;
  recommendedOptionId: string | null;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  estimatedValue: number | null;
  decisionReason: Record<string, unknown>;
  sourceRootCauseId: string | null;
  sourceRecommendationId: string | null;
  sourceAlertGroupId: string | null;
  status: BusinessDecisionStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface BusinessDecisionDetails extends BusinessDecisionRecord {
  options: BusinessDecisionOptionRecord[];
}

export interface BusinessDecisionFilters {
  decisionType?: string | null;
  module?: string | null;
  status?: BusinessDecisionStatus | null;
  entityType?: string | null;
  limit?: number;
  offset?: number;
}

export interface BusinessDecisionSummary {
  updatedAt: string | null;
  totalCount: number;
  recommendedCount: number;
  reviewedCount: number;
  dismissedCount: number;
  convertedToPlanCount: number;
  inventoryCount: number;
  supplierCount: number;
  customerCount: number;
  staffCount: number;
  companyCount: number;
  topDecisions: BusinessDecisionDetails[];
}

export interface BusinessDecisionRebuildResult {
  decisionsCreatedOrUpdated: number;
  optionsCreated: number;
  recommendedCount: number;
  snapshotId: string | null;
  snapshotAt: string | null;
}

type DecisionOptionInput = {
  optionName: string;
  optionType: string;
  summary: string;
  pros: string[];
  cons: string[];
  riskScore: number;
  impactScore: number;
  confidenceScore: number;
  estimatedValue?: number | null;
};

type DecisionCandidate = {
  decisionType: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  title: string;
  problemSummary: string;
  confidenceScore: number;
  riskScore: number;
  impactScore: number;
  estimatedValue: number | null;
  decisionReason: Record<string, unknown>;
  sourceRootCauseId: string | null;
  sourceRecommendationId: string | null;
  sourceAlertGroupId: string | null;
  expiresAt: string | null;
  options: DecisionOptionInput[];
};

type SourceRow = Record<string, unknown>;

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

function addDaysIso(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + Math.max(1, Math.ceil(days)));
  return date.toISOString();
}

function severityRisk(severity: string) {
  switch (String(severity || '').toLowerCase()) {
    case 'critical':
      return 95;
    case 'high':
      return 80;
    case 'medium':
      return 55;
    default:
      return 35;
  }
}

function priorityImpact(priority: string) {
  switch (String(priority || '').toLowerCase()) {
    case 'critical':
      return 95;
    case 'high':
      return 80;
    case 'medium':
      return 55;
    default:
      return 35;
  }
}

function optionRankScore(option: DecisionOptionInput) {
  return clamp(option.impactScore * 0.45 + option.confidenceScore * 0.3 + (100 - option.riskScore) * 0.25);
}

export class BusinessDecisionService {
  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly assistantPlanningService: AssistantPlanningService
  ) {}

  rebuildStrategicDecisions(): BusinessDecisionRebuildResult {
    this.emitRuntimeEvent('business_decision.rebuild_started', 'info', { scope: 'all' });
    this.recordEvent(null, 'business_decision.rebuild_started', { scope: 'all' });
    try {
      const result = withTransaction(() => {
        const now = new Date().toISOString();
        const candidates = [
          ...this.decisionCandidatesFromRootCauses(),
          ...this.decisionCandidatesFromRecommendations(),
          ...this.decisionCandidatesFromAlertGroups()
        ];
        const touchedIds: string[] = [];
        let optionsCreated = 0;
        for (const candidate of candidates) {
          const saved = this.upsertDecision(candidate, now);
          touchedIds.push(saved.id);
          optionsCreated += saved.options.length;
        }

        if (touchedIds.length > 0) {
          const placeholders = touchedIds.map(() => '?').join(', ');
          db.prepare(`
            UPDATE business_decisions
            SET status = 'expired', updated_at = ?
            WHERE status = 'recommended' AND id NOT IN (${placeholders})
          `).run(now, ...touchedIds);
        } else {
          db.prepare(`UPDATE business_decisions SET status = 'expired', updated_at = ? WHERE status = 'recommended'`).run(now);
        }

        const summary = this.getDecisionSummary();
        const snapshot = this.recordSnapshot('all', {
          decisionsCreatedOrUpdated: candidates.length,
          optionsCreated,
          recommendedCount: summary.recommendedCount,
          inventoryCount: summary.inventoryCount,
          supplierCount: summary.supplierCount,
          companyCount: summary.companyCount
        });

        return {
          decisionsCreatedOrUpdated: candidates.length,
          optionsCreated,
          recommendedCount: summary.recommendedCount,
          snapshotId: snapshot.id,
          snapshotAt: snapshot.createdAt
        };
      });
      this.emitRuntimeEvent('business_decision.rebuild_completed', 'info', result);
      this.recordEvent(null, 'business_decision.rebuild_completed', result);
      return result;
    } catch (error) {
      const payload = {
        scope: 'all',
        error: error instanceof Error ? error.message : String(error)
      };
      this.emitRuntimeEvent('business_decision.rebuild_failed', 'warning', payload);
      this.recordEvent(null, 'business_decision.rebuild_failed', payload);
      throw error;
    }
  }

  getDecisionSummary(): BusinessDecisionSummary {
    return {
      updatedAt: this.stringValue(`SELECT MAX(updated_at) as value FROM business_decisions`),
      totalCount: this.countWhere(`1 = 1`),
      recommendedCount: this.countWhere(`status = 'recommended'`),
      reviewedCount: this.countWhere(`status = 'reviewed'`),
      dismissedCount: this.countWhere(`status = 'dismissed'`),
      convertedToPlanCount: this.countWhere(`status = 'converted_to_plan'`),
      inventoryCount: this.countWhere(`status = 'recommended' AND module = 'inventory'`),
      supplierCount: this.countWhere(`status = 'recommended' AND module IN ('supplier', 'suppliers')`),
      customerCount: this.countWhere(`status = 'recommended' AND module = 'customer'`),
      staffCount: this.countWhere(`status = 'recommended' AND module = 'staff'`),
      companyCount: this.countWhere(`status = 'recommended' AND module = 'company'`),
      topDecisions: this.listTopDecisions(5)
    };
  }

  listDecisions(filters: BusinessDecisionFilters = {}): BusinessDecisionDetails[] {
    if (!this.tableExists('business_decisions')) return [];
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.decisionType) {
      clauses.push('decision_type = ?');
      params.push(filters.decisionType);
    }
    if (filters.module) {
      clauses.push('module = ?');
      params.push(filters.module);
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
      SELECT ${this.decisionColumns()}
      FROM business_decisions
      ${where}
      ORDER BY
        CASE status WHEN 'recommended' THEN 4 WHEN 'reviewed' THEN 3 ELSE 1 END DESC,
        impact_score DESC,
        confidence_score DESC,
        risk_score ASC,
        updated_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as SourceRow[];
    return rows.map((row) => this.withOptions(this.mapDecisionRow(row)));
  }

  listTopDecisions(limit = 5) {
    return this.listDecisions({ status: 'recommended', limit });
  }

  listInventoryDecisions() {
    return this.listDecisions({ status: 'recommended', module: 'inventory', limit: 20 });
  }

  listSupplierDecisions() {
    if (!this.tableExists('business_decisions')) return [];
    const rows = db.prepare(`
      SELECT ${this.decisionColumns()}
      FROM business_decisions
      WHERE status = 'recommended' AND module IN ('supplier', 'suppliers')
      ORDER BY impact_score DESC, confidence_score DESC, risk_score ASC, updated_at DESC
      LIMIT 20
    `).all() as SourceRow[];
    return rows.map((row) => this.withOptions(this.mapDecisionRow(row)));
  }

  listCustomerDecisions() {
    return this.listDecisions({ status: 'recommended', module: 'customer', limit: 20 });
  }

  listStaffDecisions() {
    return this.listDecisions({ status: 'recommended', module: 'staff', limit: 20 });
  }

  getDecision(id: string): BusinessDecisionDetails | null {
    const decision = this.findDecisionByIdPrefix(id);
    return decision ? this.withOptions(decision) : null;
  }

  markReviewed(id: string): BusinessDecisionDetails {
    return this.transitionDecision(id, 'reviewed', 'business_decision.reviewed');
  }

  dismissDecision(id: string): BusinessDecisionDetails {
    return this.transitionDecision(id, 'dismissed', 'business_decision.dismissed');
  }

  convertDecisionToAssistantPlan(id: string): { decision: BusinessDecisionDetails; plan: AssistantPlanRecord } {
    const decision = this.getDecision(id);
    if (!decision) throw new Error(`Decision not found: ${id}`);
    const planType = this.planTypeForDecision(decision);
    const recommendedOption = decision.options.find((option) => option.id === decision.recommendedOptionId || option.recommended) ?? decision.options[0] ?? null;
    const plan = this.assistantPlanningService.createPlan({
      planType,
      text: `${decision.title}\n${decision.problemSummary}\n${recommendedOption ? recommendedOption.summary : ''}`,
      channel: 'in_app',
      userId: null,
      chatId: null,
      context: {
        source: 'business_decision',
        decisionId: decision.id,
        decisionType: decision.decisionType,
        recommendedOptionId: decision.recommendedOptionId,
        recommendedOption: recommendedOption ? {
          optionName: recommendedOption.optionName,
          optionType: recommendedOption.optionType,
          summary: recommendedOption.summary
        } : null,
        sourceRootCauseId: decision.sourceRootCauseId,
        sourceRecommendationId: decision.sourceRecommendationId,
        sourceAlertGroupId: decision.sourceAlertGroupId,
        noDraftInBI9: true,
        noApproval: true,
        noBusinessExecution: true
      }
    });
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE business_decisions
      SET status = 'converted_to_plan', updated_at = ?
      WHERE id = ?
    `).run(now, decision.id);
    this.recordEvent(decision.id, 'business_decision.converted_to_plan', { planId: plan.id, planType });
    this.emitRuntimeEvent('business_decision.converted_to_plan', 'info', {
      decisionId: decision.id,
      decisionType: decision.decisionType,
      planId: plan.id,
      planType
    }, decision.id);
    const updated = this.getDecision(decision.id);
    if (!updated) throw new Error(`Decision could not be loaded after conversion: ${decision.id}`);
    return { decision: updated, plan };
  }

  private decisionCandidatesFromRootCauses(): DecisionCandidate[] {
    if (!this.tableExists('business_root_causes')) return [];
    const rows = db.prepare(`
      SELECT id, root_cause_type as rootCauseType, module, severity, title, summary,
             primary_cause as primaryCause, evidence_json as evidenceJson, impact_json as impactJson,
             confidence_score as confidenceScore, source_alert_group_id as sourceAlertGroupId,
             source_recommendation_id as sourceRecommendationId
      FROM business_root_causes
      WHERE status = 'active'
      ORDER BY CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               confidence_score DESC
      LIMIT 30
    `).all() as SourceRow[];
    return rows.flatMap((row) => {
      const type = String(row.rootCauseType);
      if (type === 'inventory.stockout_pressure') return [this.inventoryStockoutDecisionFromRootCause(row)];
      if (type === 'inventory.dead_stock_pressure') return [this.deadStockDecisionFromRootCause(row)];
      if (type === 'supplier.dependency_risk') return [this.supplierDependencyDecisionFromRootCause(row)];
      if (type === 'company.low_health_score') return [this.companyRecoveryDecisionFromRootCause(row)];
      if (type.includes('customer')) return [this.customerDecisionFromRootCause(row)];
      if (type.includes('staff')) return [this.staffDecisionFromRootCause(row)];
      return [];
    });
  }

  private decisionCandidatesFromRecommendations(): DecisionCandidate[] {
    if (!this.tableExists('business_recommendations')) return [];
    const rootCauseRecommendationIds = this.activeRootCauseSourceIds('source_recommendation_id');
    const rows = db.prepare(`
      SELECT id, recommendation_type as recommendationType, module, title, summary,
             entity_type as entityType, entity_id as entityId, priority,
             impact_score as impactScore, urgency_score as urgencyScore,
             confidence_score as confidenceScore, estimated_value as estimatedValue,
             reason_json as reasonJson, suggested_action_json as suggestedActionJson
      FROM business_recommendations
      WHERE status = 'active'
      ORDER BY CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
               urgency_score DESC, impact_score DESC
      LIMIT 25
    `).all() as SourceRow[];
    return rows
      .filter((row) => !rootCauseRecommendationIds.has(String(row.id)))
      .flatMap((row) => this.decisionFromRecommendation(row));
  }

  private decisionCandidatesFromAlertGroups(): DecisionCandidate[] {
    if (!this.tableExists('business_alert_groups')) return [];
    const rootCauseAlertIds = this.activeRootCauseSourceIds('source_alert_group_id');
    const rows = db.prepare(`
      SELECT id, group_key as groupKey, group_type as groupType, module, severity, title, summary,
             alert_count as alertCount, critical_count as criticalCount, high_count as highCount,
             priority_score as priorityScore, urgency_score as urgencyScore,
             impact_score as impactScore, confidence_score as confidenceScore,
             recommended_action_json as recommendedActionJson
      FROM business_alert_groups
      WHERE status = 'active'
      ORDER BY priority_score DESC, urgency_score DESC
      LIMIT 15
    `).all() as SourceRow[];
    return rows
      .filter((row) => !rootCauseAlertIds.has(String(row.id)))
      .flatMap((row) => this.decisionFromAlertGroup(row));
  }

  private inventoryStockoutDecisionFromRootCause(row: SourceRow): DecisionCandidate {
    const evidence = parseRecord(row.evidenceJson);
    const risk = severityRisk(String(row.severity));
    const impact = clamp(safeNumber(parseRecord(row.impactJson).affectedProducts, 0) * 8 + risk * 0.35);
    const confidence = clamp(safeNumber(row.confidenceScore, 70));
    return {
      decisionType: 'inventory_stockout_recovery',
      module: 'inventory',
      entityType: null,
      entityId: null,
      title: 'قرار استعادة ضغط نفاد المخزون',
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: risk,
      impactScore: impact,
      estimatedValue: null,
      decisionReason: {
        source: 'root_cause',
        rootCauseType: row.rootCauseType,
        evidence,
        primaryCause: row.primaryCause
      },
      sourceRootCauseId: String(row.id),
      sourceRecommendationId: row.sourceRecommendationId ? String(row.sourceRecommendationId) : null,
      sourceAlertGroupId: row.sourceAlertGroupId ? String(row.sourceAlertGroupId) : null,
      expiresAt: addDaysIso(14),
      options: this.inventoryStockoutOptions(confidence)
    };
  }

  private deadStockDecisionFromRootCause(row: SourceRow): DecisionCandidate {
    const evidence = parseRecord(row.evidenceJson);
    const risk = severityRisk(String(row.severity));
    const impact = clamp(safeNumber(parseRecord(row.impactJson).affectedProducts, 0) * 5 + risk * 0.25);
    const confidence = clamp(safeNumber(row.confidenceScore, 65));
    return {
      decisionType: 'inventory_dead_stock_decision',
      module: 'inventory',
      entityType: null,
      entityId: null,
      title: 'قرار معالجة المخزون الراكد',
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: risk,
      impactScore: impact,
      estimatedValue: null,
      decisionReason: {
        source: 'root_cause',
        rootCauseType: row.rootCauseType,
        evidence,
        primaryCause: row.primaryCause
      },
      sourceRootCauseId: String(row.id),
      sourceRecommendationId: row.sourceRecommendationId ? String(row.sourceRecommendationId) : null,
      sourceAlertGroupId: row.sourceAlertGroupId ? String(row.sourceAlertGroupId) : null,
      expiresAt: addDaysIso(21),
      options: this.deadStockOptions(confidence)
    };
  }

  private supplierDependencyDecisionFromRootCause(row: SourceRow): DecisionCandidate {
    const evidence = parseRecord(row.evidenceJson);
    const risk = severityRisk(String(row.severity));
    const confidence = clamp(safeNumber(row.confidenceScore, 65));
    return {
      decisionType: 'supplier_dependency_decision',
      module: 'supplier',
      entityType: null,
      entityId: null,
      title: 'قرار تقليل اعتماد الموردين',
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: risk,
      impactScore: clamp(75 + safeNumber(evidence.highDependencySuppliers, 0) * 5),
      estimatedValue: null,
      decisionReason: {
        source: 'root_cause',
        rootCauseType: row.rootCauseType,
        evidence,
        primaryCause: row.primaryCause
      },
      sourceRootCauseId: String(row.id),
      sourceRecommendationId: row.sourceRecommendationId ? String(row.sourceRecommendationId) : null,
      sourceAlertGroupId: row.sourceAlertGroupId ? String(row.sourceAlertGroupId) : null,
      expiresAt: addDaysIso(30),
      options: this.supplierDependencyOptions(confidence)
    };
  }

  private companyRecoveryDecisionFromRootCause(row: SourceRow): DecisionCandidate {
    const evidence = parseRecord(row.evidenceJson);
    const risk = severityRisk(String(row.severity));
    const confidence = clamp(safeNumber(row.confidenceScore, 70));
    return {
      decisionType: 'company_recovery_priority',
      module: 'company',
      entityType: null,
      entityId: null,
      title: 'قرار أولوية تعافي الشركة',
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: risk,
      impactScore: clamp(100 - safeNumber(evidence.overallHealthScore, 60) + safeNumber(evidence.operationsRiskScore, 0) * 0.5),
      estimatedValue: null,
      decisionReason: {
        source: 'root_cause',
        rootCauseType: row.rootCauseType,
        evidence,
        primaryCause: row.primaryCause
      },
      sourceRootCauseId: String(row.id),
      sourceRecommendationId: null,
      sourceAlertGroupId: row.sourceAlertGroupId ? String(row.sourceAlertGroupId) : null,
      expiresAt: addDaysIso(14),
      options: this.companyRecoveryOptions(confidence)
    };
  }

  private customerDecisionFromRootCause(row: SourceRow): DecisionCandidate {
    const confidence = clamp(safeNumber(row.confidenceScore, 55));
    return {
      decisionType: 'customer_retention_decision',
      module: 'customer',
      entityType: null,
      entityId: null,
      title: 'قرار احتفاظ بالعملاء',
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: severityRisk(String(row.severity)),
      impactScore: 65,
      estimatedValue: null,
      decisionReason: { source: 'root_cause', rootCauseType: row.rootCauseType, evidence: parseRecord(row.evidenceJson) },
      sourceRootCauseId: String(row.id),
      sourceRecommendationId: null,
      sourceAlertGroupId: null,
      expiresAt: addDaysIso(30),
      options: this.customerOptions(confidence)
    };
  }

  private staffDecisionFromRootCause(row: SourceRow): DecisionCandidate {
    const confidence = clamp(safeNumber(row.confidenceScore, 55));
    return {
      decisionType: 'staff_performance_decision',
      module: 'staff',
      entityType: null,
      entityId: null,
      title: 'قرار مراجعة أداء الموظفين',
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: severityRisk(String(row.severity)),
      impactScore: 60,
      estimatedValue: null,
      decisionReason: { source: 'root_cause', rootCauseType: row.rootCauseType, evidence: parseRecord(row.evidenceJson) },
      sourceRootCauseId: String(row.id),
      sourceRecommendationId: null,
      sourceAlertGroupId: null,
      expiresAt: addDaysIso(30),
      options: this.staffOptions(confidence)
    };
  }

  private decisionFromRecommendation(row: SourceRow): DecisionCandidate[] {
    const type = String(row.recommendationType);
    const moduleName = String(row.module);
    const priority = String(row.priority);
    const confidence = clamp(safeNumber(row.confidenceScore, 55));
    const impact = clamp(safeNumber(row.impactScore, priorityImpact(priority)));
    const risk = clamp(100 - safeNumber(row.urgencyScore, 40) * 0.35 + (priority === 'critical' ? 20 : 0));
    const base = {
      module: moduleName === 'suppliers' ? 'supplier' : moduleName,
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      title: `قرار مبني على توصية: ${String(row.title)}`,
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: risk,
      impactScore: impact,
      estimatedValue: row.estimatedValue === null || row.estimatedValue === undefined ? null : safeNumber(row.estimatedValue, 0),
      decisionReason: {
        source: 'business_recommendation',
        recommendationType: type,
        priority,
        reason: parseRecord(row.reasonJson),
        suggestedAction: parseRecord(row.suggestedActionJson)
      },
      sourceRootCauseId: null,
      sourceRecommendationId: String(row.id),
      sourceAlertGroupId: null,
      expiresAt: addDaysIso(21)
    };

    if (['restock_now', 'restock_soon', 'review_stockout'].includes(type)) {
      return [{ ...base, decisionType: 'inventory_restock_decision', module: 'inventory', options: this.inventoryStockoutOptions(confidence) }];
    }
    if (['reduce_dead_stock', 'campaign_opportunity', 'coupon_opportunity'].includes(type)) {
      return [{ ...base, decisionType: 'inventory_dead_stock_decision', module: 'inventory', options: this.deadStockOptions(confidence) }];
    }
    if (['preferred_supplier', 'supplier_risk_review', 'review_supplier', 'buy_from_supplier', 'delay_purchase'].includes(type)) {
      return [{ ...base, decisionType: 'supplier_purchase_decision', module: 'supplier', options: this.supplierDependencyOptions(confidence) }];
    }
    if (['reactivate_customer', 'customer_followup'].includes(type)) {
      return [{ ...base, decisionType: 'customer_reactivation_decision', module: 'customer', options: this.customerOptions(confidence) }];
    }
    if (type === 'vip_retention') {
      return [{ ...base, decisionType: 'customer_retention_decision', module: 'customer', options: this.customerOptions(confidence) }];
    }
    if (['staff_bonus_review', 'staff_training_review', 'target_review'].includes(type)) {
      return [{ ...base, decisionType: 'staff_performance_decision', module: 'staff', options: this.staffOptions(confidence) }];
    }
    return [];
  }

  private decisionFromAlertGroup(row: SourceRow): DecisionCandidate[] {
    const groupKey = String(row.groupKey);
    const confidence = clamp(safeNumber(row.confidenceScore, 60));
    const base = {
      entityType: null,
      entityId: null,
      title: `قرار مبني على مجموعة تنبيهات: ${String(row.title)}`,
      problemSummary: String(row.summary),
      confidenceScore: confidence,
      riskScore: severityRisk(String(row.severity)),
      impactScore: clamp(safeNumber(row.impactScore, 60)),
      estimatedValue: null,
      decisionReason: {
        source: 'business_alert_group',
        groupKey,
        groupType: row.groupType,
        alertCount: safeNumber(row.alertCount, 0),
        criticalCount: safeNumber(row.criticalCount, 0),
        highCount: safeNumber(row.highCount, 0),
        recommendedAction: parseRecord(row.recommendedActionJson)
      },
      sourceRootCauseId: null,
      sourceRecommendationId: null,
      sourceAlertGroupId: String(row.id),
      expiresAt: addDaysIso(14)
    };
    if (groupKey.includes('stockout')) {
      return [{ ...base, decisionType: 'inventory_stockout_recovery', module: 'inventory', options: this.inventoryStockoutOptions(confidence) }];
    }
    if (groupKey.includes('dead_stock')) {
      return [{ ...base, decisionType: 'inventory_dead_stock_decision', module: 'inventory', options: this.deadStockOptions(confidence) }];
    }
    if (groupKey.includes('supplier')) {
      return [{ ...base, decisionType: 'supplier_dependency_decision', module: 'supplier', options: this.supplierDependencyOptions(confidence) }];
    }
    if (groupKey.includes('company_brain')) {
      return [{ ...base, decisionType: 'operations_risk_decision', module: 'company', options: this.companyRecoveryOptions(confidence) }];
    }
    return [];
  }

  private inventoryStockoutOptions(confidence: number): DecisionOptionInput[] {
    return [
      {
        optionName: 'شراء فوري',
        optionType: 'immediate_purchase_review',
        summary: 'مراجعة شراء فوري يدوي للمنتجات الحرجة. لا يتم إنشاء طلب شراء تلقائيًا.',
        pros: ['يعالج ضغط النفاد بسرعة', 'مناسب للمنتجات ذات مخزون صفر'],
        cons: ['مخاطر شراء قبل مراجعة المورد', 'قد يرفع الضغط النقدي'],
        riskScore: 70,
        impactScore: 95,
        confidenceScore: confidence
      },
      {
        optionName: 'خطة شراء يدوية',
        optionType: 'manual_purchase_plan',
        summary: 'تحويل القرار إلى خطة شراء للمراجعة فقط، ثم تنفيذ يدوي من داخل النظام لاحقًا.',
        pros: ['يوازن السرعة مع الرقابة', 'يحافظ على مسار الموافقات'],
        cons: ['أبطأ من الشراء الفوري'],
        riskScore: 35,
        impactScore: 88,
        confidenceScore: clamp(confidence + 3)
      },
      {
        optionName: 'انتظار',
        optionType: 'wait_and_monitor',
        summary: 'عدم اتخاذ إجراء الآن والاكتفاء بالمراقبة.',
        pros: ['لا يضيف تكلفة فورية'],
        cons: ['يزيد خطر نفاد المنتجات', 'لا يعالج سبب المشكلة'],
        riskScore: 95,
        impactScore: 8,
        confidenceScore: 45
      },
      {
        optionName: 'مراجعة المورد',
        optionType: 'supplier_review',
        summary: 'مراجعة الموردين قبل أي شراء يدوي.',
        pros: ['يقلل مخاطر الاعتماد على مورد ضعيف', 'يدعم تفاوض أفضل'],
        cons: ['لا يعالج النفاد فورًا'],
        riskScore: 45,
        impactScore: 70,
        confidenceScore: clamp(confidence - 5)
      }
    ];
  }

  private deadStockOptions(confidence: number): DecisionOptionInput[] {
    return [
      {
        optionName: 'حملة تصفية',
        optionType: 'clearance_campaign_review',
        summary: 'مراجعة حملة تصفية للمخزون الراكد بدون إنشاء حملة أو إرسال WhatsApp تلقائيًا.',
        pros: ['قد يحرك المخزون الراكد', 'يرفع السيولة'],
        cons: ['قد يخفض الهامش', 'يحتاج مراجعة رسائل وأسعار'],
        riskScore: 55,
        impactScore: 75,
        confidenceScore: confidence
      },
      {
        optionName: 'خصم يدوي',
        optionType: 'manual_discount_review',
        summary: 'مراجعة خصم يدوي على نطاق محدود بدون تعديل أسعار تلقائي.',
        pros: ['تحكم أكبر من الحملة العامة', 'يناسب المنتجات المختارة'],
        cons: ['يحتاج تنفيذ يدوي دقيق'],
        riskScore: 35,
        impactScore: 68,
        confidenceScore: clamp(confidence + 2)
      },
      {
        optionName: 'إيقاف إعادة الشراء',
        optionType: 'stop_reorder_review',
        summary: 'منع إعادة شراء الأصناف الراكدة بعد مراجعة يدوية.',
        pros: ['يمنع تراكم مخزون إضافي', 'منخفض المخاطر'],
        cons: ['لا يصرف المخزون الحالي مباشرة'],
        riskScore: 25,
        impactScore: 70,
        confidenceScore: clamp(confidence + 4)
      },
      {
        optionName: 'مراجعة السعر',
        optionType: 'price_review_only',
        summary: 'مراجعة السعر كخيار تحليلي فقط بدون تعديل سعر تلقائي.',
        pros: ['قد يكشف تسعيرًا غير مناسب', 'يساعد القرار التجاري'],
        cons: ['لا يوجد أثر مباشر بدون تنفيذ يدوي'],
        riskScore: 45,
        impactScore: 62,
        confidenceScore: clamp(confidence - 4)
      }
    ];
  }

  private supplierDependencyOptions(confidence: number): DecisionOptionInput[] {
    return [
      {
        optionName: 'الاستمرار مع المورد',
        optionType: 'continue_supplier',
        summary: 'الاستمرار مع المورد الحالي مع متابعة المخاطر.',
        pros: ['أسرع وأقل احتكاكًا تشغيليًا'],
        cons: ['يبقي الاعتماد كما هو'],
        riskScore: 70,
        impactScore: 45,
        confidenceScore: clamp(confidence - 8)
      },
      {
        optionName: 'البحث عن مورد بديل',
        optionType: 'find_alternative_supplier',
        summary: 'فتح مراجعة مورد بديل بدون إنشاء طلب شراء.',
        pros: ['يقلل الاعتماد طويل الأجل', 'يدعم التفاوض'],
        cons: ['يحتاج وقت ومراجعة جودة'],
        riskScore: 45,
        impactScore: 78,
        confidenceScore: confidence
      },
      {
        optionName: 'تقسيم الشراء',
        optionType: 'split_purchase_review',
        summary: 'مراجعة تقسيم الشراء يدويًا بين أكثر من مورد عند توفر بيانات الموردين.',
        pros: ['يخفض خطر الاعتماد', 'يحافظ على توفر المنتجات'],
        cons: ['قد يزيد تعقيد المتابعة'],
        riskScore: 38,
        impactScore: 82,
        confidenceScore: clamp(confidence + 3)
      },
      {
        optionName: 'تأجيل الشراء',
        optionType: 'delay_purchase_review',
        summary: 'تأجيل الشراء للمراجعة عندما يكون الخطر أعلى من العائد.',
        pros: ['يتجنب قرار شراء متسرع'],
        cons: ['قد يزيد خطر النفاد إذا كان المخزون حرجًا'],
        riskScore: 65,
        impactScore: 35,
        confidenceScore: clamp(confidence - 5)
      }
    ];
  }

  private companyRecoveryOptions(confidence: number): DecisionOptionInput[] {
    return [
      {
        optionName: 'أولوية تعافي المخزون',
        optionType: 'inventory_recovery_first',
        summary: 'جعل تعافي المخزون أول قرار تشغيلي مع خطة يدوية فقط.',
        pros: ['يعالج المؤشر الأكثر ضغطًا', 'مرتبط بتنبيهات حرجة'],
        cons: ['قد يحتاج مراجعة موردين وسيولة'],
        riskScore: 42,
        impactScore: 92,
        confidenceScore: confidence
      },
      {
        optionName: 'مراجعة أعلى المخاطر',
        optionType: 'review_top_risks',
        summary: 'مراجعة أولويات المخاطر في Company Brain بدون تنفيذ.',
        pros: ['أوسع من المخزون فقط', 'يحافظ على رؤية تنفيذية'],
        cons: ['أقل مباشرة من خطة المخزون'],
        riskScore: 30,
        impactScore: 78,
        confidenceScore: clamp(confidence + 2)
      },
      {
        optionName: 'مراجعة الموردين أولًا',
        optionType: 'supplier_strategy_first',
        summary: 'بدء مراجعة الموردين قبل أي شراء يدوي.',
        pros: ['يقلل خطر قرارات شراء خاطئة'],
        cons: ['قد لا يعالج الضغط العاجل سريعًا'],
        riskScore: 45,
        impactScore: 72,
        confidenceScore: clamp(confidence - 4)
      },
      {
        optionName: 'انتظار ومراقبة',
        optionType: 'wait_and_monitor',
        summary: 'عدم تحويل القرار إلى خطة والاكتفاء بالمراقبة.',
        pros: ['لا يغير العمليات'],
        cons: ['لا يعالج المخاطر الحالية'],
        riskScore: 90,
        impactScore: 10,
        confidenceScore: 40
      }
    ];
  }

  private customerOptions(confidence: number): DecisionOptionInput[] {
    return [
      {
        optionName: 'خطة إعادة تنشيط',
        optionType: 'reactivation_plan_review',
        summary: 'تحويل القرار إلى خطة تواصل للمراجعة فقط بدون حملة أو WhatsApp.',
        pros: ['يعالج خطر توقف العملاء', 'قابل للمراجعة قبل التنفيذ'],
        cons: ['لا يرسل أي تواصل تلقائيًا'],
        riskScore: 35,
        impactScore: 70,
        confidenceScore: confidence
      },
      {
        optionName: 'متابعة يدوية',
        optionType: 'manual_followup_review',
        summary: 'مراجعة قائمة العملاء يدويًا قبل أي تواصل.',
        pros: ['أقل مخاطرة على خصوصية العملاء'],
        cons: ['أبطأ من خطة حملة منظمة'],
        riskScore: 25,
        impactScore: 55,
        confidenceScore: clamp(confidence + 2)
      },
      {
        optionName: 'انتظار',
        optionType: 'wait_and_monitor',
        summary: 'الانتظار مع متابعة مؤشرات العملاء فقط.',
        pros: ['لا يضيف تكلفة أو تواصل'],
        cons: ['قد يزيد خطر فقدان العملاء'],
        riskScore: 70,
        impactScore: 20,
        confidenceScore: 45
      }
    ];
  }

  private staffOptions(confidence: number): DecisionOptionInput[] {
    return [
      {
        optionName: 'مراجعة تدريب',
        optionType: 'training_review',
        summary: 'مراجعة احتياج التدريب يدويًا بدون تغيير أهداف أو عمولات.',
        pros: ['يعالج الأداء الضعيف بهدوء', 'لا يغير الرواتب تلقائيًا'],
        cons: ['يحتاج متابعة إدارية'],
        riskScore: 28,
        impactScore: 65,
        confidenceScore: confidence
      },
      {
        optionName: 'مراجعة الهدف',
        optionType: 'target_review',
        summary: 'مراجعة الهدف يدويًا بدون تحديث تلقائي.',
        pros: ['يربط القرار بالأداء الفعلي'],
        cons: ['قد يحتاج بيانات إضافية'],
        riskScore: 35,
        impactScore: 58,
        confidenceScore: clamp(confidence - 2)
      },
      {
        optionName: 'مكافأة مراجعة',
        optionType: 'bonus_review',
        summary: 'مراجعة مكافأة فقط عند وجود أداء مرتفع مدعوم بالبيانات.',
        pros: ['يدعم التحفيز'],
        cons: ['لا يصلح الأداء الضعيف وحده'],
        riskScore: 40,
        impactScore: 50,
        confidenceScore: clamp(confidence - 5)
      }
    ];
  }

  private upsertDecision(candidate: DecisionCandidate, now: string): BusinessDecisionDetails {
    const existing = this.findExistingCandidate(candidate);
    const nextStatus = existing && existing.status === 'expired' ? 'recommended' : existing?.status ?? 'recommended';
    const decisionId = existing?.id ?? crypto.randomUUID();
    if (existing) {
      db.prepare(`
        UPDATE business_decisions
        SET entity_type = ?, entity_id = ?, title = ?, problem_summary = ?,
            confidence_score = ?, risk_score = ?, impact_score = ?, estimated_value = ?,
            decision_reason_json = ?, source_root_cause_id = ?, source_recommendation_id = ?,
            source_alert_group_id = ?, status = ?, updated_at = ?, expires_at = ?
        WHERE id = ?
      `).run(
        candidate.entityType,
        candidate.entityId,
        candidate.title,
        candidate.problemSummary,
        candidate.confidenceScore,
        candidate.riskScore,
        candidate.impactScore,
        candidate.estimatedValue,
        JSON.stringify(candidate.decisionReason),
        candidate.sourceRootCauseId,
        candidate.sourceRecommendationId,
        candidate.sourceAlertGroupId,
        nextStatus,
        now,
        candidate.expiresAt,
        decisionId
      );
    } else {
      db.prepare(`
        INSERT INTO business_decisions (
          id, decision_type, module, entity_type, entity_id, title, problem_summary,
          recommended_option_id, confidence_score, risk_score, impact_score, estimated_value,
          decision_reason_json, source_root_cause_id, source_recommendation_id, source_alert_group_id,
          status, created_at, updated_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'recommended', ?, ?, ?)
      `).run(
        decisionId,
        candidate.decisionType,
        candidate.module,
        candidate.entityType,
        candidate.entityId,
        candidate.title,
        candidate.problemSummary,
        candidate.confidenceScore,
        candidate.riskScore,
        candidate.impactScore,
        candidate.estimatedValue,
        JSON.stringify(candidate.decisionReason),
        candidate.sourceRootCauseId,
        candidate.sourceRecommendationId,
        candidate.sourceAlertGroupId,
        now,
        now,
        candidate.expiresAt
      );
      this.recordEvent(decisionId, 'business_decision.created', { decisionType: candidate.decisionType, module: candidate.module });
      this.emitRuntimeEvent('business_decision.created', candidate.riskScore >= 80 ? 'warning' : 'info', {
        decisionId,
        decisionType: candidate.decisionType,
        module: candidate.module
      }, decisionId);
    }

    const recommendedOptionId = this.replaceOptions(decisionId, candidate.options, now);
    db.prepare(`UPDATE business_decisions SET recommended_option_id = ? WHERE id = ?`).run(recommendedOptionId, decisionId);
    const saved = this.getDecision(decisionId);
    if (!saved) throw new Error(`Decision could not be loaded after save: ${decisionId}`);
    return saved;
  }

  private replaceOptions(decisionId: string, options: DecisionOptionInput[], now: string) {
    db.prepare(`DELETE FROM business_decision_options WHERE decision_id = ?`).run(decisionId);
    const ranked = options
      .map((option) => ({ option, rankScore: optionRankScore(option) }))
      .sort((a, b) => b.rankScore - a.rankScore);
    let recommendedOptionId: string | null = null;
    ranked.forEach(({ option }, index) => {
      const id = crypto.randomUUID();
      if (index === 0) recommendedOptionId = id;
      db.prepare(`
        INSERT INTO business_decision_options (
          id, decision_id, option_name, option_type, summary, pros_json, cons_json,
          risk_score, impact_score, confidence_score, estimated_value, recommended, rank_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        decisionId,
        option.optionName,
        option.optionType,
        option.summary,
        JSON.stringify(option.pros),
        JSON.stringify(option.cons),
        option.riskScore,
        option.impactScore,
        option.confidenceScore,
        option.estimatedValue ?? null,
        index === 0 ? 1 : 0,
        index + 1,
        now
      );
    });
    return recommendedOptionId;
  }

  private findExistingCandidate(candidate: DecisionCandidate): BusinessDecisionRecord | null {
    const row = db.prepare(`
      SELECT ${this.decisionColumns()}
      FROM business_decisions
      WHERE decision_type = ?
        AND module = ?
        AND (entity_id = ? OR (entity_id IS NULL AND ? IS NULL))
        AND (source_root_cause_id = ? OR (source_root_cause_id IS NULL AND ? IS NULL))
        AND (source_recommendation_id = ? OR (source_recommendation_id IS NULL AND ? IS NULL))
        AND (source_alert_group_id = ? OR (source_alert_group_id IS NULL AND ? IS NULL))
      ORDER BY updated_at DESC
      LIMIT 1
    `).get(
      candidate.decisionType,
      candidate.module,
      candidate.entityId,
      candidate.entityId,
      candidate.sourceRootCauseId,
      candidate.sourceRootCauseId,
      candidate.sourceRecommendationId,
      candidate.sourceRecommendationId,
      candidate.sourceAlertGroupId,
      candidate.sourceAlertGroupId
    ) as SourceRow | undefined;
    return row ? this.mapDecisionRow(row) : null;
  }

  private transitionDecision(id: string, status: BusinessDecisionStatus, runtimeEventType: string): BusinessDecisionDetails {
    const decision = this.getDecision(id);
    if (!decision) throw new Error(`Decision not found: ${id}`);
    if (decision.status === status) return decision;
    const now = new Date().toISOString();
    db.prepare(`UPDATE business_decisions SET status = ?, updated_at = ? WHERE id = ?`).run(status, now, decision.id);
    this.recordEvent(decision.id, runtimeEventType, { previousStatus: decision.status, status });
    this.emitRuntimeEvent(runtimeEventType, 'info', {
      decisionId: decision.id,
      decisionType: decision.decisionType,
      previousStatus: decision.status,
      status
    }, decision.id);
    const updated = this.getDecision(decision.id);
    if (!updated) throw new Error(`Decision could not be loaded after transition: ${decision.id}`);
    return updated;
  }

  private findDecisionByIdPrefix(prefix: string): BusinessDecisionRecord | null {
    if (!this.tableExists('business_decisions')) return null;
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT ${this.decisionColumns()}
      FROM business_decisions
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 2
    `).all(`${cleaned}%`) as SourceRow[];
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Decision ID prefix is ambiguous');
    return this.mapDecisionRow(rows[0]);
  }

  private withOptions(decision: BusinessDecisionRecord): BusinessDecisionDetails {
    return {
      ...decision,
      options: this.listDecisionOptions(decision.id)
    };
  }

  private listDecisionOptions(decisionId: string): BusinessDecisionOptionRecord[] {
    if (!this.tableExists('business_decision_options')) return [];
    const rows = db.prepare(`
      SELECT id, decision_id as decisionId, option_name as optionName, option_type as optionType,
             summary, pros_json as prosJson, cons_json as consJson,
             risk_score as riskScore, impact_score as impactScore, confidence_score as confidenceScore,
             estimated_value as estimatedValue, recommended, rank_order as rankOrder, created_at as createdAt
      FROM business_decision_options
      WHERE decision_id = ?
      ORDER BY rank_order ASC
    `).all(decisionId) as SourceRow[];
    return rows.map((row) => ({
      id: String(row.id),
      decisionId: String(row.decisionId),
      optionName: String(row.optionName),
      optionType: String(row.optionType),
      summary: String(row.summary),
      pros: parseStringArray(row.prosJson),
      cons: parseStringArray(row.consJson),
      riskScore: safeNumber(row.riskScore, 0),
      impactScore: safeNumber(row.impactScore, 0),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      estimatedValue: row.estimatedValue === null || row.estimatedValue === undefined ? null : safeNumber(row.estimatedValue, 0),
      recommended: Boolean(row.recommended),
      rankOrder: safeNumber(row.rankOrder, 0),
      createdAt: String(row.createdAt)
    }));
  }

  private activeRootCauseSourceIds(column: 'source_recommendation_id' | 'source_alert_group_id') {
    const ids = new Set<string>();
    if (!this.tableExists('business_root_causes')) return ids;
    const rows = db.prepare(`
      SELECT ${column} as id
      FROM business_root_causes
      WHERE status = 'active' AND ${column} IS NOT NULL
    `).all() as Array<{ id?: unknown }>;
    for (const row of rows) {
      if (row.id !== null && row.id !== undefined) ids.add(String(row.id));
    }
    return ids;
  }

  private planTypeForDecision(decision: BusinessDecisionRecord) {
    if (decision.decisionType.includes('restock') || decision.decisionType.includes('stockout')) return 'inventory.plan_reorder';
    if (decision.decisionType.includes('dead_stock')) return 'products.plan_dead_stock';
    if (decision.decisionType.includes('supplier')) return 'purchase.plan_supplier_order';
    if (decision.decisionType.includes('customer')) return 'marketing.plan_campaign';
    if (decision.decisionType.includes('staff')) return 'staff.plan_performance';
    if (decision.module === 'inventory') return 'inventory.plan_reorder';
    return 'finance.plan_cash_summary';
  }

  private decisionColumns() {
    return `
      id,
      decision_type as decisionType,
      module,
      entity_type as entityType,
      entity_id as entityId,
      title,
      problem_summary as problemSummary,
      recommended_option_id as recommendedOptionId,
      confidence_score as confidenceScore,
      risk_score as riskScore,
      impact_score as impactScore,
      estimated_value as estimatedValue,
      decision_reason_json as decisionReasonJson,
      source_root_cause_id as sourceRootCauseId,
      source_recommendation_id as sourceRecommendationId,
      source_alert_group_id as sourceAlertGroupId,
      status,
      created_at as createdAt,
      updated_at as updatedAt,
      expires_at as expiresAt
    `;
  }

  private mapDecisionRow(row: SourceRow): BusinessDecisionRecord {
    return {
      id: String(row.id),
      decisionType: String(row.decisionType),
      module: String(row.module),
      entityType: row.entityType === null || row.entityType === undefined ? null : String(row.entityType),
      entityId: row.entityId === null || row.entityId === undefined ? null : String(row.entityId),
      title: String(row.title),
      problemSummary: String(row.problemSummary),
      recommendedOptionId: row.recommendedOptionId === null || row.recommendedOptionId === undefined ? null : String(row.recommendedOptionId),
      confidenceScore: safeNumber(row.confidenceScore, 0),
      riskScore: safeNumber(row.riskScore, 0),
      impactScore: safeNumber(row.impactScore, 0),
      estimatedValue: row.estimatedValue === null || row.estimatedValue === undefined ? null : safeNumber(row.estimatedValue, 0),
      decisionReason: parseRecord(row.decisionReasonJson),
      sourceRootCauseId: row.sourceRootCauseId === null || row.sourceRootCauseId === undefined ? null : String(row.sourceRootCauseId),
      sourceRecommendationId: row.sourceRecommendationId === null || row.sourceRecommendationId === undefined ? null : String(row.sourceRecommendationId),
      sourceAlertGroupId: row.sourceAlertGroupId === null || row.sourceAlertGroupId === undefined ? null : String(row.sourceAlertGroupId),
      status: String(row.status) as BusinessDecisionStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private recordEvent(decisionId: string | null, eventType: string, details: Record<string, unknown>) {
    if (!this.tableExists('business_decision_events')) return;
    db.prepare(`
      INSERT INTO business_decision_events (id, decision_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), decisionId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('business_decision_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO business_decision_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'business.decision',
      aggregateType: 'business_decision',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private countWhere(where: string) {
    if (!this.tableExists('business_decisions')) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM business_decisions WHERE ${where}`);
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

export function formatBusinessDecisionForArabic(decision: BusinessDecisionDetails) {
  const option = decision.options.find((row) => row.id === decision.recommendedOptionId || row.recommended) ?? decision.options[0] ?? null;
  return `${decision.id.slice(0, 8)} | ${decision.decisionType} | ${decision.module} | ${decision.title} | الخيار: ${option?.optionName ?? 'غير متوفر'}`;
}
