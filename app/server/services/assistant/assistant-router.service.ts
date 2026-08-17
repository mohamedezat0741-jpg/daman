import { ArabicIntentMatcher } from './arabic-intent-matcher.js';
import {
  AssistantIntentRegistry,
  type AssistantActionPlan,
  type AssistantHandler,
  type AssistantRequest,
  type AssistantResponse,
  type AssistantChannel,
  type AssistantModule,
  type RiskLevel
} from './assistant-intent-registry.js';
import { AssistantRiskService, type RiskAssessment } from './assistant-risk.service.js';
import { AssistantSessionService, type AssistantSession } from './assistant-session.service.js';
import { AssistantAuditService, type AuditLogEntry } from './assistant-audit.service.js';
import { AssistantPermissionService } from './assistant-permission.service.js';
import { registerAssistantReadOnlyHandlers, type AssistantHandlerDependencies } from './assistant-handlers.js';
import { AssistantDraftService } from './assistant-draft.service.js';
import { AssistantPlanningService, type AssistantPlanRecord } from './assistant-planning.service.js';
export interface AssistantRouterDependencies extends AssistantHandlerDependencies {
  assistantDraftService?: AssistantDraftService;
  assistantPlanningService?: AssistantPlanningService;
}

export class AssistantRouterService {
  private readonly registry = new AssistantIntentRegistry();
  private readonly matcher = new ArabicIntentMatcher(this.registry);
  private readonly riskService = new AssistantRiskService();
  private readonly sessionService = new AssistantSessionService();
  private readonly auditService = new AssistantAuditService();
  private readonly permissionService = new AssistantPermissionService();
  private readonly handlers = new Map<string, AssistantHandler>();

  constructor(private readonly deps: AssistantRouterDependencies = {}) {
    registerAssistantReadOnlyHandlers(this, deps);
  }

  registerHandler(handlerName: string, handler: AssistantHandler): void {
    this.handlers.set(handlerName, handler);
  }

  getIntents() {
    return this.registry.getAllIntents();
  }

  getSession(input: string | { sessionId?: string; channel?: AssistantChannel; userId?: string | null; chatId?: string | number | null }): AssistantSession | null {
    if (typeof input === 'string') return this.sessionService.getSession(input);
    if (input.sessionId) return this.sessionService.getSession(String(input.sessionId));
    return this.sessionService.findLatestSession({
      channel: input.channel,
      userId: input.userId ?? null,
      chatId: input.chatId ?? null
    });
  }

  getAuditLog(input: { limit?: number; sessionId?: string | null } = {}): AuditLogEntry[] {
    if (input.sessionId) return this.auditService.getSessionAuditLog(input.sessionId, input.limit ?? 50);
    return this.auditService.getAuditLog(input.limit ?? 50);
  }

  async processRequest(request: AssistantRequest): Promise<AssistantResponse> {
    const cleanText = String(request.text ?? '').trim();
    const safeRequest: AssistantRequest = { ...request, text: cleanText };

    let session: AssistantSession | null = null;
    let normalizedText = '';

    try {
      session = this.sessionService.getOrCreateSession(
        safeRequest.channel,
        safeRequest.userId ?? null,
        safeRequest.chatId ?? null,
        safeRequest.context ?? null
      );
      normalizedText = this.matcher.normalizeArabicText(cleanText);

      if (!cleanText) {
        const response = this.createResponse({
          handled: false,
          intent: null,
          module: null,
          riskLevel: 'LEVEL_0_READ_ONLY',
          requiresApproval: false,
          responseText: 'اكتب سؤال قراءة فقط ليتمكن المساعد من فهم الطلب.',
          blockedReason: 'empty_text'
        });
        this.logAudit(session, safeRequest, normalizedText, response, 'empty_text');
        return response;
      }

      const textRisk = this.riskService.assessText(normalizedText, safeRequest.channel);
      if (textRisk) {
        const response = this.blockedResponse(null, null, textRisk);
        this.auditService.logIntentMatch({
          channel: safeRequest.channel,
          rawText: cleanText,
          normalizedText,
          detectedIntent: null,
          confidence: 0,
          module: null
        });
        this.logAudit(session, safeRequest, normalizedText, response, textRisk.decision ?? 'blocked_text_risk', textRisk.actionPlan ?? null);
        this.emitAssistantEvent('assistant.intent_blocked', 'warning', {
          sessionId: session.id,
          channel: safeRequest.channel,
          reason: textRisk.blockedReason ?? textRisk.reason,
          riskLevel: textRisk.riskLevel
        });
        return response;
      }

      const match = this.matcher.matchIntent(cleanText);
      const intent = match.intent;

      this.auditService.logIntentMatch({
        channel: safeRequest.channel,
        rawText: cleanText,
        normalizedText,
        detectedIntent: intent?.intentKey ?? null,
        confidence: match.confidence,
        module: intent?.module ?? null
      });

      if (intent) {
        this.emitAssistantEvent('assistant.intent_detected', 'info', {
          sessionId: session.id,
          channel: safeRequest.channel,
          intent: intent.intentKey,
          module: intent.module,
          confidence: match.confidence
        });
      }

      const intentRisk = this.riskService.assessIntent(intent, safeRequest.channel);

      if (!intent) {
        const response = this.blockedResponse(null, null, intentRisk);
        this.logAudit(session, safeRequest, normalizedText, response, intentRisk.decision ?? 'unrecognized');
        return response;
      }

      if (!this.permissionService.canAccessIntent(intent, safeRequest)) {
        const deniedReason = this.permissionService.getDeniedReason(intent, safeRequest);
        const response = this.createResponse({
          handled: false,
          intent: intent.intentKey,
          module: intent.module,
          riskLevel: 'LEVEL_5_FORBIDDEN',
          requiresApproval: false,
          responseText: 'هذا الطلب غير مسموح على هذه القناة.',
          blockedReason: deniedReason
        });
        this.logAudit(session, safeRequest, normalizedText, response, 'blocked_permission');
        this.emitAssistantEvent('assistant.intent_blocked', 'warning', {
          sessionId: session.id,
          channel: safeRequest.channel,
          intent: intent.intentKey,
          module: intent.module,
          reason: deniedReason
        });
        return response;
      }

      if (!intentRisk.canExecute) {
        if (intentRisk.riskLevel === 'LEVEL_2_DRAFT' && intent.planType && this.deps.assistantPlanningService) {
          const { plan, draft } = this.deps.assistantPlanningService.createPlanAndDraft({
            planType: intent.planType,
            text: safeRequest.text,
            sessionId: session.id,
            channel: safeRequest.channel,
            chatId: safeRequest.chatId ?? null,
            userId: safeRequest.userId ?? null,
            context: safeRequest.context
          }, safeRequest.userId ?? null);

          const response = this.createResponse({
            handled: true,
            intent: intent.intentKey,
            module: intent.module,
            riskLevel: intent.riskLevel,
            requiresApproval: intent.requiresApproval,
            responseText: this.formatPlanResponse(plan, draft.id),
            draftId: draft.id,
            draftType: draft.draftType,
            planId: plan.id,
            planType: plan.planType,
            summary: plan.summary,
            findings: plan.findings.slice(0, 3),
            recommendations: plan.recommendations.slice(0, 3),
            confidence: plan.confidence,
            nextAction: `/approve_draft ${draft.id.slice(0, 8)}`
          });

          this.logAudit(session, safeRequest, normalizedText, response, 'plan_and_draft_created');
          return response;
        }

        if (intentRisk.riskLevel === 'LEVEL_2_DRAFT' && intent.draftType && this.deps.assistantDraftService) {
          const draft = this.deps.assistantDraftService.createDraft({
            sessionId: session.id,
            chatId: safeRequest.chatId ? String(safeRequest.chatId) : null,
            userId: safeRequest.userId ?? null,
            sourceCommand: safeRequest.context?.command ? String(safeRequest.context.command) : null,
            channel: safeRequest.channel,
            draftType: intent.draftType,
            module: intent.module,
            title: `مسودة ${intent.description}`,
            summary: safeRequest.text,
            payload: { originalText: safeRequest.text },
            riskLevel: intent.riskLevel,
            approvalRequired: intent.requiresApproval,
            createdBy: safeRequest.userId ?? null
          });

          const response = this.createResponse({
            handled: true,
            intent: intent.intentKey,
            module: intent.module,
            riskLevel: intent.riskLevel,
            requiresApproval: intent.requiresApproval,
            responseText: 'تم إنشاء مسودة آمنة ولم يتم تنفيذ أي إجراء.',
            draftId: draft.id,
            draftType: draft.draftType,
            summary: draft.summary,
            nextAction: 'يمكنك طلب الموافقة على هذه المسودة'
          });

          this.logAudit(session, safeRequest, normalizedText, response, 'draft_created');
          return response;
        }

        if (intent.intentKey === 'approval.create_from_draft' && this.deps.assistantDraftService) {
          const drafts = this.deps.assistantDraftService.listDrafts({ sessionId: session.id, status: 'draft', limit: 5, offset: 0 });
          const lastDraft = drafts.find((draft) => draft.approvalRequired) ?? null;
          if (!lastDraft) {
            const response = this.createResponse({
              handled: false,
              intent: intent.intentKey,
              module: intent.module,
              riskLevel: intentRisk.riskLevel,
              requiresApproval: intent.requiresApproval,
              responseText: 'لم أجد مسودة سابقة في هذا السياق لطلب الموافقة عليها.',
              blockedReason: 'no_draft_available'
            });
            this.logAudit(session, safeRequest, normalizedText, response, 'no_draft_available');
            return response;
          }

          const approvalRequest = this.deps.assistantDraftService.createApprovalRequestFromDraft(lastDraft.id, safeRequest.userId ?? null);
          const response = this.createResponse({
            handled: true,
            intent: intent.intentKey,
            module: intent.module,
            riskLevel: intentRisk.riskLevel,
            requiresApproval: intent.requiresApproval,
            responseText: 'تم إرسال طلب موافقة للمراجعة. لن يتم تنفيذ أي إجراء قبل الاعتماد.',
            draftId: lastDraft.id,
            draftType: lastDraft.draftType,
            summary: lastDraft.summary,
            nextAction: 'انتظر قرار الموافقة ثم راجع حالة الطلب'
          });

          this.logAudit(session, safeRequest, normalizedText, response, 'approval_request_created');
          this.emitAssistantEvent('assistant.draft_approval_requested', 'info', {
            sessionId: session.id,
            draftId: lastDraft.id,
            approvalRequestId: approvalRequest.id
          });
          return response;
        }

        const response = this.blockedResponse(intent.intentKey, intent.module, intentRisk);
        this.logAudit(session, safeRequest, normalizedText, response, intentRisk.decision ?? 'blocked_risk', intentRisk.actionPlan ?? null);
        this.emitAssistantEvent('assistant.intent_blocked', 'warning', {
          sessionId: session.id,
          channel: safeRequest.channel,
          intent: intent.intentKey,
          module: intent.module,
          reason: intentRisk.blockedReason ?? intentRisk.reason,
          riskLevel: intentRisk.riskLevel
        });
        return response;
      }

      const handler = this.handlers.get(intent.handlerName);
      if (!handler) {
        const response = this.createResponse({
          handled: false,
          intent: intent.intentKey,
          module: intent.module,
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          responseText: `${intent.intentKey} غير متاح حاليًا.`,
          blockedReason: 'handler_not_found'
        });
        this.logAudit(session, safeRequest, normalizedText, response, 'handler_not_found');
        return response;
      }

      try {
        const responseText = await handler.handle(safeRequest);
        const response = this.createResponse({
          handled: true,
          intent: intent.intentKey,
          module: intent.module,
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          responseText: responseText || 'تمت معالجة الطلب كقراءة فقط.'
        });

        this.sessionService.updateSession(session.id, {
          context: safeRequest.context ?? null,
          lastIntent: intent.intentKey
        });
        this.logAudit(session, safeRequest, normalizedText, response, 'executed_read_only');
        return response;
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        const response = this.createResponse({
          handled: false,
          intent: intent.intentKey,
          module: intent.module,
          riskLevel: intent.riskLevel,
          requiresApproval: false,
          responseText: 'حدث خطأ أثناء معالجة الطلب كقراءة فقط.',
          error: errorMessage
        });
        this.logAudit(session, safeRequest, normalizedText, response, 'error', null, errorMessage);
        this.emitAssistantEvent('assistant.intent_failed', 'error', {
          sessionId: session.id,
          channel: safeRequest.channel,
          intent: intent.intentKey,
          module: intent.module,
          error: errorMessage
        });
        return response;
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return this.createResponse({
        handled: false,
        intent: null,
        module: null,
        riskLevel: 'LEVEL_5_FORBIDDEN',
        requiresApproval: false,
        responseText: 'حدث خطأ حرج أثناء معالجة طلب المساعد.',
        error: errorMessage
      });
    }
  }

  private blockedResponse(intent: string | null, module: AssistantModule | null, risk: RiskAssessment): AssistantResponse {
    return this.createResponse({
      handled: false,
      intent,
      module,
      riskLevel: risk.riskLevel,
      requiresApproval: risk.requiresApproval,
      responseText: risk.responseText,
      actionPlan: risk.actionPlan ?? null,
      blockedReason: risk.blockedReason ?? risk.reason
    });
  }

  private createResponse(input: {
    handled: boolean;
    intent: string | null;
    module: AssistantModule | null;
    riskLevel: RiskLevel | null;
    requiresApproval: boolean;
    responseText: string;
    actionPlan?: AssistantActionPlan | null;
    blockedReason?: string | null;
    draftId?: string | null;
    draftType?: string | null;
    planId?: string | null;
    planType?: string | null;
    summary?: string | null;
    findings?: string[] | null;
    recommendations?: string[] | null;
    confidence?: number | null;
    nextAction?: string | null;
    error?: string | null;
  }): AssistantResponse {
    return {
      handled: input.handled,
      intent: input.intent,
      module: input.module,
      riskLevel: input.riskLevel,
      requiresApproval: input.requiresApproval,
      responseText: input.responseText,
      actionPlan: input.actionPlan ?? null,
      blockedReason: input.blockedReason ?? null,
      draftId: input.draftId ?? null,
      draftType: input.draftType ?? null,
      planId: input.planId ?? null,
      planType: input.planType ?? null,
      summary: input.summary ?? null,
      findings: input.findings ?? null,
      recommendations: input.recommendations ?? null,
      confidence: input.confidence ?? null,
      nextAction: input.nextAction ?? null,
      error: input.error ?? null
    };
  }

  private formatPlanResponse(plan: AssistantPlanRecord, draftId: string) {
    const findings = plan.findings.slice(0, 3).map((item, index) => `${index + 1}. ${item}`);
    const recommendations = plan.recommendations.slice(0, 3).map((item, index) => `${index + 1}. ${item}`);
    const confidence = Math.round(plan.confidence * 100);
    return [
      '📋 خطة تشغيلية',
      '',
      'تم إعداد خطة تشغيلية وإنشاء مسودة آمنة.',
      '',
      `المعرف: ${plan.id.slice(0, 8)}`,
      `المسودة: ${draftId.slice(0, 8)}`,
      `النوع: ${plan.planType}`,
      `المخاطر: ${plan.riskLevel}`,
      `الثقة: ${confidence}%`,
      '',
      'الملخص:',
      plan.summary,
      '',
      'النتائج:',
      ...(findings.length ? findings : ['1. لا توجد نتائج كافية.']),
      '',
      'التوصيات:',
      ...(recommendations.length ? recommendations : ['1. المراجعة اليدوية مطلوبة.']),
      '',
      'الأمر التالي:',
      `/approve_draft ${draftId.slice(0, 8)}`
    ].join('\n');
  }

  private logAudit(
    session: AssistantSession,
    request: AssistantRequest,
    normalizedText: string,
    response: AssistantResponse,
    decision: string,
    actionPlan: AssistantActionPlan | null = response.actionPlan ?? null,
    errorMessage?: string | null
  ) {
    this.auditService.logRequest({
      sessionId: session.id,
      channel: request.channel,
      inputText: request.text,
      normalizedText,
      detectedIntent: response.intent,
      module: response.module,
      riskLevel: response.riskLevel,
      requiresApproval: response.requiresApproval,
      decision,
      responseText: response.responseText,
      actionPlan,
      errorMessage: errorMessage ?? null
    });
  }

  private emitAssistantEvent(eventType: string, severity: string, payload: Record<string, unknown>) {
    try {
      this.deps.runtimeEventService?.emitEvent({
        type: eventType,
        payload,
        actorUserId: 'system',
        sourceModule: 'assistant',
        aggregateType: 'assistant_request',
        aggregateId: typeof payload.sessionId === 'string' ? payload.sessionId : null,
        severity
      });
    } catch {
      // Assistant audit must not fail because runtime event persistence is unavailable.
    }
  }
}
