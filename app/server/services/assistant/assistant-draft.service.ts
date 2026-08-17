import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import { AuditService } from '../audit.service.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { ApprovalService, ApprovalRequestRecord } from '../approval.service.js';

export type AssistantDraftStatus =
  | 'draft'
  | 'approval_requested'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'expired';

export interface AssistantDraftRecord {
  id: string;
  sessionId: string | null;
  chatId: string | null;
  userId: string | null;
  sourceCommand: string | null;
  channel: string;
  draftType: string;
  module: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  riskLevel: string;
  approvalRequired: boolean;
  approvalRequestId: string | null;
  status: AssistantDraftStatus;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface AssistantDraftFilters {
  sessionId?: string | null;
  chatId?: string | null;
  channel?: string | null;
  status?: AssistantDraftStatus | null;
  limit?: number;
  offset?: number;
}

const ALLOWED_DRAFT_TYPES = new Set([
  'marketing.campaign_draft',
  'purchase.order_draft',
  'inventory.transfer_draft',
  'products.price_change_draft',
  'developer.codex_prompt_draft',
  'approval.request_draft',
  'followup.task_draft'
]);

export class AssistantDraftService {
  constructor(
    private readonly auditService: AuditService,
    private readonly runtimeEventService: RuntimeEventService,
    private readonly approvalService: ApprovalService
  ) {}

  private calculateExpiryTime(draftType: string): string {
    const now = new Date();
    const expiryMs: Record<string, number> = {
      'marketing.campaign_draft': 48 * 60 * 60 * 1000,
      'purchase.order_draft': 72 * 60 * 60 * 1000,
      'inventory.transfer_draft': 24 * 60 * 60 * 1000,
      'products.price_change_draft': 24 * 60 * 60 * 1000,
      'developer.codex_prompt_draft': 24 * 60 * 60 * 1000,
      'approval.request_draft': 24 * 60 * 60 * 1000,
      'followup.task_draft': 24 * 60 * 60 * 1000
    };
    const ttl = expiryMs[draftType] ?? 24 * 60 * 60 * 1000;
    return new Date(now.getTime() + ttl).toISOString();
  }

  private enrichPayload(draftType: string, basePayload: Record<string, unknown>): Record<string, unknown> {
    const originalText = String(basePayload.originalText ?? basePayload.text ?? '').trim();
    const normalizedText = originalText.toLowerCase();
    const safetyNotes = 'Draft only. No WhatsApp send, purchase creation, inventory transfer, price change, file edit, shell command, or business execution is performed.';
    const enriched: Record<string, unknown> = { ...basePayload, safetyNotes };
    switch (draftType) {
      case 'marketing.campaign_draft':
        return {
          ...enriched,
          targetSegment: enriched['targetSegment'] ?? (normalizedText.includes('\u062e\u0627\u0645\u0644') ? 'inactive_customers' : null),
          channel: enriched['channel'] ?? (normalizedText.includes('whatsapp') || normalizedText.includes('\u0648\u0627\u062a\u0633') ? 'whatsapp_draft_only' : 'review_only'),
          goal: enriched['goal'] ?? 'reactivation',
          estimatedAudience: enriched['estimatedAudience'] ?? null,
          messageTone: enriched['messageTone'] ?? 'professional'
        };
      case 'purchase.order_draft':
        return {
          ...enriched,
          basis: enriched['basis'] ?? 'low_stock',
          estimatedItems: enriched['estimatedItems'] ?? null,
          supplierStrategy: enriched['supplierStrategy'] ?? 'standard'
        };
      case 'inventory.transfer_draft':
        return {
          ...enriched,
          fromLocation: enriched['fromLocation'] ?? null,
          toLocation: enriched['toLocation'] ?? null,
          estimatedItems: enriched['estimatedItems'] ?? null
        };
      case 'products.price_change_draft':
        return {
          ...enriched,
          productScope: enriched['productScope'] ?? null,
          suggestedChange: enriched['suggestedChange'] ?? null,
          requiresManualReview: enriched['requiresManualReview'] ?? true
        };
      case 'developer.codex_prompt_draft':
        return {
          ...enriched,
          topic: enriched['topic'] ?? (originalText || 'codex_task'),
          scope: enriched['scope'] ?? 'draft_prompt_only',
          forbiddenActions: enriched['forbiddenActions'] ?? ['voice', 'ai_generation', 'shell_execution', 'business_execution', 'file_deletion', 'production_data_changes'],
          generatedPrompt: enriched['generatedPrompt'] ?? [
            'Draft a safe Codex task plan for:',
            originalText || 'the requested issue',
            '',
            'Constraints:',
            '- Do not run shell commands.',
            '- Do not edit files.',
            '- Do not execute business actions.',
            '- Produce only a reviewable prompt draft.'
          ].join('\n')
        };
      case 'followup.task_draft': {
        const TASK_TYPES = ['customer_followup', 'rep_followup', 'collection_reminder', 'repair_ready', 'repair_overdue', 'unpaid_invoice', 'inactive_customer', 'marketing_followup'];
        const TARGET_TYPES = ['customer', 'staff', 'repair', 'sale'];
        const PRIORITIES = ['low', 'medium', 'high'];
        const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
        const pick = (v: unknown, allowed: string[], fallback: string): string => (typeof v === 'string' && allowed.includes(v) ? v : fallback);
        // Sanitize: keep ONLY the allowed follow-up fields (drop originalText and any forbidden field —
        // no WhatsApp/payment/cashbox/ledger/inventory/status/raw-command can survive). The task is a
        // proposal only; nothing is created until a human approves and manually confirms.
        return {
          safetyNotes: `${safetyNotes} Draft only. No follow-up task is created until approved and manually confirmed.`,
          taskType: pick(enriched['taskType'], TASK_TYPES, 'customer_followup'),
          targetType: pick(enriched['targetType'], TARGET_TYPES, 'customer'),
          targetId: str(enriched['targetId']),
          title: str(enriched['title']) ?? 'مهمة متابعة مقترحة',
          note: str(enriched['note']),
          priority: pick(enriched['priority'], PRIORITIES, 'medium'),
          dueAt: str(enriched['dueAt']),
          sourceRefId: str(enriched['sourceRefId']),
          reason: str(enriched['reason']) ?? 'اقتراح متابعة من المساعد',
          suggestedByAssistant: true
        };
      }
      default:
        return enriched;
    }
  }


  createDraft(input: {
    sessionId?: string | null;
    chatId?: string | null;
    userId?: string | null;
    sourceCommand?: string | null;
    channel: string;
    draftType: string;
    module: string;
    title: string;
    summary: string;
    payload?: Record<string, unknown>;
    riskLevel: string;
    approvalRequired: boolean;
    createdBy?: string | null;
  }): AssistantDraftRecord {
    if (!ALLOWED_DRAFT_TYPES.has(input.draftType)) {
      const error = new Error(`draftType not supported: ${input.draftType}`);
      this.emitFailedEvent({ draftId: null, actorUserId: input.createdBy ?? null, details: { error: error.message, draftType: input.draftType } });
      throw error;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const expiresAt = this.calculateExpiryTime(input.draftType);
    const enriched = this.enrichPayload(input.draftType, input.payload ?? { text: input.summary });
    const payloadJson = JSON.stringify(enriched);

    db.prepare(`
      INSERT INTO assistant_drafts (
        id, session_id, chat_id, user_id, source_command,
        channel, draft_type, module, title, summary,
        payload_json, risk_level, approval_required, approval_request_id,
        status, created_by, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.sessionId ?? null,
      input.chatId ?? null,
      input.userId ?? null,
      input.sourceCommand ?? null,
      input.channel,
      input.draftType,
      input.module,
      input.title,
      input.summary,
      payloadJson,
      input.riskLevel,
      input.approvalRequired ? 1 : 0,
      null,
      'draft',
      input.createdBy ?? null,
      now,
      now,
      expiresAt
    );

    this.recordDraftEvent(id, 'created', input.createdBy ?? null, { draftType: input.draftType });
    this.emitRuntimeEvent('assistant.draft_created', {
      draftId: id,
      draftType: input.draftType,
      module: input.module,
      sessionId: input.sessionId,
      channel: input.channel,
      createdBy: input.createdBy ?? null
    });

    return this.mapDraftRow({
      id,
      sessionId: input.sessionId ?? null,
      chatId: input.chatId ?? null,
      userId: input.userId ?? null,
      sourceCommand: input.sourceCommand ?? null,
      channel: input.channel,
      draftType: input.draftType,
      module: input.module,
      title: input.title,
      summary: input.summary,
      payloadJson,
      riskLevel: input.riskLevel,
      approvalRequired: input.approvalRequired ? 1 : 0,
      approvalRequestId: null,
      status: 'draft',
      createdBy: input.createdBy ?? null,
      createdAt: now,
      updatedAt: now,
      expiresAt
    });
  }

  getDraft(id: string): AssistantDraftRecord | null {
    const row = db.prepare(`
      SELECT id, session_id as sessionId, chat_id as chatId, user_id as userId, source_command as sourceCommand, channel, draft_type as draftType,
             module, title, summary, payload_json as payloadJson,
             risk_level as riskLevel, approval_required as approvalRequired,
             approval_request_id as approvalRequestId, status,
             created_by as createdBy, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM assistant_drafts
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapDraftRow(row) : null;
  }

  listDrafts(filters: AssistantDraftFilters = {}) {
    const whereClauses: string[] = [];
    const params: Array<string | number | null> = [];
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
    const where = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const limit = Number.isFinite(Number(filters.limit)) ? Math.max(1, Math.trunc(Number(filters.limit))) : 20;
    const offset = Number.isFinite(Number(filters.offset)) ? Math.max(0, Math.trunc(Number(filters.offset))) : 0;

    const rows = db.prepare(`
      SELECT id, session_id as sessionId, chat_id as chatId, user_id as userId, source_command as sourceCommand, channel, draft_type as draftType,
             module, title, summary, payload_json as payloadJson,
             risk_level as riskLevel, approval_required as approvalRequired,
             approval_request_id as approvalRequestId, status,
             created_by as createdBy, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM assistant_drafts
      ${where}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapDraftRow(row));
  }

  cancelDraft(id: string, actorUserId?: string | null) {
    const draft = this.getDraft(id);
    if (!draft) throw new Error(`Draft not found: ${id}`);
    if (draft.status !== 'draft' && draft.status !== 'approval_requested') {
      throw new Error(`Cannot cancel draft in status ${draft.status}`);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE assistant_drafts
      SET status = 'cancelled', updated_at = ?
      WHERE id = ?
    `).run(now, id);

    this.recordDraftEvent(id, 'cancelled', actorUserId ?? null, { status: draft.status });
    this.emitRuntimeEvent('assistant.draft_cancelled', {
      draftId: id,
      draftType: draft.draftType,
      previousStatus: draft.status,
      requestedBy: actorUserId ?? null
    });

    return this.getDraft(id);
  }

  recordDraftViewed(id: string, actorUserId?: string | null) {
    const draft = this.getDraft(id);
    if (!draft) throw new Error(`Draft not found: ${id}`);
    this.emitRuntimeEvent('assistant.draft_viewed', {
      draftId: draft.id,
      draftType: draft.draftType,
      status: draft.status,
      viewedBy: actorUserId ?? null
    });
    return draft;
  }

  getDraftDetails(id: string, actorUserId?: string | null) {
    return this.recordDraftViewed(id, actorUserId ?? null);
  }

  createApprovalRequestFromDraft(draftId: string, actorUserId?: string | null): ApprovalRequestRecord {
    const draft = this.getDraft(draftId);
    if (!draft) throw new Error(`Draft not found: ${draftId}`);
    if (draft.status !== 'draft') {
      throw new Error(`Draft must be in draft status to request approval, current=${draft.status}`);
    }

    const linkedPlan = this.getLinkedPlanForDraft(draft.id);
    const approvalRequest = this.approvalService.createRequest({
      requestType: draft.draftType,
      sourceModule: draft.module,
      entityType: 'assistant_draft',
      entityId: draft.id,
      requestedBy: actorUserId ?? 'system',
      payload: {
        draftId: draft.id,
        draftType: draft.draftType,
        draftSummary: draft.summary,
        draftPayload: draft.payload,
        planId: linkedPlan?.planId ?? this.stringFromPayload(draft.payload, 'planId'),
        estimatedImpact: linkedPlan?.estimatedImpact ?? this.recordFromPayload(draft.payload, 'estimatedImpact'),
        riskLevel: linkedPlan?.riskLevel ?? this.stringFromPayload(draft.payload, 'riskLevel') ?? draft.riskLevel,
        safetyNotes: linkedPlan?.safetyNotes ?? this.arrayFromPayload(draft.payload, 'safetyNotes'),
        requiresExecution: false
      }
    });
    if (!approvalRequest) {
      throw new Error(`Approval request could not be created for draft: ${draftId}`);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE assistant_drafts
      SET approval_request_id = ?, status = 'approval_requested', updated_at = ?
      WHERE id = ?
    `).run(approvalRequest.id, now, draft.id);

    this.recordDraftEvent(draft.id, 'approval_requested', actorUserId ?? null, {
      approvalRequestId: approvalRequest.id,
      draftType: draft.draftType
    });
    this.emitRuntimeEvent('assistant.draft_approval_requested', {
      draftId: draft.id,
      approvalRequestId: approvalRequest.id,
      draftType: draft.draftType,
      requestedBy: actorUserId ?? null
    });
    if (linkedPlan) {
      this.markLinkedPlanApprovalRequested(linkedPlan.planId, approvalRequest.id);
    }

    return approvalRequest;
  }

  markDraftApproved(draftId: string, approvalRequestId: string) {
    const draft = this.getDraft(draftId);
    if (!draft) throw new Error(`Draft not found: ${draftId}`);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE assistant_drafts
      SET approval_request_id = ?, status = 'approved', updated_at = ?
      WHERE id = ?
    `).run(approvalRequestId, now, draftId);

    this.recordDraftEvent(draftId, 'approved', null, { approvalRequestId });
    this.emitRuntimeEvent('assistant.draft_approved', {
      draftId,
      approvalRequestId,
      draftType: draft.draftType
    });

    return this.getDraft(draftId);
  }

  markDraftRejected(draftId: string, approvalRequestId: string) {
    const draft = this.getDraft(draftId);
    if (!draft) throw new Error(`Draft not found: ${draftId}`);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE assistant_drafts
      SET approval_request_id = ?, status = 'rejected', updated_at = ?
      WHERE id = ?
    `).run(approvalRequestId, now, draftId);

    this.recordDraftEvent(draftId, 'rejected', null, { approvalRequestId });
    this.emitRuntimeEvent('assistant.draft_rejected', {
      draftId,
      approvalRequestId,
      draftType: draft.draftType
    });

    return this.getDraft(draftId);
  }

  private mapDraftRow(row: Record<string, unknown>): AssistantDraftRecord {
    return {
      id: String(row.id),
      sessionId: row.sessionId === null || row.sessionId === undefined ? null : String(row.sessionId),
      chatId: row.chatId === null || row.chatId === undefined ? null : String(row.chatId),
      userId: row.userId === null || row.userId === undefined ? null : String(row.userId),
      sourceCommand: row.sourceCommand === null || row.sourceCommand === undefined ? null : String(row.sourceCommand),
      channel: String(row.channel),
      draftType: String(row.draftType),
      module: String(row.module),
      title: String(row.title),
      summary: String(row.summary),
      payload: row.payloadJson ? JSON.parse(String(row.payloadJson)) : {},
      riskLevel: String(row.riskLevel),
      approvalRequired: Boolean(row.approvalRequired),
      approvalRequestId: row.approvalRequestId === null || row.approvalRequestId === undefined ? null : String(row.approvalRequestId),
      status: String(row.status) as AssistantDraftStatus,
      createdBy: row.createdBy === null || row.createdBy === undefined ? null : String(row.createdBy),
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private recordDraftEvent(draftId: string, eventType: string, actorUserId: string | null, details: Record<string, unknown> = {}) {
    db.prepare(`
      INSERT INTO assistant_draft_events (id, draft_id, event_type, actor_user_id, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), draftId, eventType, actorUserId, JSON.stringify(details), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, payload: Record<string, unknown>) {
    try {
      this.runtimeEventService.emitEvent({
        type,
        payload,
        sourceModule: 'assistant',
        severity: 'info'
      });
    } catch {
      // keep draft persistence independent of runtime event availability
    }
  }

  private emitFailedEvent(input: { draftId: string | null; actorUserId: string | null; details?: Record<string, unknown> }) {
    try {
      this.runtimeEventService.emitEvent({
        type: 'assistant.draft_failed',
        payload: {
          draftId: input.draftId,
          ...input.details
        },
        sourceModule: 'assistant',
        severity: 'error'
      });
    } catch {
      // silence
    }
  }

  private getLinkedPlanForDraft(draftId: string): { planId: string; estimatedImpact: Record<string, unknown>; riskLevel: string; safetyNotes: string[] } | null {
    if (!this.tableExists('assistant_plans')) return null;
    const row = db.prepare(`
      SELECT id as planId, estimated_impact_json as estimatedImpactJson,
             risk_level as riskLevel, safety_notes_json as safetyNotesJson
      FROM assistant_plans
      WHERE linked_draft_id = ?
      LIMIT 1
    `).get(draftId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      planId: String(row.planId),
      estimatedImpact: this.parseRecord(row.estimatedImpactJson),
      riskLevel: String(row.riskLevel),
      safetyNotes: this.parseStringArray(row.safetyNotesJson)
    };
  }

  private markLinkedPlanApprovalRequested(planId: string, approvalRequestId: string) {
    if (!this.tableExists('assistant_plans') || !this.tableExists('assistant_plan_events')) return;
    db.prepare(`
      UPDATE assistant_plans
      SET status = 'approval_requested'
      WHERE id = ? AND status IN ('planned', 'draft_created')
    `).run(planId);
    db.prepare(`
      INSERT INTO assistant_plan_events (id, plan_id, event_type, details_json, created_at)
      VALUES (?, ?, 'approval_requested', ?, ?)
    `).run(crypto.randomUUID(), planId, JSON.stringify({ approvalRequestId }), new Date().toISOString());
  }

  private tableExists(tableName: string) {
    try {
      const row = db.prepare(`SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name = ? LIMIT 1`).get(tableName) as { name?: string } | undefined;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private stringFromPayload(payload: Record<string, unknown>, key: string): string | null {
    const value = payload[key];
    return typeof value === 'string' && value.trim() ? value : null;
  }

  private recordFromPayload(payload: Record<string, unknown>, key: string): Record<string, unknown> | null {
    const value = payload[key];
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  }

  private arrayFromPayload(payload: Record<string, unknown>, key: string): string[] | null {
    const value = payload[key];
    return Array.isArray(value) ? value.map((item) => String(item)) : null;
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

  expireOldDrafts() {
    const now = new Date().toISOString();
    const rows = db.prepare(`
      SELECT id, draft_type as draftType FROM assistant_drafts
      WHERE status = 'draft' AND expires_at IS NOT NULL AND expires_at <= ?
    `).all(now) as Array<{ id: string; draftType: string }>;

    if (!rows.length) return { expired: 0 };

    for (const row of rows) {
      db.prepare(`
        UPDATE assistant_drafts
        SET status = 'expired', updated_at = ?
        WHERE id = ?
      `).run(now, row.id);

      this.recordDraftEvent(row.id, 'expired', null, { draftType: row.draftType });
      this.emitRuntimeEvent('assistant.draft_expired', {
        draftId: row.id,
        draftType: row.draftType
      });
    }

    return { expired: rows.length };
  }

  getDraftsByChat(chatId: string, limit = 5, status?: AssistantDraftStatus | null): AssistantDraftRecord[] {
    const whereClauses = ['chat_id = ?'];
    const params: Array<string | number> = [chatId];

    if (status) {
      whereClauses.push('status = ?');
      params.push(status);
    }

    const where = whereClauses.join(' AND ');
    const rows = db.prepare(`
      SELECT id, session_id as sessionId, chat_id as chatId, user_id as userId, source_command as sourceCommand, channel, draft_type as draftType,
             module, title, summary, payload_json as payloadJson,
             risk_level as riskLevel, approval_required as approvalRequired,
             approval_request_id as approvalRequestId, status,
             created_by as createdBy, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM assistant_drafts
      WHERE ${where}
      ORDER BY created_at DESC
      LIMIT ?
    `).all(...params, limit) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapDraftRow(row));
  }

  findDraftByIdPrefix(prefix: string): AssistantDraftRecord | null {
    const rows = db.prepare(`
      SELECT id, session_id as sessionId, chat_id as chatId, user_id as userId, source_command as sourceCommand, channel, draft_type as draftType,
             module, title, summary, payload_json as payloadJson,
             risk_level as riskLevel, approval_required as approvalRequired,
             approval_request_id as approvalRequestId, status,
             created_by as createdBy, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM assistant_drafts
      WHERE id LIKE ? LIMIT 2
    `).all(`${prefix}%`) as Array<Record<string, unknown>>;

    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Draft ID prefix is ambiguous');
    return this.mapDraftRow(rows[0]);
  }

  getLastDraftForChat(chatId: string, status = 'draft'): AssistantDraftRecord | null {
    const row = db.prepare(`
      SELECT id, session_id as sessionId, chat_id as chatId, user_id as userId, source_command as sourceCommand, channel, draft_type as draftType,
             module, title, summary, payload_json as payloadJson,
             risk_level as riskLevel, approval_required as approvalRequired,
             approval_request_id as approvalRequestId, status,
             created_by as createdBy, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM assistant_drafts
      WHERE chat_id = ? AND status = ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(chatId, status) as Record<string, unknown> | undefined;

    return row ? this.mapDraftRow(row) : null;
  }

  getLastApprovableDraftForChat(chatId: string): AssistantDraftRecord | null {
    const row = db.prepare(`
      SELECT id, session_id as sessionId, chat_id as chatId, user_id as userId, source_command as sourceCommand, channel, draft_type as draftType,
             module, title, summary, payload_json as payloadJson,
             risk_level as riskLevel, approval_required as approvalRequired,
             approval_request_id as approvalRequestId, status,
             created_by as createdBy, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM assistant_drafts
      WHERE chat_id = ? AND status = 'draft' AND approval_required = 1
      ORDER BY created_at DESC
      LIMIT 1
    `).get(chatId) as Record<string, unknown> | undefined;

    return row ? this.mapDraftRow(row) : null;
  }

  approveLastDraftForChat(chatId: string, actorUserId?: string | null) {
    const draft = this.getLastApprovableDraftForChat(chatId);
    if (!draft) {
      throw new Error(`No approvable draft found for chat: ${chatId}`);
    }
    const approvalRequest = this.createApprovalRequestFromDraft(draft.id, actorUserId ?? null);
    return { draft: this.getDraft(draft.id), approvalRequest };
  }
}
