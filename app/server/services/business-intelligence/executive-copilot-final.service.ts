import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';

export type ExecutiveFinalStatus = 'critical' | 'warning' | 'stable';

export interface ExecutiveFinalItem {
  id: string | null;
  title: string;
  summary: string;
  source: string;
  severity?: string | null;
  priority?: string | null;
  module?: string | null;
  score: number;
  confidence: number;
}

export interface ExecutiveFinalAction {
  title: string;
  reason: string;
  source: string;
  confidence: number;
  allowedNextStep: 'convert_to_plan_only';
  safetyNote: string;
}

export interface ExecutiveFinalDataQuality {
  customerCount: number | null;
  marketingDataQuality: number | null;
  forecastConfidence: number | null;
  missingSourceWarnings: string[];
  warning: string | null;
}

export interface ExecutiveFinalDashboard {
  id: string | null;
  overallStatus: ExecutiveFinalStatus;
  companyScore: number;
  executiveSummary: string;
  nextBestAction: ExecutiveFinalAction;
  topRisks: ExecutiveFinalItem[];
  topOpportunities: ExecutiveFinalItem[];
  topDecision: ExecutiveFinalItem | null;
  topAlertGroup: ExecutiveFinalItem | null;
  workforceSummary: Record<string, unknown>;
  customerSummary: Record<string, unknown>;
  marketingSummary: Record<string, unknown>;
  dataQuality: ExecutiveFinalDataQuality;
  confidenceScore: number;
  createdAt: string | null;
  safetyNote: string;
}

export interface ExecutiveFinalDailyBrief {
  dashboard: ExecutiveFinalDashboard;
  attentionItems: string[];
  text: string;
  safetyNote: string;
}

export interface ExecutiveFinalRebuildResult {
  snapshotId: string;
  eventId: string | null;
  overallStatus: ExecutiveFinalStatus;
  companyScore: number;
  confidenceScore: number;
  createdAt: string;
  dashboard: ExecutiveFinalDashboard;
}

type Row = Record<string, unknown>;

const SAFETY_NOTE = 'قراءة تنفيذية فقط. لا يتم تنفيذ شراء أو بيع أو حملة أو WhatsApp أو تعديل مخزون أو رواتب أو موافقات.';
const PLAN_ONLY_STEP = 'convert_to_plan_only' as const;

function safeNumber(value: unknown, fallback = 0) {
  const numeric = Number(value ?? fallback);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value: number, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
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

function parseArray(value: unknown): Array<Record<string, unknown>> {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => item && typeof item === 'object') as Array<Record<string, unknown>>;
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object') as Array<Record<string, unknown>> : [];
  } catch {
    return [];
  }
}

function formatNumber(value: unknown) {
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(safeNumber(value));
}

function severityScore(value: unknown) {
  switch (String(value ?? '').toLowerCase()) {
    case 'critical':
      return 100;
    case 'high':
      return 80;
    case 'medium':
      return 55;
    case 'low':
      return 30;
    default:
      return 0;
  }
}

function priorityScore(value: unknown) {
  return severityScore(value);
}

function normalizeArabic(text: string) {
  return String(text ?? '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .trim();
}

export class ExecutiveCopilotFinalService {
  constructor(private readonly runtimeEventService: RuntimeEventService) {}

  rebuildExecutiveCopilot(): ExecutiveFinalRebuildResult {
    const createdAt = new Date().toISOString();
    const snapshotId = crypto.randomUUID();
    const result = withTransaction(() => {
      const dashboard = this.composeDashboard(snapshotId, createdAt);
      if (!this.tableExists('executive_copilot_final_snapshots')) {
        throw new Error('Migration 114 is required: executive_copilot_final_snapshots is missing');
      }
      db.prepare(`
        INSERT INTO executive_copilot_final_snapshots (
          id, overall_status, company_score, executive_summary,
          next_best_action_json, top_risks_json, top_opportunities_json,
          top_decision_json, top_alert_group_json, workforce_summary_json,
          customer_summary_json, marketing_summary_json, data_quality_json,
          confidence_score, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        snapshotId,
        dashboard.overallStatus,
        dashboard.companyScore,
        dashboard.executiveSummary,
        JSON.stringify(dashboard.nextBestAction),
        JSON.stringify(dashboard.topRisks),
        JSON.stringify(dashboard.topOpportunities),
        JSON.stringify(dashboard.topDecision ?? {}),
        JSON.stringify(dashboard.topAlertGroup ?? {}),
        JSON.stringify(dashboard.workforceSummary),
        JSON.stringify(dashboard.customerSummary),
        JSON.stringify(dashboard.marketingSummary),
        JSON.stringify(dashboard.dataQuality),
        dashboard.confidenceScore,
        createdAt
      );

      const eventId = this.recordEvent('executive_final.rebuilt', {
        snapshotId,
        overallStatus: dashboard.overallStatus,
        companyScore: dashboard.companyScore,
        confidenceScore: dashboard.confidenceScore
      }, createdAt);

      return {
        snapshotId,
        eventId,
        overallStatus: dashboard.overallStatus,
        companyScore: dashboard.companyScore,
        confidenceScore: dashboard.confidenceScore,
        createdAt,
        dashboard
      };
    });

    this.emitRuntimeEvent('executive_final.rebuilt', 'info', {
      snapshotId: result.snapshotId,
      overallStatus: result.overallStatus,
      companyScore: result.companyScore,
      confidenceScore: result.confidenceScore
    }, result.snapshotId);

    return result;
  }

  getExecutiveDashboard(): ExecutiveFinalDashboard {
    const latest = this.getLatestSnapshot();
    return latest ?? this.composeDashboard(null, null);
  }

  getDailyBrief(): ExecutiveFinalDailyBrief {
    const dashboard = this.getExecutiveDashboard();
    const attentionItems = [
      dashboard.nextBestAction.title,
      ...dashboard.topRisks.slice(0, 2).map((item) => item.title)
    ].filter(Boolean).slice(0, 3);
    return {
      dashboard,
      attentionItems,
      text: [
        `ملخص اليوم: حالة الشركة ${this.statusLabel(dashboard.overallStatus)} بدرجة ${formatNumber(dashboard.companyScore)}.`,
        `أفضل إجراء قادم: ${dashboard.nextBestAction.title}.`,
        `أهم قرار: ${dashboard.topDecision?.title ?? 'غير متاح من البيانات الحالية'}.`,
        `تحذير جودة البيانات: ${dashboard.dataQuality.warning ?? 'لا توجد تحذيرات جودة بيانات رئيسية.'}`,
        dashboard.safetyNote
      ].join('\n'),
      safetyNote: SAFETY_NOTE
    };
  }

  getNextBestAction(): ExecutiveFinalAction {
    return this.getExecutiveDashboard().nextBestAction;
  }

  getTopRisks(): ExecutiveFinalItem[] {
    return this.getExecutiveDashboard().topRisks;
  }

  getTopOpportunities(): ExecutiveFinalItem[] {
    return this.getExecutiveDashboard().topOpportunities;
  }

  answerExecutiveQuestion(text: string): string {
    const dashboard = this.getExecutiveDashboard();
    const normalized = normalizeArabic(text);
    this.recordEvent('executive_final.question_answered', {
      question: String(text ?? '').slice(0, 240),
      snapshotId: dashboard.id,
      overallStatus: dashboard.overallStatus
    });

    if (normalized.includes('مخاطر')) {
      return this.formatItemList('أهم 3 مخاطر:', dashboard.topRisks, 'لا توجد مخاطر تنفيذية كافية من المصادر الحالية.');
    }
    if (normalized.includes('فرص')) {
      return this.formatItemList('أهم 3 فرص:', dashboard.topOpportunities, 'لا توجد فرص تنفيذية كافية من المصادر الحالية.');
    }
    if (normalized.includes('ماذا افعل') || normalized.includes('اجراء') || normalized.includes('خطوه')) {
      return this.formatNextAction(dashboard);
    }
    if (normalized.includes('قرار')) {
      return [
        'أفضل قرار الآن:',
        dashboard.topDecision
          ? `- ${dashboard.topDecision.title}\n  السبب: ${dashboard.topDecision.summary}\n  المصدر: ${dashboard.topDecision.source}\n  الثقة: ${formatNumber(dashboard.topDecision.confidence)}`
          : '- غير متاح من البيانات الحالية.',
        dashboard.safetyNote
      ].join('\n');
    }
    if (normalized.includes('انتباهي') || normalized.includes('اليوم')) {
      return this.getDailyBrief().text;
    }
    return [
      dashboard.executiveSummary,
      '',
      this.formatNextAction(dashboard),
      '',
      this.formatItemList('أهم المخاطر:', dashboard.topRisks, 'لا توجد مخاطر تنفيذية كافية من المصادر الحالية.'),
      '',
      this.formatItemList('أهم الفرص:', dashboard.topOpportunities, 'لا توجد فرص تنفيذية كافية من المصادر الحالية.'),
      '',
      `تحذير جودة البيانات: ${dashboard.dataQuality.warning ?? 'لا توجد تحذيرات جودة بيانات رئيسية.'}`
    ].join('\n');
  }

  private composeDashboard(id: string | null, createdAt: string | null): ExecutiveFinalDashboard {
    const missingSourceWarnings: string[] = [];
    const companyBrain = this.getLatestCompanyBrain(missingSourceWarnings);
    const oldCopilot = this.getLatestOldCopilotBrief();
    const companyScore = clamp(safeNumber(companyBrain?.overallHealthScore ?? oldCopilot?.overallHealthScore, 0));
    if (!companyBrain && !oldCopilot) missingSourceWarnings.push('company_brain_snapshots/executive_copilot_briefs missing or empty');

    const alertGroups = this.getAlertGroups(missingSourceWarnings);
    const topDecision = this.getTopDecision(missingSourceWarnings);
    const topAlertGroup = alertGroups[0] ?? null;
    const rootCauses = this.getRootCauses(missingSourceWarnings);
    const topRisks = this.composeTopRisks(rootCauses, alertGroups, companyBrain);
    const topOpportunities = this.composeTopOpportunities(companyBrain, missingSourceWarnings);
    const workforceSummary = this.getWorkforceSummary(missingSourceWarnings);
    const customerSummary = this.getCustomerSummary(missingSourceWarnings);
    const marketingSummary = this.getMarketingSummary(missingSourceWarnings);
    const dataQuality = this.composeDataQuality(customerSummary, marketingSummary, missingSourceWarnings);
    const nextBestAction = this.composeNextBestAction(topDecision, rootCauses[0] ?? null, topAlertGroup);
    const criticalRiskCount = topRisks.filter((item) => item.severity === 'critical').length + safeNumber(companyBrain?.criticalIssuesCount, 0);
    const overallStatus = this.resolveStatus(companyScore, criticalRiskCount);
    const confidenceScore = this.composeConfidenceScore([
      companyBrain,
      topDecision,
      topAlertGroup,
      rootCauses[0] ?? null,
      topOpportunities[0] ?? null,
      workforceSummary,
      customerSummary,
      marketingSummary
    ]);

    return {
      id,
      overallStatus,
      companyScore,
      executiveSummary: this.composeExecutiveSummary(overallStatus, companyScore, nextBestAction, topRisks, topOpportunities, dataQuality),
      nextBestAction,
      topRisks,
      topOpportunities,
      topDecision,
      topAlertGroup,
      workforceSummary,
      customerSummary,
      marketingSummary,
      dataQuality,
      confidenceScore,
      createdAt,
      safetyNote: SAFETY_NOTE
    };
  }

  private composeTopRisks(rootCauses: ExecutiveFinalItem[], alertGroups: ExecutiveFinalItem[], companyBrain: Row | null) {
    const brainRisks = parseArray(companyBrain?.topPrioritiesJson).map((item, index) => ({
      id: String(item.id ?? item.key ?? `company_brain_priority_${index + 1}`),
      title: String(item.title ?? item.name ?? 'Company brain priority'),
      summary: String(item.summary ?? item.reason ?? item.description ?? 'Priority from company brain'),
      source: 'company_brain',
      severity: String(item.severity ?? item.priority ?? 'medium'),
      module: String(item.module ?? 'company'),
      score: priorityScore(item.priority ?? item.severity),
      confidence: safeNumber(item.confidenceScore ?? item.confidence, 60)
    }));
    return [...rootCauses, ...alertGroups, ...brainRisks]
      .sort((a, b) => b.score - a.score || b.confidence - a.confidence)
      .slice(0, 3);
  }

  private composeTopOpportunities(companyBrain: Row | null, missingSourceWarnings: string[]) {
    const rows: ExecutiveFinalItem[] = [];
    rows.push(...this.getBusinessRecommendations(missingSourceWarnings));
    rows.push(...this.getMarketingOpportunities(missingSourceWarnings));
    rows.push(...this.getCustomerOpportunities(missingSourceWarnings));
    rows.push(...this.getWorkforceOpportunities(missingSourceWarnings));
    rows.push(...parseArray(companyBrain?.topOpportunitiesJson).map((item, index) => ({
      id: String(item.id ?? item.key ?? `company_brain_opportunity_${index + 1}`),
      title: String(item.title ?? item.name ?? 'Company brain opportunity'),
      summary: String(item.summary ?? item.reason ?? item.description ?? 'Opportunity from company brain'),
      source: 'company_brain',
      priority: String(item.priority ?? 'medium'),
      module: String(item.module ?? 'company'),
      score: priorityScore(item.priority) + safeNumber(item.impactScore ?? item.score, 0),
      confidence: safeNumber(item.confidenceScore ?? item.confidence, 60)
    })));
    return rows
      .sort((a, b) => b.score - a.score || b.confidence - a.confidence)
      .slice(0, 3);
  }

  private composeNextBestAction(
    topDecision: ExecutiveFinalItem | null,
    topRootCause: ExecutiveFinalItem | null,
    topAlertGroup: ExecutiveFinalItem | null
  ): ExecutiveFinalAction {
    const candidates = [
      topDecision ? {
        title: topDecision.title,
        reason: topDecision.summary,
        source: topDecision.source,
        confidence: topDecision.confidence,
        score: topDecision.score + 5
      } : null,
      topRootCause ? {
        title: topRootCause.title,
        reason: topRootCause.summary,
        source: topRootCause.source,
        confidence: topRootCause.confidence,
        score: topRootCause.score
      } : null,
      topAlertGroup ? {
        title: topAlertGroup.title,
        reason: topAlertGroup.summary,
        source: topAlertGroup.source,
        confidence: topAlertGroup.confidence,
        score: topAlertGroup.score
      } : null
    ].filter(Boolean) as Array<{ title: string; reason: string; source: string; confidence: number; score: number }>;

    const selected = candidates.sort((a, b) => b.score - a.score || b.confidence - a.confidence)[0];
    if (!selected) {
      return {
        title: 'لا يوجد إجراء تنفيذي مؤكد من البيانات الحالية',
        reason: 'المصادر التنفيذية لا تحتوي قرارا أو سبب جذري أو alert group كافيا.',
        source: 'data_quality',
        confidence: 0,
        allowedNextStep: PLAN_ONLY_STEP,
        safetyNote: SAFETY_NOTE
      };
    }
    return {
      title: selected.title,
      reason: selected.reason,
      source: selected.source,
      confidence: clamp(selected.confidence),
      allowedNextStep: PLAN_ONLY_STEP,
      safetyNote: SAFETY_NOTE
    };
  }

  private composeDataQuality(customerSummary: Record<string, unknown>, marketingSummary: Record<string, unknown>, missingSourceWarnings: string[]): ExecutiveFinalDataQuality {
    const forecastConfidence = this.getForecastConfidence(missingSourceWarnings);
    const marketingDataQuality = marketingSummary.dataQualityScore === null || marketingSummary.dataQualityScore === undefined
      ? null
      : safeNumber(marketingSummary.dataQualityScore);
    const customerCount = customerSummary.customerCount === null || customerSummary.customerCount === undefined
      ? null
      : safeNumber(customerSummary.customerCount);
    const warning = missingSourceWarnings.length
      ? `مصادر ناقصة: ${missingSourceWarnings.slice(0, 4).join(', ')}`
      : null;
    return {
      customerCount,
      marketingDataQuality,
      forecastConfidence,
      missingSourceWarnings,
      warning
    };
  }

  private composeExecutiveSummary(
    status: ExecutiveFinalStatus,
    companyScore: number,
    action: ExecutiveFinalAction,
    risks: ExecutiveFinalItem[],
    opportunities: ExecutiveFinalItem[],
    dataQuality: ExecutiveFinalDataQuality
  ) {
    return [
      `حالة الشركة: ${this.statusLabel(status)}. الدرجة التنفيذية ${formatNumber(companyScore)} من 100.`,
      `أفضل إجراء قادم: ${action.title}.`,
      `أهم المخاطر المعروضة: ${formatNumber(risks.length)}. أهم الفرص المعروضة: ${formatNumber(opportunities.length)}.`,
      dataQuality.warning ? `تحذير جودة البيانات: ${dataQuality.warning}.` : 'جودة البيانات: لا توجد تحذيرات رئيسية.'
    ].join(' ');
  }

  private resolveStatus(companyScore: number, criticalRiskCount: number): ExecutiveFinalStatus {
    if (companyScore < 50 || criticalRiskCount >= 2) return 'critical';
    if (companyScore < 70) return 'warning';
    return 'stable';
  }

  private composeConfidenceScore(sources: unknown[]) {
    const available = sources.filter((source) => {
      if (!source) return false;
      if (Array.isArray(source)) return source.length > 0;
      if (typeof source === 'object') return Object.keys(source as Record<string, unknown>).length > 0;
      return true;
    }).length;
    return clamp((available / sources.length) * 100);
  }

  private getLatestSnapshot(): ExecutiveFinalDashboard | null {
    if (!this.tableExists('executive_copilot_final_snapshots')) return null;
    const row = this.row<Row>(`
      SELECT id, overall_status as overallStatus, company_score as companyScore,
             executive_summary as executiveSummary, next_best_action_json as nextBestActionJson,
             top_risks_json as topRisksJson, top_opportunities_json as topOpportunitiesJson,
             top_decision_json as topDecisionJson, top_alert_group_json as topAlertGroupJson,
             workforce_summary_json as workforceSummaryJson, customer_summary_json as customerSummaryJson,
             marketing_summary_json as marketingSummaryJson, data_quality_json as dataQualityJson,
             confidence_score as confidenceScore, created_at as createdAt
      FROM executive_copilot_final_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `);
    if (!row) return null;
    const topDecision = parseRecord(row.topDecisionJson);
    const topAlertGroup = parseRecord(row.topAlertGroupJson);
    return {
      id: String(row.id),
      overallStatus: String(row.overallStatus ?? 'warning') as ExecutiveFinalStatus,
      companyScore: safeNumber(row.companyScore),
      executiveSummary: String(row.executiveSummary ?? ''),
      nextBestAction: parseRecord(row.nextBestActionJson) as unknown as ExecutiveFinalAction,
      topRisks: parseArray(row.topRisksJson) as unknown as ExecutiveFinalItem[],
      topOpportunities: parseArray(row.topOpportunitiesJson) as unknown as ExecutiveFinalItem[],
      topDecision: Object.keys(topDecision).length ? topDecision as unknown as ExecutiveFinalItem : null,
      topAlertGroup: Object.keys(topAlertGroup).length ? topAlertGroup as unknown as ExecutiveFinalItem : null,
      workforceSummary: parseRecord(row.workforceSummaryJson),
      customerSummary: parseRecord(row.customerSummaryJson),
      marketingSummary: parseRecord(row.marketingSummaryJson),
      dataQuality: parseRecord(row.dataQualityJson) as unknown as ExecutiveFinalDataQuality,
      confidenceScore: safeNumber(row.confidenceScore),
      createdAt: String(row.createdAt),
      safetyNote: SAFETY_NOTE
    };
  }

  private getLatestCompanyBrain(missingSourceWarnings: string[]): Row | null {
    if (!this.tableExists('company_brain_snapshots')) {
      missingSourceWarnings.push('company_brain_snapshots missing');
      return null;
    }
    const row = this.row<Row>(`
      SELECT id, overall_health_score as overallHealthScore, critical_issues_count as criticalIssuesCount,
             high_issues_count as highIssuesCount, recommendations_count as recommendationsCount,
             anomaly_count as anomalyCount, summary_json as summaryJson,
             top_priorities_json as topPrioritiesJson, top_opportunities_json as topOpportunitiesJson,
             created_at as createdAt
      FROM company_brain_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `);
    if (!row) missingSourceWarnings.push('company_brain_snapshots empty');
    return row;
  }

  private getLatestOldCopilotBrief(): Row | null {
    if (!this.tableExists('executive_copilot_briefs')) return null;
    return this.row<Row>(`
      SELECT id, overall_health_score as overallHealthScore, confidence_score as confidenceScore, created_at as createdAt
      FROM executive_copilot_briefs
      ORDER BY created_at DESC
      LIMIT 1
    `);
  }

  private getTopDecision(missingSourceWarnings: string[]): ExecutiveFinalItem | null {
    if (!this.tableExists('business_decisions')) {
      missingSourceWarnings.push('business_decisions missing');
      return null;
    }
    const row = this.row<Row>(`
      SELECT id, decision_type as decisionType, module, title, problem_summary as problemSummary,
             confidence_score as confidenceScore, risk_score as riskScore, impact_score as impactScore,
             source_root_cause_id as sourceRootCauseId, source_recommendation_id as sourceRecommendationId,
             source_alert_group_id as sourceAlertGroupId, updated_at as updatedAt
      FROM business_decisions
      WHERE status = 'recommended'
      ORDER BY impact_score DESC, confidence_score DESC, risk_score ASC, updated_at DESC
      LIMIT 1
    `);
    if (!row) {
      missingSourceWarnings.push('business_decisions has no recommended row');
      return null;
    }
    return {
      id: String(row.id),
      title: String(row.title ?? 'قرار غير مسمى'),
      summary: String(row.problemSummary ?? 'لا يوجد ملخص مشكلة'),
      source: 'business_decisions',
      module: String(row.module ?? 'company'),
      score: safeNumber(row.impactScore) + safeNumber(row.confidenceScore) - safeNumber(row.riskScore) * 0.25,
      confidence: safeNumber(row.confidenceScore)
    };
  }

  private getAlertGroups(missingSourceWarnings: string[]): ExecutiveFinalItem[] {
    if (!this.tableExists('business_alert_groups')) {
      missingSourceWarnings.push('business_alert_groups missing');
      return [];
    }
    return this.rows<Row>(`
      SELECT id, module, severity, title, summary, priority_score as priorityScore,
             confidence_score as confidenceScore, critical_count as criticalCount, high_count as highCount
      FROM business_alert_groups
      WHERE status = 'active'
      ORDER BY priority_score DESC, critical_count DESC, high_count DESC, updated_at DESC
      LIMIT 5
    `).map((row) => ({
      id: String(row.id),
      title: String(row.title ?? 'Alert group'),
      summary: String(row.summary ?? ''),
      source: 'business_alert_groups',
      severity: String(row.severity ?? 'medium'),
      module: String(row.module ?? 'company'),
      score: safeNumber(row.priorityScore) + severityScore(row.severity),
      confidence: safeNumber(row.confidenceScore)
    }));
  }

  private getRootCauses(missingSourceWarnings: string[]): ExecutiveFinalItem[] {
    if (!this.tableExists('business_root_causes')) {
      missingSourceWarnings.push('business_root_causes missing');
      return [];
    }
    return this.rows<Row>(`
      SELECT id, root_cause_type as rootCauseType, module, severity, title, summary,
             primary_cause as primaryCause, confidence_score as confidenceScore
      FROM business_root_causes
      WHERE status = 'active'
      ORDER BY
        CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        confidence_score DESC,
        updated_at DESC
      LIMIT 5
    `).map((row) => ({
      id: String(row.id),
      title: String(row.title ?? 'Root cause'),
      summary: String(row.summary ?? row.primaryCause ?? ''),
      source: 'business_root_causes',
      severity: String(row.severity ?? 'medium'),
      module: String(row.module ?? 'company'),
      score: severityScore(row.severity) + safeNumber(row.confidenceScore) * 0.25,
      confidence: safeNumber(row.confidenceScore)
    }));
  }

  private getBusinessRecommendations(missingSourceWarnings: string[]): ExecutiveFinalItem[] {
    if (!this.tableExists('business_recommendations')) {
      missingSourceWarnings.push('business_recommendations missing');
      return [];
    }
    return this.rows<Row>(`
      SELECT id, module, title, summary, priority, impact_score as impactScore,
             urgency_score as urgencyScore, confidence_score as confidenceScore
      FROM business_recommendations
      WHERE status = 'active'
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        impact_score DESC,
        urgency_score DESC,
        confidence_score DESC,
        updated_at DESC
      LIMIT 5
    `).map((row) => this.mapOpportunity(row, 'business_recommendations'));
  }

  private getMarketingOpportunities(missingSourceWarnings: string[]): ExecutiveFinalItem[] {
    if (!this.tableExists('marketing_opportunities')) {
      missingSourceWarnings.push('marketing_opportunities missing');
      return [];
    }
    return this.rows<Row>(`
      SELECT id, title, summary, priority, estimated_value as impactScore, confidence_score as confidenceScore
      FROM marketing_opportunities
      WHERE status = 'active'
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        confidence_score DESC,
        estimated_value DESC,
        updated_at DESC
      LIMIT 5
    `).map((row) => this.mapOpportunity({ ...row, module: 'marketing', urgencyScore: row.confidenceScore }, 'marketing_opportunities'));
  }

  private getCustomerOpportunities(missingSourceWarnings: string[]): ExecutiveFinalItem[] {
    if (!this.tableExists('customer_recommendations')) {
      missingSourceWarnings.push('customer_recommendations missing');
      return [];
    }
    return this.rows<Row>(`
      SELECT id, title, summary, priority, impact_score as impactScore,
             urgency_score as urgencyScore, confidence_score as confidenceScore
      FROM customer_recommendations
      WHERE status = 'active'
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        impact_score DESC,
        urgency_score DESC,
        confidence_score DESC,
        updated_at DESC
      LIMIT 3
    `).map((row) => this.mapOpportunity({ ...row, module: 'customer' }, 'customer_recommendations'));
  }

  private getWorkforceOpportunities(missingSourceWarnings: string[]): ExecutiveFinalItem[] {
    if (!this.tableExists('workforce_recommendations')) {
      missingSourceWarnings.push('workforce_recommendations missing');
      return [];
    }
    return this.rows<Row>(`
      SELECT id, title, summary, priority, impact_score as impactScore,
             urgency_score as urgencyScore, confidence_score as confidenceScore
      FROM workforce_recommendations
      WHERE status = 'active'
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        impact_score DESC,
        urgency_score DESC,
        confidence_score DESC,
        updated_at DESC
      LIMIT 3
    `).map((row) => this.mapOpportunity({ ...row, module: 'staff' }, 'workforce_recommendations'));
  }

  private mapOpportunity(row: Row, source: string): ExecutiveFinalItem {
    return {
      id: row.id === null || row.id === undefined ? null : String(row.id),
      title: String(row.title ?? 'Opportunity'),
      summary: String(row.summary ?? ''),
      source,
      priority: String(row.priority ?? 'medium'),
      module: String(row.module ?? 'company'),
      score: priorityScore(row.priority) + safeNumber(row.impactScore) + safeNumber(row.urgencyScore) * 0.5,
      confidence: safeNumber(row.confidenceScore)
    };
  }

  private getWorkforceSummary(missingSourceWarnings: string[]) {
    if (!this.tableExists('workforce_employee_memory')) {
      missingSourceWarnings.push('workforce_employee_memory missing');
      return {};
    }
    return this.row<Row>(`
      SELECT COUNT(1) as employeeCount,
             AVG(performance_score) as avgPerformanceScore,
             AVG(risk_score) as avgRiskScore,
             MAX(updated_at) as updatedAt
      FROM workforce_employee_memory
    `) ?? {};
  }

  private getCustomerSummary(missingSourceWarnings: string[]) {
    if (!this.tableExists('customer_memory')) {
      missingSourceWarnings.push('customer_memory missing');
      return {};
    }
    return this.row<Row>(`
      SELECT COUNT(1) as customerCount,
             AVG(loyalty_score) as avgLoyaltyScore,
             AVG(churn_score) as avgChurnScore,
             MAX(updated_at) as updatedAt
      FROM customer_memory
    `) ?? {};
  }

  private getMarketingSummary(missingSourceWarnings: string[]) {
    if (!this.tableExists('marketing_audience_memory')) {
      missingSourceWarnings.push('marketing_audience_memory missing');
      return {};
    }
    return this.row<Row>(`
      SELECT COUNT(1) as audienceCount,
             AVG(data_quality_score) as dataQualityScore,
             AVG(confidence_score) as avgConfidenceScore,
             MAX(updated_at) as updatedAt
      FROM marketing_audience_memory
    `) ?? {};
  }

  private getForecastConfidence(missingSourceWarnings: string[]) {
    const forecastSources = [
      { table: 'business_product_forecasts', column: 'forecast_confidence' },
      { table: 'customer_forecasts', column: 'forecast_confidence' },
      { table: 'workforce_forecasts', column: 'forecast_confidence' }
    ];
    const values = forecastSources
      .filter((source) => this.tableExists(source.table))
      .map((source) => this.scalar(`SELECT AVG(${source.column}) as value FROM ${source.table}`, null))
      .filter((value): value is number => value !== null);
    if (!values.length) {
      missingSourceWarnings.push('forecast confidence sources missing or empty');
      return null;
    }
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>, createdAt = new Date().toISOString()) {
    if (!this.tableExists('executive_copilot_final_events')) return null;
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO executive_copilot_final_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, eventType, JSON.stringify(payload), createdAt);
    return id;
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      actorUserId: 'system',
      sourceModule: 'executive.copilot.final',
      aggregateType: 'executive_copilot_final',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private formatNextAction(dashboard: ExecutiveFinalDashboard) {
    const action = dashboard.nextBestAction;
    return [
      'أفضل إجراء قادم:',
      `- ${action.title}`,
      `  السبب: ${action.reason}`,
      `  المصدر: ${action.source}`,
      `  الثقة: ${formatNumber(action.confidence)}`,
      `  allowed_next_step: ${action.allowedNextStep}`,
      `  ${action.safetyNote}`
    ].join('\n');
  }

  private formatItemList(title: string, items: ExecutiveFinalItem[], emptyText: string) {
    return [
      title,
      ...(items.length ? items.slice(0, 3).map((item, index) => {
        const priority = item.severity ?? item.priority ?? 'غير محدد';
        return `${index + 1}. ${item.title} | ${item.source} | ${priority} | ثقة ${formatNumber(item.confidence)}\n   ${item.summary}`;
      }) : [emptyText]),
      SAFETY_NOTE
    ].join('\n');
  }

  private statusLabel(status: ExecutiveFinalStatus) {
    if (status === 'critical') return 'حرجة';
    if (status === 'warning') return 'تحتاج انتباها';
    return 'مستقرة';
  }

  private tableExists(tableName: string) {
    if (!/^[A-Za-z0-9_]+$/.test(tableName)) return false;
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private scalar(sql: string, fallback: number | null = 0, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      const value = row?.value;
      if (value === null || value === undefined) return fallback;
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : fallback;
    } catch {
      return fallback;
    }
  }

  private row<T extends Row>(sql: string, ...params: unknown[]): T | null {
    try {
      return (db.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
    } catch {
      return null;
    }
  }

  private rows<T extends Row>(sql: string, ...params: unknown[]): T[] {
    try {
      return db.prepare(sql).all(...(params as any[])) as T[];
    } catch {
      return [];
    }
  }
}
