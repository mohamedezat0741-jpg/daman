import crypto from 'node:crypto';
import { db, withTransaction } from '../../db/database.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { AssistantApprovalMappingService, type ApprovalExecutionMappingRecord } from './assistant-approval-mapping.service.js';

export type ManualExecutionHandoffStatus = 'prepared' | 'opened' | 'completed_manually' | 'cancelled' | 'expired';

export interface ManualExecutionHandoffRecord {
  id: string;
  mappingId: string;
  approvalRequestId: string;
  draftId: string | null;
  planId: string | null;
  handoffType: string;
  targetModule: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ManualExecutionHandoffStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
}

export interface ManualExecutionHandoffEventRecord {
  id: string;
  handoffId: string;
  eventType: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface ManualExecutionHandoffDetails {
  handoff: ManualExecutionHandoffRecord;
  events: ManualExecutionHandoffEventRecord[];
}

export interface ManualExecutionHandoffFilters {
  status?: ManualExecutionHandoffStatus | null;
  targetModule?: string | null;
  mappingId?: string | null;
  draftId?: string | null;
  approvalRequestId?: string | null;
  limit?: number;
  offset?: number;
}

type HandoffRule = {
  handoffType: string;
  targetModule: string;
  title: string;
};

const HANDOFF_RULES: Record<string, HandoffRule> = {
  'purchase.order.prepare': {
    handoffType: 'purchase_order_review',
    targetModule: 'purchases',
    title: 'مراجعة طلب شراء يدوي'
  },
  'marketing.campaign.prepare': {
    handoffType: 'marketing_campaign_review',
    targetModule: 'marketing',
    title: 'مراجعة حملة تسويقية يدويا'
  },
  'inventory.transfer.prepare': {
    handoffType: 'inventory_transfer_review',
    targetModule: 'inventory',
    title: 'مراجعة تحويل مخزون يدوي'
  },
  'products.price_change.prepare': {
    handoffType: 'product_price_review',
    targetModule: 'products',
    title: 'مراجعة تعديل سعر يدوي'
  },
  'followup.task.prepare': {
    handoffType: 'followup_task_review',
    targetModule: 'followup',
    title: 'مراجعة مهمة متابعة يدوية'
  }
};

export class ManualExecutionHandoffService {
  constructor(
    private readonly approvalMappingService: AssistantApprovalMappingService,
    private readonly runtimeEventService: RuntimeEventService
  ) {}

  createHandoffFromMapping(mappingId: string): ManualExecutionHandoffRecord {
    try {
      const mapping = this.approvalMappingService.getMapping(mappingId);
      if (!mapping) {
        throw new Error(`Mapping not found: ${mappingId}`);
      }
      if (mapping.executionMode !== 'manual_required') {
        throw new Error(`Mapping is not manual_required: ${mappingId}`);
      }
      if (!mapping.actionType) {
        throw new Error(`Mapping actionType is missing: ${mappingId}`);
      }
      const rule = HANDOFF_RULES[mapping.actionType];
      if (!rule) {
        throw new Error(`No manual handoff rule for actionType: ${mapping.actionType}`);
      }

      const existing = this.getHandoffByMappingId(mapping.id);
      if (existing) return existing;

      return withTransaction(() => {
        const currentMapping = mapping.status === 'ready_for_manual_review'
          ? mapping
          : this.approvalMappingService.markManualReviewReady(mapping.id) ?? mapping;
        const approval = this.getApprovalRequest(currentMapping.approvalRequestId);
        const draft = currentMapping.draftId ? this.getDraftRow(currentMapping.draftId) : null;
        const plan = currentMapping.planId ? this.getPlanRow(currentMapping.planId) : this.getPlanByDraftId(currentMapping.draftId);
        const now = new Date().toISOString();
        const handoffId = crypto.randomUUID();
        const summary = this.resolveSummary(rule, approval, draft);
        const payload = this.buildSafePayload(currentMapping, approval, draft, plan);
        const planId = currentMapping.planId ?? (plan?.id ? String(plan.id) : null);

        db.prepare(`
          INSERT INTO manual_execution_handoffs (
            id, mapping_id, approval_request_id, draft_id, plan_id,
            handoff_type, target_module, title, summary, payload_json,
            status, created_at, updated_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'prepared', ?, ?, NULL)
        `).run(
          handoffId,
          currentMapping.id,
          currentMapping.approvalRequestId,
          currentMapping.draftId,
          planId,
          rule.handoffType,
          rule.targetModule,
          rule.title,
          summary,
          JSON.stringify(payload),
          now,
          now
        );

        this.recordHandoffEvent(handoffId, 'created', {
          mappingId: currentMapping.id,
          actionType: currentMapping.actionType,
          executionMode: currentMapping.executionMode
        });
        this.emitRuntimeEvent('manual_handoff.created', {
          handoffId,
          mappingId: currentMapping.id,
          approvalRequestId: currentMapping.approvalRequestId,
          handoffType: rule.handoffType,
          targetModule: rule.targetModule
        });

        const created = this.getHandoff(handoffId);
        if (!created) {
          throw new Error(`Manual handoff could not be loaded after creation: ${handoffId}`);
        }
        return created;
      });
    } catch (error) {
      this.emitRuntimeEvent('manual_handoff.failed', {
        mappingId,
        error: sanitizeError(error)
      }, 'warning');
      throw error;
    }
  }

  getHandoff(id: string): ManualExecutionHandoffRecord | null {
    const row = db.prepare(`
      SELECT id, mapping_id as mappingId, approval_request_id as approvalRequestId,
             draft_id as draftId, plan_id as planId, handoff_type as handoffType,
             target_module as targetModule, title, summary, payload_json as payloadJson,
             status, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM manual_execution_handoffs
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapHandoffRow(row) : null;
  }

  getHandoffDetails(id: string): ManualExecutionHandoffDetails | null {
    const handoff = this.getHandoff(id);
    if (!handoff) return null;
    this.recordHandoffEvent(handoff.id, 'viewed', {});
    this.emitRuntimeEvent('manual_handoff.viewed', {
      handoffId: handoff.id,
      mappingId: handoff.mappingId,
      targetModule: handoff.targetModule,
      status: handoff.status
    });
    return {
      handoff,
      events: this.listHandoffEvents(handoff.id)
    };
  }

  listHandoffs(filters: ManualExecutionHandoffFilters = {}): ManualExecutionHandoffRecord[] {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filters.status) {
      clauses.push('status = ?');
      params.push(filters.status);
    }
    if (filters.targetModule) {
      clauses.push('target_module = ?');
      params.push(filters.targetModule);
    }
    if (filters.mappingId) {
      clauses.push('mapping_id = ?');
      params.push(filters.mappingId);
    }
    if (filters.draftId) {
      clauses.push('draft_id = ?');
      params.push(filters.draftId);
    }
    if (filters.approvalRequestId) {
      clauses.push('approval_request_id = ?');
      params.push(filters.approvalRequestId);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Number.isFinite(Number(filters.limit)) ? Math.max(1, Math.trunc(Number(filters.limit))) : 20;
    const offset = Number.isFinite(Number(filters.offset)) ? Math.max(0, Math.trunc(Number(filters.offset))) : 0;
    const rows = db.prepare(`
      SELECT id, mapping_id as mappingId, approval_request_id as approvalRequestId,
             draft_id as draftId, plan_id as planId, handoff_type as handoffType,
             target_module as targetModule, title, summary, payload_json as payloadJson,
             status, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM manual_execution_handoffs
      ${where}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, limit, offset) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapHandoffRow(row));
  }

  markOpened(id: string): ManualExecutionHandoffRecord {
    const handoff = this.requireHandoff(id);
    if (handoff.status !== 'prepared' && handoff.status !== 'opened') {
      throw new Error(`Cannot open handoff in status ${handoff.status}`);
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE manual_execution_handoffs
      SET status = 'opened', updated_at = ?
      WHERE id = ?
    `).run(now, handoff.id);
    this.recordHandoffEvent(handoff.id, 'opened', { previousStatus: handoff.status });
    this.emitRuntimeEvent('manual_handoff.opened', {
      handoffId: handoff.id,
      mappingId: handoff.mappingId,
      targetModule: handoff.targetModule
    });
    return this.requireHandoff(handoff.id);
  }

  markCompletedManually(id: string): ManualExecutionHandoffRecord {
    const handoff = this.requireHandoff(id);
    if (handoff.status === 'cancelled' || handoff.status === 'expired') {
      throw new Error(`Cannot complete handoff in status ${handoff.status}`);
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE manual_execution_handoffs
      SET status = 'completed_manually', updated_at = ?
      WHERE id = ?
    `).run(now, handoff.id);
    this.recordHandoffEvent(handoff.id, 'completed_manually', { previousStatus: handoff.status });
    this.emitRuntimeEvent('manual_handoff.completed_manually', {
      handoffId: handoff.id,
      mappingId: handoff.mappingId,
      targetModule: handoff.targetModule
    });
    return this.requireHandoff(handoff.id);
  }

  cancelHandoff(id: string): ManualExecutionHandoffRecord {
    const handoff = this.requireHandoff(id);
    if (handoff.status === 'completed_manually') {
      throw new Error('Cannot cancel completed handoff');
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE manual_execution_handoffs
      SET status = 'cancelled', updated_at = ?
      WHERE id = ?
    `).run(now, handoff.id);
    this.recordHandoffEvent(handoff.id, 'cancelled', { previousStatus: handoff.status });
    this.emitRuntimeEvent('manual_handoff.cancelled', {
      handoffId: handoff.id,
      mappingId: handoff.mappingId,
      targetModule: handoff.targetModule
    });
    return this.requireHandoff(handoff.id);
  }

  listHandoffEvents(handoffId: string): ManualExecutionHandoffEventRecord[] {
    const rows = db.prepare(`
      SELECT id, handoff_id as handoffId, event_type as eventType,
             details_json as detailsJson, created_at as createdAt
      FROM manual_execution_handoff_events
      WHERE handoff_id = ?
      ORDER BY created_at ASC
    `).all(handoffId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      handoffId: String(row.handoffId),
      eventType: String(row.eventType),
      details: this.parseRecord(row.detailsJson),
      createdAt: String(row.createdAt)
    }));
  }

  findHandoffByIdPrefix(prefix: string): ManualExecutionHandoffRecord | null {
    const cleaned = String(prefix || '').trim();
    if (!cleaned) return null;
    const rows = db.prepare(`
      SELECT id, mapping_id as mappingId, approval_request_id as approvalRequestId,
             draft_id as draftId, plan_id as planId, handoff_type as handoffType,
             target_module as targetModule, title, summary, payload_json as payloadJson,
             status, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM manual_execution_handoffs
      WHERE id LIKE ?
      LIMIT 2
    `).all(`${cleaned}%`) as Array<Record<string, unknown>>;
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error('Handoff ID prefix is ambiguous');
    return this.mapHandoffRow(rows[0]);
  }

  private getHandoffByMappingId(mappingId: string): ManualExecutionHandoffRecord | null {
    const row = db.prepare(`
      SELECT id, mapping_id as mappingId, approval_request_id as approvalRequestId,
             draft_id as draftId, plan_id as planId, handoff_type as handoffType,
             target_module as targetModule, title, summary, payload_json as payloadJson,
             status, created_at as createdAt, updated_at as updatedAt, expires_at as expiresAt
      FROM manual_execution_handoffs
      WHERE mapping_id = ?
      LIMIT 1
    `).get(mappingId) as Record<string, unknown> | undefined;
    return row ? this.mapHandoffRow(row) : null;
  }

  private requireHandoff(id: string): ManualExecutionHandoffRecord {
    const handoff = this.getHandoff(id);
    if (!handoff) throw new Error(`Manual handoff not found: ${id}`);
    return handoff;
  }

  private getApprovalRequest(id: string): Record<string, unknown> | null {
    return (db.prepare(`
      SELECT id, request_type as requestType, source_module as sourceModule,
             entity_type as entityType, entity_id as entityId, payload_json as payloadJson,
             status, created_at as createdAt
      FROM approval_requests
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined) ?? null;
  }

  private getDraftRow(id: string): Record<string, unknown> | null {
    return (db.prepare(`
      SELECT id, draft_type as draftType, module, title, summary,
             payload_json as payloadJson, risk_level as riskLevel, status
      FROM assistant_drafts
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined) ?? null;
  }

  private getPlanRow(id: string): Record<string, unknown> | null {
    if (!this.tableExists('assistant_plans')) return null;
    return (db.prepare(`
      SELECT id, plan_type as planType, module, title, summary,
             estimated_impact_json as estimatedImpactJson,
             risk_level as riskLevel, safety_notes_json as safetyNotesJson,
             status
      FROM assistant_plans
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined) ?? null;
  }

  private getPlanByDraftId(draftId: string | null): Record<string, unknown> | null {
    if (!draftId || !this.tableExists('assistant_plans')) return null;
    return (db.prepare(`
      SELECT id, plan_type as planType, module, title, summary,
             estimated_impact_json as estimatedImpactJson,
             risk_level as riskLevel, safety_notes_json as safetyNotesJson,
             status
      FROM assistant_plans
      WHERE linked_draft_id = ?
      LIMIT 1
    `).get(draftId) as Record<string, unknown> | undefined) ?? null;
  }

  private resolveSummary(rule: HandoffRule, approval: Record<string, unknown> | null, draft: Record<string, unknown> | null): string {
    const draftSummary = draft?.summary ? String(draft.summary) : '';
    if (draftSummary.trim()) return draftSummary.trim();
    const approvalPayload = this.parseRecord(approval?.payloadJson);
    const approvalSummary = approvalPayload['draftSummary'];
    if (typeof approvalSummary === 'string' && approvalSummary.trim()) return approvalSummary.trim();
    return rule.title;
  }

  private buildSafePayload(
    mapping: ApprovalExecutionMappingRecord,
    approval: Record<string, unknown> | null,
    draft: Record<string, unknown> | null,
    plan: Record<string, unknown> | null
  ): Record<string, unknown> {
    const approvalPayload = this.parseRecord(approval?.payloadJson);
    const draftPayload = this.parseRecord(draft?.payloadJson);
    return {
      mode: 'manual_handoff_only',
      noBusinessExecution: true,
      mapping: {
        id: mapping.id,
        actionType: mapping.actionType,
        executionMode: mapping.executionMode,
        riskPolicy: mapping.riskPolicy,
        status: mapping.status,
        reason: mapping.reason
      },
      approval: approval ? {
        id: String(approval.id),
        requestType: String(approval.requestType),
        status: String(approval.status)
      } : null,
      draft: draft ? {
        id: String(draft.id),
        draftType: String(draft.draftType),
        module: String(draft.module),
        title: String(draft.title),
        summary: String(draft.summary),
        riskLevel: String(draft.riskLevel),
        payload: draftPayload
      } : null,
      plan: plan ? {
        id: String(plan.id),
        planType: String(plan.planType),
        summary: String(plan.summary),
        estimatedImpact: this.parseRecord(plan.estimatedImpactJson),
        riskLevel: String(plan.riskLevel),
        safetyNotes: this.parseArray(plan.safetyNotesJson)
      } : null,
      approvalPayload: {
        planId: approvalPayload['planId'] ?? null,
        estimatedImpact: approvalPayload['estimatedImpact'] ?? null,
        riskLevel: approvalPayload['riskLevel'] ?? null,
        safetyNotes: approvalPayload['safetyNotes'] ?? null
      }
    };
  }

  private mapHandoffRow(row: Record<string, unknown>): ManualExecutionHandoffRecord {
    return {
      id: String(row.id),
      mappingId: String(row.mappingId),
      approvalRequestId: String(row.approvalRequestId),
      draftId: row.draftId === null || row.draftId === undefined ? null : String(row.draftId),
      planId: row.planId === null || row.planId === undefined ? null : String(row.planId),
      handoffType: String(row.handoffType),
      targetModule: String(row.targetModule),
      title: String(row.title),
      summary: String(row.summary),
      payload: this.parseRecord(row.payloadJson),
      status: String(row.status) as ManualExecutionHandoffStatus,
      createdAt: String(row.createdAt),
      updatedAt: String(row.updatedAt),
      expiresAt: row.expiresAt === null || row.expiresAt === undefined ? null : String(row.expiresAt)
    };
  }

  private recordHandoffEvent(handoffId: string, eventType: string, details: Record<string, unknown> = {}) {
    db.prepare(`
      INSERT INTO manual_execution_handoff_events (id, handoff_id, event_type, details_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), handoffId, eventType, JSON.stringify(details), new Date().toISOString());
  }

  private emitRuntimeEvent(type: string, payload: Record<string, unknown>, severity = 'info') {
    try {
      this.runtimeEventService.emitEvent({
        type,
        payload,
        sourceModule: 'manual_handoff',
        aggregateType: 'manual_execution_handoff',
        aggregateId: typeof payload['handoffId'] === 'string' ? payload['handoffId'] : null,
        severity
      });
    } catch {
      // Keep handoff persistence independent of runtime event availability.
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

  private parseRecord(value: unknown): Record<string, unknown> {
    if (!value) return {};
    try {
      const parsed = JSON.parse(String(value));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }

  private parseArray(value: unknown): unknown[] {
    if (!value) return [];
    try {
      const parsed = JSON.parse(String(value));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

function sanitizeError(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300);
}
