import { db } from '../../db/database.js';
import { AuditService } from '../audit.service.js';
import { RuntimeEventService } from '../runtime/runtime-event.service.js';
import { ApprovalService, type ApprovalRequestRecord } from '../approval.service.js';

export type ExecutionMode = 'review_only' | 'read_only_export' | 'manual_required' | 'executable_later' | 'forbidden';

export interface ApprovalExecutionMappingRecord {
  id: string;
  approvalRequestId: string;
  draftId: string | null;
  planId: string | null;
  draftType: string | null;
  actionType: string | null;
  executionMode: ExecutionMode | null;
  riskPolicy: string | null;
  status: string;
  reason: string | null;
  resultJson: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string | null;
}

const MAPPING_REGISTRY: Record<string, { actionType: string; executionMode: ExecutionMode; riskPolicy: string; reason: string | null }> = {
  'marketing.campaign_draft': {
    actionType: 'marketing.campaign.prepare',
    executionMode: 'manual_required',
    riskPolicy: 'medium',
    reason: 'يحتاج مراجعة الرسالة والجمهور قبل الإرسال'
  },
  'purchase.order_draft': {
    actionType: 'purchase.order.prepare',
    executionMode: 'manual_required',
    riskPolicy: 'medium',
    reason: 'يحتاج مراجعة المورد والأسعار قبل إنشاء أمر شراء'
  },
  'inventory.transfer_draft': {
    actionType: 'inventory.transfer.prepare',
    executionMode: 'manual_required',
    riskPolicy: 'high',
    reason: 'النقل يؤثر على المخزون ويحتاج مراجعة'
  },
  'products.price_change_draft': {
    actionType: 'products.price_change.prepare',
    executionMode: 'manual_required',
    riskPolicy: 'high',
    reason: 'تعديل السعر يؤثر على البيع والهامش'
  },
  'developer.codex_prompt_draft': {
    actionType: 'developer.codex_prompt.export',
    executionMode: 'read_only_export',
    riskPolicy: 'low',
    reason: 'تصدير prompt فقط بدون تنفيذ كود'
  },
  'approval.request_draft': {
    actionType: 'approval.review_only',
    executionMode: 'review_only',
    riskPolicy: 'low',
    reason: null
  },
  'followup.task_draft': {
    actionType: 'followup.task.prepare',
    executionMode: 'manual_required',
    riskPolicy: 'medium',
    reason: 'مراجعة مهمة المتابعة قبل إنشائها يدويًا'
  }
};

export class AssistantApprovalMappingService {
  constructor(private readonly auditService: AuditService, private readonly runtimeEventService: RuntimeEventService, private readonly approvalService: ApprovalService) {}

  mapApprovalRequest(approvalRequestId: string): ApprovalExecutionMappingRecord | null {
    const request = this.approvalService.getRequest(approvalRequestId);
    if (!request) {
      this.recordMappingEvent(approvalRequestId, 'failed', { approvalRequestId, reason: 'approval_request_missing' });
      this.emitEvent('approval.execution_mapping_failed', { approvalRequestId, reason: 'approval_request_missing' });
      return null;
    }

    // Only map approved requests, except allow pending for review_only
    if (request.status !== 'approved' && request.status !== 'pending') {
      // Do not map rejected/cancelled
      return null;
    }

    const payload = request.payload ?? {};
    const draftId = String((payload as any).draftId ?? null) || null;
    const draftType = String((payload as any).draftType ?? null) || null;
    const planId = String((payload as any).planId ?? null) || null;

    const now = new Date().toISOString();
    const id = cryptoUUID();

    if (!draftType) {
      // unknown draft type -> forbidden
      db.prepare(`INSERT INTO approval_execution_mappings (id, approval_request_id, draft_id, plan_id, draft_type, action_type, execution_mode, risk_policy, status, reason, result_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, 'forbidden', ?, NULL, ?, NULL)
      `).run(id, approvalRequestId, draftId, planId, draftType, 'draft_type_missing', now);

      this.recordMappingEvent(id, 'forbidden', { approvalRequestId, reason: 'draft_type_missing' });
      this.emitEvent('approval.execution_forbidden', { approvalRequestId, mappingId: id });
      return this.getMapping(id)!;
    }

    const template = MAPPING_REGISTRY[draftType];
    if (!template) {
      db.prepare(`INSERT INTO approval_execution_mappings (id, approval_request_id, draft_id, plan_id, draft_type, action_type, execution_mode, risk_policy, status, reason, result_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, 'forbidden', ?, NULL, ?, NULL)
      `).run(id, approvalRequestId, draftId, planId, draftType, `unknown_draft_type:${draftType}`, now);

      this.recordMappingEvent(id, 'forbidden', { approvalRequestId, draftType, reason: `unknown_draft_type:${draftType}` });
      this.emitEvent('approval.execution_forbidden', { approvalRequestId, mappingId: id, draftType });
      return this.getMapping(id)!;
    }

    // If request is pending and executionMode isn't review_only, skip mapping
    if (request.status === 'pending' && template.executionMode !== 'review_only') {
      // Not ready to map until approved
      return null;
    }

    // risk checks: if payload has riskLevel critical, escalate to manual_required
    const riskLevel = String((payload as any).riskLevel ?? template.riskPolicy ?? 'low');
    let executionMode: ExecutionMode = template.executionMode;
    if (riskLevel === 'critical') {
      executionMode = executionMode === 'read_only_export' ? 'manual_required' : 'manual_required';
    }

    // Insert mapping row
    db.prepare(`INSERT INTO approval_execution_mappings (id, approval_request_id, draft_id, plan_id, draft_type, action_type, execution_mode, risk_policy, status, reason, result_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'mapped', ?, NULL, ?, NULL)
    `).run(id, approvalRequestId, draftId, planId, draftType, template.actionType, executionMode, template.riskPolicy, template.reason, now);

    this.recordMappingEvent(id, 'mapped', { approvalRequestId, draftType, actionType: template.actionType, executionMode });
    this.emitEvent('approval.execution_mapped', { approvalRequestId, mappingId: id, draftType, actionType: template.actionType, executionMode });
    return this.getMapping(id)!;
  }

  getMappingByApprovalRequest(approvalRequestId: string): ApprovalExecutionMappingRecord | null {
    const row = db.prepare(`SELECT * FROM approval_execution_mappings WHERE approval_request_id = ? LIMIT 1`).get(approvalRequestId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  getMapping(id: string): ApprovalExecutionMappingRecord | null {
    const row = db.prepare(`SELECT * FROM approval_execution_mappings WHERE id = ? LIMIT 1`).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listMappings(limit = 5) {
    const rows = db.prepare(`SELECT * FROM approval_execution_mappings ORDER BY created_at DESC LIMIT ?`).all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRow(r));
  }

  markManualReviewReady(mappingId: string) {
    const now = new Date().toISOString();
    db.prepare(`UPDATE approval_execution_mappings SET status = 'ready_for_manual_review', updated_at = ? WHERE id = ?`).run(now, mappingId);
    this.recordMappingEvent(mappingId, 'ready_for_manual_review', {});
    this.emitEvent('approval.execution_manual_required', { mappingId });
    return this.getMapping(mappingId);
  }

  exportReadOnlyResult(mappingId: string) {
    const mapping = this.getMapping(mappingId);
    if (!mapping) throw new Error('Mapping not found');
    if (mapping.executionMode !== 'read_only_export') throw new Error('Mapping is not read_only_export');

    // For codex prompts, return generatedPrompt from draft payload
    if (mapping.draftType === 'developer.codex_prompt_draft' && mapping.draftId) {
      const draftRow = db.prepare(`SELECT payload_json as payloadJson FROM assistant_drafts WHERE id = ? LIMIT 1`).get(mapping.draftId) as Record<string, unknown> | undefined;
      if (!draftRow) {
        db.prepare(`UPDATE approval_execution_mappings SET status = 'failed', updated_at = ? WHERE id = ?`).run(new Date().toISOString(), mappingId);
        this.recordMappingEvent(mappingId, 'failed', { reason: 'draft_not_found' });
        this.emitEvent('approval.execution_mapping_failed', { mappingId, reason: 'draft_not_found' });
        throw new Error('Draft not found');
      }
      const payload = draftRow.payloadJson ? JSON.parse(String(draftRow.payloadJson)) : {} as Record<string, unknown>;
      const generatedPrompt = payload['generatedPrompt'] ?? payload['prompt'] ?? null;
      db.prepare(`UPDATE approval_execution_mappings SET status = 'exported', result_json = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify({ exported: true }), new Date().toISOString(), mappingId);
      this.recordMappingEvent(mappingId, 'exported', { exported: true });
      this.emitEvent('approval.execution_read_only_exported', { mappingId });
      return String(generatedPrompt ?? '');
    }

    db.prepare(`UPDATE approval_execution_mappings SET status = 'failed', updated_at = ? WHERE id = ?`).run(new Date().toISOString(), mappingId);
    this.recordMappingEvent(mappingId, 'failed', { reason: 'export_not_supported' });
    throw new Error('Export not supported for this mapping');
  }

  private mapRow(row: Record<string, unknown>) {
    return {
      id: String(row.id),
      approvalRequestId: String(row.approval_request_id),
      draftId: row.draft_id === null ? null : String(row.draft_id),
      planId: row.plan_id === null ? null : String(row.plan_id),
      draftType: row.draft_type === null ? null : String(row.draft_type),
      actionType: row.action_type === null ? null : String(row.action_type),
      executionMode: row.execution_mode === null ? null : (String(row.execution_mode) as ExecutionMode),
      riskPolicy: row.risk_policy === null ? null : String(row.risk_policy),
      status: String(row.status),
      reason: row.reason === null ? null : String(row.reason),
      resultJson: row.result_json ? JSON.parse(String(row.result_json)) : null,
      createdAt: String(row.created_at),
      updatedAt: row.updated_at === null ? null : String(row.updated_at)
    };
  }

  private emitEvent(type: string, payload: Record<string, unknown>) {
    try {
      this.runtimeEventService.emitEvent({ type, payload, sourceModule: 'approval.mapping', severity: 'info' });
    } catch {
      // silence
    }
  }

  private recordMappingEvent(mappingId: string, eventType: 'mapped' | 'ready_for_manual_review' | 'exported' | 'forbidden' | 'failed', details: Record<string, unknown>) {
    try {
      db.prepare(`
        INSERT INTO approval_execution_mapping_events (id, mapping_id, event_type, details_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(cryptoUUID(), mappingId, eventType, JSON.stringify(details), new Date().toISOString());
    } catch {
      // Mapping state must not fail because event recording is unavailable.
    }
  }
}

function cryptoUUID() {
  return (Math.random().toString(16).slice(2) + Date.now().toString(16)).slice(0, 36);
}
