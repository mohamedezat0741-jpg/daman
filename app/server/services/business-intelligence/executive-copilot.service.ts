import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import type { RuntimeEventService } from '../runtime/runtime-event.service.js';
import type { BusinessDecisionDetails, BusinessDecisionService } from './business-decision.service.js';
import type { BusinessGraphChain, BusinessKnowledgeGraphService } from './business-knowledge-graph.service.js';

export interface ExecutiveCopilotNextAction {
  actionTitle: string;
  reason: string;
  risk: string;
  confidence: number;
  sourceDecisionId: string | null;
  sourceRootCauseId: string | null;
  sourceAlertGroupId: string | null;
  allowedNextStep: string;
  safetyNote: string;
}

export interface ExecutiveCopilotBriefRecord {
  id: string;
  briefType: string;
  title: string;
  summary: string;
  overallHealthScore: number;
  topRisk: Record<string, unknown>;
  topDecision: Record<string, unknown>;
  nextBestAction: ExecutiveCopilotNextAction;
  supportingChain: Record<string, unknown>;
  confidenceScore: number;
  createdAt: string;
}

export interface ExecutiveCopilotSummary {
  briefId: string | null;
  title: string;
  summary: string;
  overallHealthScore: number;
  companyStatus: string;
  topRisk: Record<string, unknown> | null;
  topDecision: Record<string, unknown> | null;
  nextBestAction: ExecutiveCopilotNextAction;
  supportingChain: Record<string, unknown> | null;
  confidenceScore: number;
  createdAt: string | null;
  text: string;
  safetyNote: string;
}

export interface ExecutiveCopilotDailyBrief extends ExecutiveCopilotSummary {
  attentionItems: string[];
  metrics: Record<string, unknown>;
}

export interface ExecutiveCopilotDecisionExplanation {
  decisionId: string;
  decisionSummary: string;
  recommendedOption: Record<string, unknown> | null;
  alternatives: Array<Record<string, unknown>>;
  sourceRootCause: Record<string, unknown> | null;
  sourceRecommendation: Record<string, unknown> | null;
  graphChain: Record<string, unknown> | null;
  whyChosen: string;
  safetyNote: string;
  text: string;
}

export interface ExecutiveCopilotStatus {
  latestBriefAt: string | null;
  briefsCount: number;
  snapshotsCount: number;
  eventsCount: number;
  hasCompanyBrain: boolean;
  hasDecisions: boolean;
  hasKnowledgeGraph: boolean;
  dataStatus: string;
}

export interface ExecutiveCopilotRebuildResult {
  briefId: string;
  snapshotId: string | null;
  overallHealthScore: number;
  confidenceScore: number;
  createdAt: string;
}

type Row = Record<string, unknown>;

const SAFETY_NOTE = 'قراءة تنفيذية فقط. لا يتم تنفيذ أي إجراء تلقائيًا.';

type CopilotDataSources = {
  companyBrain: Row | null;
  alertGroup: Row | null;
  rootCause: Row | null;
  decision: BusinessDecisionDetails | null;
  chain: BusinessGraphChain | null;
  recommendation: Row | null;
  stockoutForecast: Row | null;
};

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

function formatNumber(value: unknown) {
  const numeric = safeNumber(value);
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(numeric);
}

function shortId(value: unknown) {
  return String(value ?? '').slice(0, 8);
}

function scoreRiskLabel(score: number) {
  if (score >= 85) return 'حرج';
  if (score >= 65) return 'عال';
  if (score >= 40) return 'متوسط';
  return 'منخفض';
}

function companyStatusLabel(score: number) {
  if (score >= 80) return 'جيدة';
  if (score >= 60) return 'مقبولة';
  if (score >= 40) return 'تحتاج انتباه';
  return 'حرجة';
}

export class ExecutiveCopilotService {
  constructor(
    private readonly runtimeEventService: RuntimeEventService,
    private readonly businessDecisionService: BusinessDecisionService,
    private readonly businessKnowledgeGraphService: BusinessKnowledgeGraphService
  ) {}

  rebuildExecutiveBrief(): ExecutiveCopilotRebuildResult {
    try {
      const result = withTransaction(() => {
        const composed = this.composeSummary(false);
        const id = crypto.randomUUID();
        const createdAt = new Date().toISOString();
        db.prepare(`
          INSERT INTO executive_copilot_briefs (
            id, brief_type, title, summary, overall_health_score,
            top_risk_json, top_decision_json, next_best_action_json,
            supporting_chain_json, confidence_score, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          'executive_summary',
          composed.title,
          composed.summary,
          composed.overallHealthScore,
          JSON.stringify(composed.topRisk ?? {}),
          JSON.stringify(composed.topDecision ?? {}),
          JSON.stringify(composed.nextBestAction),
          JSON.stringify(composed.supportingChain ?? {}),
          composed.confidenceScore,
          createdAt
        );

        const snapshot = this.recordSnapshot('executive_brief', {
          briefId: id,
          overallHealthScore: composed.overallHealthScore,
          topRisk: composed.topRisk,
          topDecision: composed.topDecision,
          nextBestAction: composed.nextBestAction,
          supportingChain: composed.supportingChain
        });
        this.recordEvent('executive_copilot.brief_rebuilt', {
          briefId: id,
          overallHealthScore: composed.overallHealthScore,
          confidenceScore: composed.confidenceScore
        });
        return {
          briefId: id,
          snapshotId: snapshot.id,
          overallHealthScore: composed.overallHealthScore,
          confidenceScore: composed.confidenceScore,
          createdAt
        };
      });
      this.emitRuntimeEvent('executive_copilot.brief_rebuilt', 'info', result, result.briefId);
      return result;
    } catch (error) {
      this.recordFailure('executive_copilot.failed', { operation: 'rebuildExecutiveBrief', error: this.errorMessage(error) });
      throw error;
    }
  }

  getExecutiveSummary(): ExecutiveCopilotSummary {
    try {
      const summary = this.composeSummary(true);
      this.recordEvent('executive_copilot.summary_requested', { briefId: summary.briefId });
      this.emitRuntimeEvent('executive_copilot.summary_requested', 'info', { briefId: summary.briefId });
      return summary;
    } catch (error) {
      this.recordFailure('executive_copilot.failed', { operation: 'getExecutiveSummary', error: this.errorMessage(error) });
      throw error;
    }
  }

  getNextBestAction(): ExecutiveCopilotNextAction {
    try {
      const action = this.composeNextBestAction(this.readDataSources());
      this.recordEvent('executive_copilot.next_action_requested', {
        sourceDecisionId: action.sourceDecisionId,
        sourceRootCauseId: action.sourceRootCauseId,
        sourceAlertGroupId: action.sourceAlertGroupId
      });
      this.emitRuntimeEvent('executive_copilot.next_action_requested', 'info', {
        actionTitle: action.actionTitle,
        sourceDecisionId: action.sourceDecisionId,
        sourceRootCauseId: action.sourceRootCauseId,
        sourceAlertGroupId: action.sourceAlertGroupId
      });
      return action;
    } catch (error) {
      this.recordFailure('executive_copilot.failed', { operation: 'getNextBestAction', error: this.errorMessage(error) });
      throw error;
    }
  }

  getDailyBrief(): ExecutiveCopilotDailyBrief {
    const summary = this.getExecutiveSummary();
    const data = this.readDataSources();
    const attentionItems = [
      summary.nextBestAction.actionTitle,
      data.rootCause ? `راجع السبب الرئيسي: ${String(data.rootCause.title ?? 'غير متاح')}` : null,
      data.alertGroup ? `راجع مجموعة التنبيهات: ${String(data.alertGroup.title ?? 'غير متاح')}` : null,
      data.chain ? `راجع سلسلة المخاطر: ${data.chain.summary}` : null
    ].filter((item): item is string => Boolean(item));

    return {
      ...summary,
      attentionItems,
      metrics: {
        overallHealthScore: summary.overallHealthScore,
        activeRecommendations: this.scalar('SELECT COUNT(1) as value FROM business_recommendations WHERE status = ?', 'active'),
        activeAnomalies: this.scalar('SELECT COUNT(1) as value FROM business_anomalies WHERE status = ?', 'active'),
        activeAlerts: this.scalar('SELECT COUNT(1) as value FROM business_alerts WHERE status = ?', 'active')
      }
    };
  }

  explainDecision(decisionId: string): ExecutiveCopilotDecisionExplanation {
    try {
      const decision = this.businessDecisionService.getDecision(decisionId);
      if (!decision) throw new Error(`Decision not found: ${decisionId}`);
      const recommended = decision.options.find((option) => option.id === decision.recommendedOptionId || option.recommended) ?? decision.options[0] ?? null;
      const sourceRootCause = decision.sourceRootCauseId ? this.getRootCause(decision.sourceRootCauseId) : null;
      const sourceRecommendation = decision.sourceRecommendationId ? this.getRecommendation(decision.sourceRecommendationId) : null;
      const graph = this.businessKnowledgeGraphService.getDecisionGraph(decision.id);
      const graphChain = this.summarizeSubgraph(graph);
      const alternatives = decision.options.map((option) => ({
        id: option.id,
        optionName: option.optionName,
        optionType: option.optionType,
        summary: option.summary,
        riskScore: option.riskScore,
        impactScore: option.impactScore,
        confidenceScore: option.confidenceScore,
        recommended: option.recommended || option.id === decision.recommendedOptionId
      }));
      const whyChosen = recommended
        ? `تم اختيار "${recommended.optionName}" لأنه يوازن بين التأثير (${formatNumber(recommended.impactScore)}) والمخاطر (${formatNumber(recommended.riskScore)}) والثقة (${formatNumber(recommended.confidenceScore)}%).`
        : 'البيانات غير كافية لتحديد خيار موصى به.';
      const explanation = {
        decisionId: decision.id,
        decisionSummary: decision.problemSummary,
        recommendedOption: recommended ? {
          id: recommended.id,
          optionName: recommended.optionName,
          optionType: recommended.optionType,
          summary: recommended.summary,
          riskScore: recommended.riskScore,
          impactScore: recommended.impactScore,
          confidenceScore: recommended.confidenceScore
        } : null,
        alternatives,
        sourceRootCause,
        sourceRecommendation,
        graphChain,
        whyChosen,
        safetyNote: SAFETY_NOTE,
        text: this.formatDecisionExplanation(decision, recommended, alternatives, sourceRootCause, sourceRecommendation, graphChain, whyChosen)
      };
      this.recordEvent('executive_copilot.decision_explained', { decisionId: decision.id });
      this.emitRuntimeEvent('executive_copilot.decision_explained', 'info', { decisionId: decision.id }, decision.id);
      return explanation;
    } catch (error) {
      this.recordFailure('executive_copilot.failed', { operation: 'explainDecision', decisionId, error: this.errorMessage(error) });
      throw error;
    }
  }

  explainCompanyStatus() {
    const summary = this.getExecutiveSummary();
    return [
      'حالة الشركة:',
      `المؤشر العام: ${formatNumber(summary.overallHealthScore)}/100 (${summary.companyStatus})`,
      summary.summary || 'البيانات غير كافية.',
      '',
      `الإجراء الأفضل الآن: ${summary.nextBestAction.actionTitle}`,
      `السبب: ${summary.nextBestAction.reason}`,
      '',
      SAFETY_NOTE
    ].join('\n');
  }

  answerExecutiveQuestion(text: string) {
    const normalized = this.normalizeQuestion(text);
    let answer: string;
    let answerType = 'summary';

    if (this.includesAny(normalized, ['ماذا افعل الان', 'ماذا افعل الآن', 'ما الذي يحتاج انتباهي', 'يحتاج انتباهي', 'next action'])) {
      const action = this.getNextBestAction();
      answerType = 'next_action';
      answer = this.formatNextAction(action);
    } else if (this.includesAny(normalized, ['اخطر مشكله', 'أخطر مشكلة', 'لماذا النظام قلق', 'النظام قلق', 'خطر عاجل'])) {
      answerType = 'top_risk';
      answer = this.formatTopRisk(this.readDataSources());
    } else if (this.includesAny(normalized, ['القرار الافضل', 'القرار الأفضل', 'افضل قرار', 'أفضل قرار'])) {
      answerType = 'best_decision';
      answer = this.formatBestDecision(this.readDataSources());
    } else if (this.includesAny(normalized, ['اشرح لي القرار', 'اشرح القرار'])) {
      answerType = 'decision_explanation';
      const id = this.extractIdToken(text);
      const decision = id ? this.businessDecisionService.getDecision(id) : this.businessDecisionService.listTopDecisions(1)[0] ?? null;
      answer = decision ? this.explainDecision(decision.id).text : 'البيانات غير كافية لشرح قرار محدد.';
    } else if (this.includesAny(normalized, ['ملخص تنفيذي', 'كيف حال الشركه', 'كيف حال الشركة', 'قيم الشركه', 'قيّم الشركة'])) {
      answerType = 'executive_summary';
      answer = this.getExecutiveSummary().text;
    } else {
      answer = this.getExecutiveSummary().text;
    }

    this.recordEvent('executive_copilot.question_answered', { answerType, text: String(text ?? '').slice(0, 200) });
    this.emitRuntimeEvent('executive_copilot.question_answered', 'info', { answerType });
    return answer;
  }

  getCopilotStatus(): ExecutiveCopilotStatus {
    const latest = this.getLatestBrief();
    const status = {
      latestBriefAt: latest?.createdAt ?? null,
      briefsCount: this.scalar('SELECT COUNT(1) as value FROM executive_copilot_briefs'),
      snapshotsCount: this.scalar('SELECT COUNT(1) as value FROM executive_copilot_snapshots'),
      eventsCount: this.scalar('SELECT COUNT(1) as value FROM executive_copilot_events'),
      hasCompanyBrain: this.scalar('SELECT COUNT(1) as value FROM company_brain_snapshots') > 0,
      hasDecisions: this.scalar('SELECT COUNT(1) as value FROM business_decisions WHERE status = ?', 'recommended') > 0,
      hasKnowledgeGraph: this.scalar('SELECT COUNT(1) as value FROM business_graph_entities') > 0,
      dataStatus: 'ready'
    };
    if (!status.hasCompanyBrain || !status.hasDecisions || !status.hasKnowledgeGraph) {
      return { ...status, dataStatus: 'البيانات غير كافية' };
    }
    return status;
  }

  private composeSummary(preferLatestBrief: boolean): ExecutiveCopilotSummary {
    if (preferLatestBrief) {
      const latest = this.getLatestBrief();
      if (latest) {
        return {
          briefId: latest.id,
          title: latest.title,
          summary: latest.summary,
          overallHealthScore: latest.overallHealthScore,
          companyStatus: companyStatusLabel(latest.overallHealthScore),
          topRisk: latest.topRisk,
          topDecision: latest.topDecision,
          nextBestAction: latest.nextBestAction,
          supportingChain: latest.supportingChain,
          confidenceScore: latest.confidenceScore,
          createdAt: latest.createdAt,
          text: this.formatExecutiveSummary(latest.summary, latest.overallHealthScore, latest.topRisk, latest.topDecision, latest.nextBestAction, latest.supportingChain, latest.confidenceScore),
          safetyNote: SAFETY_NOTE
        };
      }
    }

    const data = this.readDataSources();
    const overall = safeNumber(data.companyBrain?.overallHealthScore, 0);
    const nextBestAction = this.composeNextBestAction(data);
    const topRisk = data.rootCause ? this.summarizeRootCause(data.rootCause) : data.alertGroup ? this.summarizeAlertGroup(data.alertGroup) : null;
    const topDecision = data.decision ? this.summarizeDecision(data.decision) : null;
    const supportingChain = data.chain ? this.summarizeChain(data.chain) : null;
    const confidence = this.calculateConfidence(data);
    const title = 'Executive Copilot Brief';
    const summary = this.composeSummaryText(data, overall, topRisk, topDecision);

    return {
      briefId: null,
      title,
      summary,
      overallHealthScore: overall,
      companyStatus: companyStatusLabel(overall),
      topRisk,
      topDecision,
      nextBestAction,
      supportingChain,
      confidenceScore: confidence,
      createdAt: null,
      text: this.formatExecutiveSummary(summary, overall, topRisk, topDecision, nextBestAction, supportingChain, confidence),
      safetyNote: SAFETY_NOTE
    };
  }

  private readDataSources(): CopilotDataSources {
    return {
      companyBrain: this.getLatestCompanyBrain(),
      alertGroup: this.getTopAlertGroup(),
      rootCause: this.getTopRootCause(),
      decision: this.businessDecisionService.listTopDecisions(1)[0] ?? null,
      chain: this.businessKnowledgeGraphService.getTopRiskChains(1)[0] ?? null,
      recommendation: this.getTopRecommendation(),
      stockoutForecast: this.getTopStockoutForecast()
    };
  }

  private composeNextBestAction(data: CopilotDataSources): ExecutiveCopilotNextAction {
    const decision = data.decision;
    if (decision) {
      const option = decision.options.find((item) => item.id === decision.recommendedOptionId || item.recommended) ?? decision.options[0] ?? null;
      return {
        actionTitle: option ? `مراجعة القرار: ${option.optionName}` : `مراجعة القرار: ${decision.title}`,
        reason: decision.problemSummary || 'القرار الأعلى أولوية متاح للمراجعة.',
        risk: scoreRiskLabel(decision.riskScore),
        confidence: clamp(decision.confidenceScore),
        sourceDecisionId: decision.id,
        sourceRootCauseId: decision.sourceRootCauseId,
        sourceAlertGroupId: decision.sourceAlertGroupId,
        allowedNextStep: 'افتح القرار أو حوّله إلى خطة مراجعة فقط. لا يوجد تنفيذ تلقائي.',
        safetyNote: SAFETY_NOTE
      };
    }

    if (data.rootCause) {
      return {
        actionTitle: `مراجعة السبب الرئيسي: ${String(data.rootCause.title ?? 'سبب غير محدد')}`,
        reason: String(data.rootCause.summary ?? data.rootCause.primaryCause ?? 'البيانات غير كافية.'),
        risk: String(data.rootCause.severity ?? 'غير متاح'),
        confidence: safeNumber(data.rootCause.confidenceScore, 0),
        sourceDecisionId: null,
        sourceRootCauseId: String(data.rootCause.id),
        sourceAlertGroupId: data.rootCause.sourceAlertGroupId ? String(data.rootCause.sourceAlertGroupId) : null,
        allowedNextStep: 'راجع السبب الرئيسي ثم أنشئ خطة مراجعة يدويًا عند الحاجة.',
        safetyNote: SAFETY_NOTE
      };
    }

    if (data.alertGroup) {
      return {
        actionTitle: `مراجعة مجموعة التنبيهات: ${String(data.alertGroup.title ?? 'مجموعة تنبيهات')}`,
        reason: String(data.alertGroup.summary ?? 'مجموعة تنبيهات عالية الأولوية.'),
        risk: String(data.alertGroup.severity ?? 'غير متاح'),
        confidence: safeNumber(data.alertGroup.confidenceScore, 0),
        sourceDecisionId: null,
        sourceRootCauseId: null,
        sourceAlertGroupId: String(data.alertGroup.id),
        allowedNextStep: 'راجع مجموعة التنبيهات فقط. لا يتم تغيير التنبيهات الأصلية أو تنفيذ إجراء.',
        safetyNote: SAFETY_NOTE
      };
    }

    if (data.companyBrain && safeNumber(data.companyBrain.overallHealthScore, 100) < 60) {
      return {
        actionTitle: 'مراجعة حالة الشركة من Company Brain',
        reason: `المؤشر العام ${formatNumber(data.companyBrain.overallHealthScore)}/100 ويحتاج انتباهًا إداريًا.`,
        risk: scoreRiskLabel(safeNumber(data.companyBrain.operationsRiskScore, 0)),
        confidence: 65,
        sourceDecisionId: null,
        sourceRootCauseId: null,
        sourceAlertGroupId: null,
        allowedNextStep: 'افتح Company Brain وراجع المخاطر والفرص يدويًا.',
        safetyNote: SAFETY_NOTE
      };
    }

    return {
      actionTitle: 'متابعة المراقبة التنفيذية',
      reason: 'البيانات غير كافية لاختيار إجراء واحد أعلى أولوية.',
      risk: 'غير متاح',
      confidence: 20,
      sourceDecisionId: null,
      sourceRootCauseId: null,
      sourceAlertGroupId: null,
      allowedNextStep: 'أعد بناء طبقات BI ثم راجع النتائج.',
      safetyNote: SAFETY_NOTE
    };
  }

  private composeSummaryText(data: CopilotDataSources, overall: number, topRisk: Record<string, unknown> | null, topDecision: Record<string, unknown> | null) {
    if (!data.companyBrain && !topRisk && !topDecision) return 'البيانات غير كافية لإنتاج ملخص تنفيذي.';
    const parts = [
      `الحالة العامة: ${companyStatusLabel(overall)} (${formatNumber(overall)}/100).`,
      topRisk ? `أهم خطر: ${String(topRisk.title ?? 'غير متاح')}.` : null,
      topDecision ? `أهم قرار: ${String(topDecision.title ?? 'غير متاح')}.` : null
    ].filter(Boolean);
    return parts.join(' ');
  }

  private formatExecutiveSummary(
    summary: string,
    overall: number,
    topRisk: Record<string, unknown> | null,
    topDecision: Record<string, unknown> | null,
    nextBestAction: ExecutiveCopilotNextAction,
    chain: Record<string, unknown> | null,
    confidence: number
  ) {
    return [
      'الملخص التنفيذي',
      '',
      `الحالة العامة: ${companyStatusLabel(overall)}`,
      `المؤشر العام: ${formatNumber(overall)}/100`,
      `الثقة: ${formatNumber(confidence)}%`,
      '',
      summary || 'البيانات غير كافية.',
      '',
      'أهم خطر:',
      topRisk ? `- ${String(topRisk.title ?? 'غير متاح')} | ${String(topRisk.module ?? 'غير متاح')} | ${String(topRisk.severity ?? topRisk.risk ?? 'غير متاح')}` : '- البيانات غير كافية',
      '',
      'أهم قرار:',
      topDecision ? `- ${String(topDecision.title ?? 'غير متاح')} | impact ${formatNumber(topDecision.impactScore)} | risk ${formatNumber(topDecision.riskScore)}` : '- البيانات غير كافية',
      '',
      'الإجراء الأفضل الآن:',
      `- ${nextBestAction.actionTitle}`,
      `السبب: ${nextBestAction.reason}`,
      `الخطوة المسموحة: ${nextBestAction.allowedNextStep}`,
      '',
      'سلسلة داعمة:',
      chain ? `- ${String(chain.summary ?? 'متاحة')} | score ${formatNumber(chain.score)}` : '- البيانات غير كافية',
      '',
      SAFETY_NOTE
    ].join('\n');
  }

  private formatNextAction(action: ExecutiveCopilotNextAction) {
    return [
      'الإجراء الأفضل الآن:',
      action.actionTitle,
      '',
      `السبب: ${action.reason}`,
      `المخاطر: ${action.risk}`,
      `الثقة: ${formatNumber(action.confidence)}%`,
      `source decision: ${action.sourceDecisionId ? shortId(action.sourceDecisionId) : '-'}`,
      `source root cause: ${action.sourceRootCauseId ? shortId(action.sourceRootCauseId) : '-'}`,
      `source alert group: ${action.sourceAlertGroupId ? shortId(action.sourceAlertGroupId) : '-'}`,
      '',
      `الخطوة المسموحة: ${action.allowedNextStep}`,
      action.safetyNote
    ].join('\n');
  }

  private formatTopRisk(data: CopilotDataSources) {
    if (data.rootCause) {
      return [
        'أخطر مشكلة الآن:',
        `${String(data.rootCause.title ?? 'غير متاح')} | ${String(data.rootCause.module ?? 'غير متاح')} | ${String(data.rootCause.severity ?? 'غير متاح')}`,
        `السبب: ${String(data.rootCause.primaryCause ?? data.rootCause.summary ?? 'البيانات غير كافية')}`,
        `الثقة: ${formatNumber(data.rootCause.confidenceScore)}%`,
        '',
        SAFETY_NOTE
      ].join('\n');
    }
    if (data.alertGroup) {
      return [
        'أخطر مشكلة الآن:',
        `${String(data.alertGroup.title ?? 'غير متاح')} | ${String(data.alertGroup.module ?? 'غير متاح')} | ${String(data.alertGroup.severity ?? 'غير متاح')}`,
        `priority score: ${formatNumber(data.alertGroup.priorityScore)}`,
        '',
        SAFETY_NOTE
      ].join('\n');
    }
    return 'البيانات غير كافية لتحديد أخطر مشكلة الآن.';
  }

  private formatBestDecision(data: CopilotDataSources) {
    if (!data.decision) return 'البيانات غير كافية لتحديد القرار الأفضل.';
    const option = data.decision.options.find((item) => item.id === data.decision?.recommendedOptionId || item.recommended) ?? data.decision.options[0] ?? null;
    return [
      'القرار الأفضل الآن:',
      `${data.decision.title} (${data.decision.id.slice(0, 8)})`,
      `المشكلة: ${data.decision.problemSummary}`,
      `الخيار الموصى به: ${option ? option.optionName : 'البيانات غير كافية'}`,
      `التأثير: ${formatNumber(data.decision.impactScore)} | المخاطر: ${formatNumber(data.decision.riskScore)} | الثقة: ${formatNumber(data.decision.confidenceScore)}%`,
      '',
      SAFETY_NOTE
    ].join('\n');
  }

  private formatDecisionExplanation(
    decision: BusinessDecisionDetails,
    recommended: BusinessDecisionDetails['options'][number] | null,
    alternatives: Array<Record<string, unknown>>,
    sourceRootCause: Record<string, unknown> | null,
    sourceRecommendation: Record<string, unknown> | null,
    graphChain: Record<string, unknown> | null,
    whyChosen: string
  ) {
    return [
      `شرح القرار ${decision.id.slice(0, 8)}`,
      '',
      decision.title,
      decision.problemSummary,
      '',
      `الخيار الموصى به: ${recommended ? recommended.optionName : 'البيانات غير كافية'}`,
      whyChosen,
      '',
      'البدائل:',
      ...(alternatives.length ? alternatives.map((option, index) => `${index + 1}. ${String(option.optionName)} | impact ${formatNumber(option.impactScore)} | risk ${formatNumber(option.riskScore)}`) : ['البيانات غير كافية']),
      '',
      `source root cause: ${sourceRootCause ? `${shortId(sourceRootCause.id)} | ${String(sourceRootCause.title)}` : '-'}`,
      `source recommendation: ${sourceRecommendation ? `${shortId(sourceRecommendation.id)} | ${String(sourceRecommendation.title)}` : '-'}`,
      `graph chain: ${graphChain ? String(graphChain.summary ?? 'متاحة') : '-'}`,
      '',
      SAFETY_NOTE
    ].join('\n');
  }

  private summarizeDecision(decision: BusinessDecisionDetails) {
    const option = decision.options.find((item) => item.id === decision.recommendedOptionId || item.recommended) ?? decision.options[0] ?? null;
    return {
      id: decision.id,
      title: decision.title,
      decisionType: decision.decisionType,
      module: decision.module,
      impactScore: decision.impactScore,
      riskScore: decision.riskScore,
      confidenceScore: decision.confidenceScore,
      recommendedOption: option ? {
        id: option.id,
        optionName: option.optionName,
        summary: option.summary
      } : null
    };
  }

  private summarizeRootCause(row: Row) {
    return {
      id: String(row.id),
      title: String(row.title ?? 'غير متاح'),
      module: String(row.module ?? 'غير متاح'),
      severity: String(row.severity ?? 'غير متاح'),
      primaryCause: String(row.primaryCause ?? row.primary_cause ?? 'غير متاح'),
      confidenceScore: safeNumber(row.confidenceScore ?? row.confidence_score, 0)
    };
  }

  private summarizeAlertGroup(row: Row) {
    return {
      id: String(row.id),
      title: String(row.title ?? 'غير متاح'),
      module: String(row.module ?? 'غير متاح'),
      severity: String(row.severity ?? 'غير متاح'),
      priorityScore: safeNumber(row.priorityScore ?? row.priority_score, 0),
      alertCount: safeNumber(row.alertCount ?? row.alert_count, 0)
    };
  }

  private summarizeChain(chain: BusinessGraphChain) {
    return {
      chainId: chain.chainId,
      chainType: chain.chainType,
      score: chain.score,
      summary: chain.summary,
      path: chain.entities.slice(0, 8).map((entity) => `${entity.entityType}:${entity.entityId.slice(0, 8)}`)
    };
  }

  private summarizeSubgraph(graph: ReturnType<BusinessKnowledgeGraphService['getDecisionGraph']>) {
    if (!graph.center) return null;
    return {
      center: `${graph.center.entityType}:${graph.center.entityId.slice(0, 8)}`,
      summary: graph.center.summary,
      entitiesCount: graph.entities.length,
      relationshipsCount: graph.relationships.length,
      path: graph.entities.slice(0, 8).map((entity) => `${entity.entityType}:${entity.entityId.slice(0, 8)}`)
    };
  }

  private calculateConfidence(data: CopilotDataSources) {
    let score = 20;
    if (data.companyBrain) score += 20;
    if (data.alertGroup) score += 15;
    if (data.rootCause) score += 15;
    if (data.decision) score += 20;
    if (data.chain) score += 10;
    return clamp(score);
  }

  private getLatestBrief(): ExecutiveCopilotBriefRecord | null {
    if (!this.tableExists('executive_copilot_briefs')) return null;
    const row = this.row(`
      SELECT id, brief_type as briefType, title, summary, overall_health_score as overallHealthScore,
             top_risk_json as topRiskJson, top_decision_json as topDecisionJson,
             next_best_action_json as nextBestActionJson, supporting_chain_json as supportingChainJson,
             confidence_score as confidenceScore, created_at as createdAt
      FROM executive_copilot_briefs
      ORDER BY created_at DESC
      LIMIT 1
    `);
    return row ? {
      id: String(row.id),
      briefType: String(row.briefType),
      title: String(row.title),
      summary: String(row.summary),
      overallHealthScore: safeNumber(row.overallHealthScore),
      topRisk: parseRecord(row.topRiskJson),
      topDecision: parseRecord(row.topDecisionJson),
      nextBestAction: parseRecord(row.nextBestActionJson) as unknown as ExecutiveCopilotNextAction,
      supportingChain: parseRecord(row.supportingChainJson),
      confidenceScore: safeNumber(row.confidenceScore),
      createdAt: String(row.createdAt)
    } : null;
  }

  private getLatestCompanyBrain(): Row | null {
    if (!this.tableExists('company_brain_snapshots')) return null;
    return this.row(`
      SELECT id, overall_health_score as overallHealthScore, inventory_health_score as inventoryHealthScore,
             sales_health_score as salesHealthScore, customer_health_score as customerHealthScore,
             supplier_health_score as supplierHealthScore, staff_health_score as staffHealthScore,
             operations_risk_score as operationsRiskScore, critical_issues_count as criticalIssuesCount,
             high_issues_count as highIssuesCount, recommendations_count as recommendationsCount,
             anomaly_count as anomalyCount, summary_json as summaryJson,
             top_priorities_json as topPrioritiesJson, top_opportunities_json as topOpportunitiesJson,
             created_at as createdAt
      FROM company_brain_snapshots
      ORDER BY created_at DESC
      LIMIT 1
    `);
  }

  private getTopAlertGroup(): Row | null {
    if (!this.tableExists('business_alert_groups')) return null;
    return this.row(`
      SELECT id, group_key as groupKey, group_type as groupType, module, severity, title, summary,
             alert_count as alertCount, critical_count as criticalCount, high_count as highCount,
             priority_score as priorityScore, urgency_score as urgencyScore, impact_score as impactScore,
             confidence_score as confidenceScore, representative_alert_id as representativeAlertId,
             recommended_action_json as recommendedActionJson, status, updated_at as updatedAt
      FROM business_alert_groups
      WHERE status = 'active'
      ORDER BY priority_score DESC, critical_count DESC, high_count DESC, updated_at DESC
      LIMIT 1
    `);
  }

  private getTopRootCause(): Row | null {
    if (!this.tableExists('business_root_causes')) return null;
    return this.row(`
      SELECT id, root_cause_type as rootCauseType, module, severity, title, summary,
             primary_cause as primaryCause, confidence_score as confidenceScore,
             source_alert_group_id as sourceAlertGroupId, source_anomaly_id as sourceAnomalyId,
             source_recommendation_id as sourceRecommendationId, updated_at as updatedAt
      FROM business_root_causes
      WHERE status = 'active'
      ORDER BY
        CASE severity WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        confidence_score DESC,
        updated_at DESC
      LIMIT 1
    `);
  }

  private getTopRecommendation(): Row | null {
    if (!this.tableExists('business_recommendations')) return null;
    return this.row(`
      SELECT id, recommendation_type as recommendationType, module, title, summary, priority,
             impact_score as impactScore, urgency_score as urgencyScore, confidence_score as confidenceScore,
             estimated_value as estimatedValue, status, updated_at as updatedAt
      FROM business_recommendations
      WHERE status = 'active'
      ORDER BY
        CASE priority WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END DESC,
        urgency_score DESC,
        impact_score DESC,
        updated_at DESC
      LIMIT 1
    `);
  }

  private getTopStockoutForecast(): Row | null {
    if (!this.tableExists('business_product_forecasts')) return null;
    return this.row(`
      SELECT product_id as productId, product_name as productName, stock_qty as stockQty,
             stockout_probability as stockoutProbability, days_to_stockout as daysToStockout,
             forecast_confidence as forecastConfidence, forecast_reason as forecastReason,
             updated_at as updatedAt
      FROM business_product_forecasts
      ORDER BY stockout_probability DESC, COALESCE(days_to_stockout, 999999) ASC, updated_at DESC
      LIMIT 1
    `);
  }

  private getRootCause(id: string): Record<string, unknown> | null {
    if (!this.tableExists('business_root_causes')) return null;
    const row = this.row(`
      SELECT id, root_cause_type as rootCauseType, module, severity, title, summary,
             primary_cause as primaryCause, confidence_score as confidenceScore
      FROM business_root_causes
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 1
    `, `${id}%`);
    return row ? this.summarizeRootCause(row) : null;
  }

  private getRecommendation(id: string): Record<string, unknown> | null {
    if (!this.tableExists('business_recommendations')) return null;
    const row = this.row(`
      SELECT id, recommendation_type as recommendationType, module, title, summary, priority,
             impact_score as impactScore, urgency_score as urgencyScore, confidence_score as confidenceScore
      FROM business_recommendations
      WHERE id LIKE ?
      ORDER BY updated_at DESC
      LIMIT 1
    `, `${id}%`);
    return row ? {
      id: String(row.id),
      title: String(row.title ?? 'غير متاح'),
      module: String(row.module ?? 'غير متاح'),
      priority: String(row.priority ?? 'غير متاح'),
      impactScore: safeNumber(row.impactScore, 0),
      urgencyScore: safeNumber(row.urgencyScore, 0),
      confidenceScore: safeNumber(row.confidenceScore, 0)
    } : null;
  }

  private normalizeQuestion(text: string) {
    return String(text ?? '')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/\u0640/g, '')
      .replace(/[إأآٱ]/g, 'ا')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private includesAny(text: string, triggers: string[]) {
    return triggers.some((trigger) => text.includes(this.normalizeQuestion(trigger)));
  }

  private extractIdToken(text: string) {
    const match = String(text || '').match(/[0-9a-fA-F]{8,36}/);
    return match ? match[0] : null;
  }

  private recordSnapshot(snapshotType: string, summary: Record<string, unknown>) {
    if (!this.tableExists('executive_copilot_snapshots')) return { id: null as string | null, createdAt: null as string | null };
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO executive_copilot_snapshots (id, snapshot_type, summary_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(id, snapshotType, JSON.stringify(summary), createdAt);
    return { id, createdAt };
  }

  private recordEvent(eventType: string, payload: Record<string, unknown>) {
    if (!this.tableExists('executive_copilot_events')) return;
    db.prepare(`
      INSERT INTO executive_copilot_events (id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?)
    `).run(crypto.randomUUID(), eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private recordFailure(eventType: string, payload: Record<string, unknown>) {
    this.recordEvent(eventType, payload);
    this.emitRuntimeEvent(eventType, 'warning', payload);
  }

  private emitRuntimeEvent(type: string, severity: string, payload: Record<string, unknown>, aggregateId?: string | null) {
    this.runtimeEventService.emitEvent({
      type,
      payload,
      sourceModule: 'executive.copilot',
      aggregateType: 'executive_copilot',
      aggregateId: aggregateId ?? null,
      severity
    });
  }

  private scalar(sql: string, ...params: unknown[]) {
    try {
      const row = db.prepare(sql).get(...(params as any[])) as { value?: unknown } | undefined;
      return safeNumber(row?.value, 0);
    } catch {
      return 0;
    }
  }

  private row<T extends Row = Row>(sql: string, ...params: unknown[]) {
    try {
      return (db.prepare(sql).get(...(params as any[])) as T | undefined) ?? null;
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

  private errorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}
