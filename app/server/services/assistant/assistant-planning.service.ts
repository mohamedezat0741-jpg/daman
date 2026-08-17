import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantDraftService, type AssistantDraftRecord } from './assistant-draft.service.js';
import type { AssistantChannel, AssistantModule, RiskLevel } from './assistant-intent-registry.js';
import { DeveloperPlanner } from './planners/developer-planner.js';
import { FinancePlanner } from './planners/finance-planner.js';
import { InventoryPlanner } from './planners/inventory-planner.js';
import { MarketingPlanner } from './planners/marketing-planner.js';
import type { AssistantPlanner, AssistantPlanResult } from './planners/planner-types.js';
import { ProductsPlanner } from './planners/products-planner.js';
import { PurchasingPlanner } from './planners/purchasing-planner.js';
import { StaffPlanner } from './planners/staff-planner.js';

export type AssistantPlanStatus = 'planned' | 'draft_created' | 'approval_requested' | 'cancelled' | 'expired';

export interface AssistantPlanRecord {
  id: string;
  sessionId: string | null;
  channel: AssistantChannel;
  chatId: string | null;
  userId: string | null;
  planType: string;
  module: AssistantModule;
  title: string;
  summary: string;
  findings: string[];
  recommendations: string[];
  estimatedImpact: Record<string, unknown>;
  riskLevel: RiskLevel;
  confidence: number;
  requiresApproval: boolean;
  draftPayload: Record<string, unknown>;
  safetyNotes: string[];
  linkedDraftId: string | null;
  status: AssistantPlanStatus;
  createdAt: string;
  expiresAt: string | null;
}

export interface AssistantPlanFilters {
  sessionId?: string | null;
  chatId?: string | null;
  channel?: AssistantChannel | null;
  status?: AssistantPlanStatus | null;
  limit?: number;
  offset?: number;
}

export interface CreateAssistantPlanInput {
  planType: string;
  text: string;
  sessionId?: string | null;
  channel: AssistantChannel;
  chatId?: string | number | null;
  userId?: string | null;
  context?: Record<string, unknown>;
}

type DraftTarget = {
  draftType: string;
  module: AssistantModule;
};

const PLAN_TO_DRAFT: Record<string, DraftTarget> = {
  'inventory.plan_reorder': { draftType: 'purchase.order_draft', module: 'suppliers' },
  'purchase.plan_supplier_order': { draftType: 'purchase.order_draft', module: 'suppliers' },
  'inventory.plan_transfer': { draftType: 'inventory.transfer_draft', module: 'inventory' },
  'marketing.plan_campaign': { draftType: 'marketing.campaign_draft', module: 'marketing' },
  'products.plan_price_review': { draftType: 'products.price_change_draft', module: 'products' },
  'products.plan_dead_stock': { draftType: 'products.price_change_draft', module: 'products' },
  'developer.plan_codex_fix': { draftType: 'developer.codex_prompt_draft', module: 'developer' },
  'finance.plan_cash_summary': { draftType: 'approval.request_draft', module: 'runtime' },
  'staff.plan_performance': { draftType: 'approval.request_draft', module: 'staff' }
};

export class AssistantPlanningService {
  private readonly planners: Record<string, AssistantPlanner>;

  constructor(
    private readonly assistantDraftService: AssistantDraftService,
    private readonly runtimeEventService: RuntimeEventService
  ) {
    const inventoryPlanner = new InventoryPlanner();
    const productsPlanner = new ProductsPlanner();
    this.planners = {
      'inventory.plan_reorder': inventoryPlanner,
      'inventory.plan_transfer': inventoryPlanner,
      'marketing.plan_campaign': new MarketingPlanner(),
      'products.plan_price_review': productsPlanner,
      'products.plan_dead_stock': productsPlanner,
      'purchase.plan_supplier_order': new PurchasingPlanner(),
      'finance.plan_cash_summary': new FinancePlanner(),
      'staff.plan_performance': new StaffPlanner(),
      'developer.plan_codex_fix': new DeveloperPlanner()
    };
  }

  createPlan(input: CreateAssistantPlanInput): AssistantPlanRecord {
    const planner = this.planners[input.planType];
    const planId = crypto.randomUUID();
    if (!planner) {
      this.emitRuntimeEvent('assistant.plan_failed', {
        planId,
        planType: input.planType,
        error: 'planner_not_found'
      }, 'error');
      throw new Error(`Planner not found for planType: ${input.planType}`);
    }

    let result: AssistantPlanResult;
    try {
      result = planner.plan({
        planId,
        planType: input.planType,
        text: input.text,
        sessionId: input.sessionId ?? null,
        channel: input.channel,
        chatId: input.chatId === null || input.chatId === undefined ? null : String(input.chatId),
        userId: input.userId ?? null,
        context: input.context
      });
    } catch (error) {
      this.emitRuntimeEvent('assistant.plan_failed', {
        planId,
        planType: input.planType,
        error: error instanceof Error ? error.message : String(error)
      }, 'error');
      throw error;
    }

    const now = new Date().toISOString();
    const expiresAt = this.calculateExpiry(input.planType);
    db.prepare(`
      INSERT INTO assistant_plans (
        id, session_id, channel, chat_id, user_id,
        plan_type, module, title, summary,
        findings_json, recommendations_json, estimated_impact_json,
        risk_level, confidence, requires_approval,
        draft_payload_json, safety_notes_json,
        linked_draft_id, status, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)
    `).run(
      planId,
      input.sessionId ?? null,
      input.channel,
      input.chatId === null || input.chatId === undefined ? null : String(input.chatId),
      input.userId ?? null,
      result.planType,
      result.module,
      result.title,
      result.summary,
      JSON.stringify(result.findings),
      JSON.stringify(result.recommendations),
      JSON.stringify(result.estimatedImpact),
      result.riskLevel,
      result.confidence,
      result.requiresApproval ? 1 : 0,
      JSON.stringify(result.draftPayload),
      JSON.stringify(result.safetyNotes),
      null,
      now,
      expiresAt
    );

    this.recordPlanEvent(planId, 'created', { planType: result.planType });
    this.emitRuntimeEvent('assistant.plan_created', {
      planId,
      planType: result.planType,
      module: result.module,
      channel: input.channel,
      sessionId: input.sessionId ?? null
    });

    const plan = this.getPlan(planId);
    if (!plan) throw new Error(`Plan could not be loaded after creation: ${planId}`);
    return plan;
  }

  createPlanAndDraft(input: CreateAssistantPlanInput, actorUserId?: string | null) {
    const plan = this.createPlan(input);
    const linked = this.planToDraft(plan.id, actorUserId ?? input.userId ?? null);
    return { plan: linked.plan, draft: linked.draft };
  }

  getPlan(id: string): AssistantPlanRecord | null {
    const row = db.prepare(`
      SELECT id, session_id as sessionId, channel, chat_id as chatId, user_id as userId,
             plan_type as planType, module, title, summary,
             findings_json as findingsJson, recommendations_json as recommendationsJson,
             estimated_impact_json as estimatedImpactJson, risk_level as riskLevel,
             confidence, requires_approval as requiresApproval,
             draft_payload_json as draftPayloadJson, safety_notes_json as safetyNotesJson,
             linked_draft_id as linkedDraftId, status, created_at as createdAt, expires_at as expiresAt
      FROM assistant_plans
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapPlanRow(row) : null;
  }

  findPlanByIdPrefix(prefix: string): AssistantPlanRecord | null {
    const cleanPrefix = String(prefix || '').trim();
    if (!cleanPrefix) return null;
    const rows = db.prepare(`
      SELECT id, session_id as sessionId, channel, chat_id as chatId, user_id as userId,
             plan_type as planType, module, title, summary,
             findings_json as findingsJson, recommendations_json as recommendationsJson,
             estimated_impact_json as estimatedImpactJson, risk_level as riskLevel,
             confidence, requires_approval as requiresApproval,
             draft_payload_json as draftPayloadJson, safety_notes_json as safetyNotesJson,
             linked_draft_id as linkedDraftId, status, created_at as createdAt, expires_at as expiresAt
      FROM assistant_plans
      WHERE id LIKE ?
      LIMIT 2
    `).all(`${cleanPrefix}%`) as Array<Record<string, unknown>>;
    if (!rows.length) return null;
    if (rows.length > 1) throw new Error('Plan ID prefix is ambiguous');
    return this.mapPlanRow(rows[0]);
  }

  listPlans(filters: AssistantPlanFilters = {}): AssistantPlanRecord[] {
    const whereClauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.sessionId) {
      whereClauses.push('session_id = ?');
      params.push(filters.sessionId);
    }
    if (filters.chatId) {
      whereClauses.push('chat_id = ?');
      params.push(filters.chatId);
    }
    if (filters.channel) {
      whereClauses.push('channel = ?');
      params.push(filters.channel);
    }
    if (filters.status) {
      whereClauses.push('status = ?');
      params.push(filters.status);
    }
    const limit = Number.isFinite(Number(filters.limit)) ? Math.max(1, Math.trunc(Number(filters.limit))) : 20;
    const offset = Number.isFinite(Number(filters.offset)) ? Math.max(0, Math.trunc(Number(filters.offset))) : 0;
    const where = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const rows = db.prepare(`
      SELECT id, session_id as sessionId, channel, chat_id as chatId, user_id as userId,
             plan_type as planType, module, title, summary,
             findings_json as findingsJson, recommendations_json as recommendationsJson,
             estimated_impact_json as estimatedImpactJson, risk_level as riskLevel,
             confidence, requires_approval as requiresApproval,
             draft_payload_json as draftPayloadJson, safety_notes_json as safetyNotesJson,
             linked_draft_id as linkedDraftId, status, created_at as createdAt, expires_at as expiresAt
      FROM assistant_plans
      ${where}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => this.mapPlanRow(row));
  }

  recordPlanViewed(id: string) {
    const plan = this.getPlan(id);
    if (!plan) throw new Error(`Plan not found: ${id}`);
    this.recordPlanEvent(id, 'viewed', { status: plan.status });
    this.emitRuntimeEvent('assistant.plan_viewed', {
      planId: plan.id,
      planType: plan.planType,
      status: plan.status
    });
    return plan;
  }

  planToDraft(planId: string, actorUserId?: string | null): { plan: AssistantPlanRecord; draft: AssistantDraftRecord; created: boolean } {
    const plan = this.getPlan(planId);
    if (!plan) throw new Error(`Plan not found: ${planId}`);
    if (plan.linkedDraftId) {
      const existingDraft = this.assistantDraftService.getDraft(plan.linkedDraftId);
      if (existingDraft) return { plan, draft: existingDraft, created: false };
    }

    const target = PLAN_TO_DRAFT[plan.planType] ?? { draftType: 'approval.request_draft', module: 'runtime' as AssistantModule };
    const payload = {
      ...plan.draftPayload,
      planId: plan.id,
      planType: plan.planType,
      planSummary: plan.summary,
      findings: plan.findings,
      recommendations: plan.recommendations,
      estimatedImpact: plan.estimatedImpact,
      riskLevel: plan.riskLevel,
      confidence: plan.confidence,
      safetyNotes: plan.safetyNotes
    };
    const draft = this.assistantDraftService.createDraft({
      sessionId: plan.sessionId,
      chatId: plan.chatId,
      userId: plan.userId,
      sourceCommand: 'assistant.plan',
      channel: plan.channel,
      draftType: target.draftType,
      module: target.module,
      title: `مسودة من ${plan.title}`,
      summary: plan.summary,
      payload,
      riskLevel: plan.riskLevel,
      approvalRequired: plan.requiresApproval,
      createdBy: actorUserId ?? plan.userId
    });

    db.prepare(`
      UPDATE assistant_plans
      SET linked_draft_id = ?, status = 'draft_created'
      WHERE id = ?
    `).run(draft.id, plan.id);
    this.recordPlanEvent(plan.id, 'linked_to_draft', { draftId: draft.id, draftType: draft.draftType });
    this.emitRuntimeEvent('assistant.plan_linked_to_draft', {
      planId: plan.id,
      draftId: draft.id,
      planType: plan.planType,
      draftType: draft.draftType
    });

    const updatedPlan = this.getPlan(plan.id);
    if (!updatedPlan) throw new Error(`Plan could not be loaded after draft link: ${plan.id}`);
    return { plan: updatedPlan, draft, created: true };
  }

  private calculateExpiry(planType: string) {
    const hours = planType === 'developer.plan_codex_fix' ? 24 : 48;
    return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  }

  private mapPlanRow(row: Record<string, unknown>): AssistantPlanRecord {
    return {
      id: String(row.id),
      sessionId: row.sessionId === null || row.sessionId === undefined ? null : String(row.sessionId),
      channel: String(row.channel) as AssistantChannel,
      chatId: row.chatId === null || row.chatId === undefined ? null : String(row.chatId),
      userId: row.userId === null || row.userId === undefined ? null : String(row.userId),
      planType: String(row.planType),
      module: String(row.module) as AssistantModule,
      title: String(row.title),
      summary: String(row.summary),
      findings: this.parseStringArray(row.findingsJson),
      recommendations: this.parseStringArray(row.recommendationsJson),
      estimatedImpact: this.parseRecord(row.estimatedImpactJson),
      riskLevel: String(row.riskLevel) as RiskLevel,
      confidence: Number(row.confidence ?? 0),
      requiresApproval: Boolean(row.requiresApproval),
      draftPayload: this.parseRecord(row.draftPayloadJson),
      safetyNotes: this.parseStringArray(row.safetyNotesJson),
      linkedDraftId: row.linkedDraftId === null || row.linkedDraftId === undefined ? null : String(row.linkedDraftId),
      status: String(row.status) as AssistantPlanStatus,
      createdAt: String(row.createdAt),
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

  private parseStringArray(value: unknown): string[] {
    if (!value) return [];
    try {
      const parsed = JSON.parse(String(value));
      return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
    } catch {
      return [];
    }
  }

  private recordPlanEvent(planId: string, eventType: string, details: Record<string, unknown> = {}) {
    db.prepare(`
      INSERT INTO assistant_plan_events (id, plan_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), planId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, payload: Record<string, unknown>, severity = 'info') {
    try {
      this.runtimeEventService.emitEvent({
        type,
        payload,
        sourceModule: 'assistant',
        severity
      });
    } catch {
      // Planning must stay isolated from runtime event persistence failures.
    }
  }
}
