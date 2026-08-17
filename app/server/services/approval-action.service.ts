import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { RuntimeEventService } from './runtime/runtime-event.service.js';
import { ApprovalActionRegistry } from './approval-action-registry.js';
import { ApprovalService } from './approval.service.js';

export type ApprovalActionExecutionStatus = 'success' | 'failed';

export interface ApprovalActionExecutionRecord {
  id: string;
  approvalRequestId: string;
  actionType: string;
  actionLabel: string | null;
  executedBy: string;
  payloadJson: string | null;
  status: ApprovalActionExecutionStatus;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string;
}

function tableExists(tableName: string) {
  const row = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

export class ApprovalActionService {
  constructor(
    private readonly approvalService: ApprovalService,
    private readonly auditService: AuditService,
    private readonly runtimeEventService: RuntimeEventService
  ) {}

  executeApprovedAction(requestId: string, actorUserId: string, note?: string) {
    const request = this.approvalService.getRequest(requestId);
    if (!request) {
      throw new Error(`Approval request not found: ${requestId}`);
    }
    if (request.status !== 'approved') {
      throw new Error('Approval action cannot be executed until the request is approved.');
    }
    const action = ApprovalActionRegistry.getAction(request.requestType);
    if (!action) {
      throw new Error(`Unsupported approval action type: ${request.requestType}`);
    }
    const existingSuccess = db.prepare(`
      SELECT COUNT(1) as c
      FROM approval_action_executions
      WHERE approval_request_id = ? AND status = 'success'
    `).get(requestId) as { c?: number } | undefined;
    if (Number(existingSuccess?.c ?? 0) > 0) {
      throw new Error('Approval action has already been executed successfully.');
    }

    const executionId = crypto.randomUUID();
    const now = new Date().toISOString();
    const payloadJson = request.payload ? JSON.stringify(request.payload) : null;
    const actionLabel = action.label;

    try {
      db.prepare(`
        INSERT INTO approval_action_executions (
          id, approval_request_id, action_type, action_label,
          executed_by, payload_json, status, error_message, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'success', NULL, ?, ?)
      `).run(executionId, requestId, request.requestType, actionLabel, actorUserId, payloadJson, now, now);

      this.runtimeEventService.emitEvent({
        type: 'approval.action.executed',
        payload: {
          requestId,
          actionType: request.requestType,
          actionLabel,
          entityType: request.entityType,
          entityId: request.entityId,
          executedBy: actorUserId,
          note: note ?? null
        },
        actorUserId,
        sourceModule: 'approval',
        severity: 'info'
      });

      this.auditService.record({
        actorUserId,
        actionType: 'approval.action.executed',
        moduleKey: 'approval',
        entityType: 'approval_request',
        entityId: requestId,
        metadata: {
          actionType: request.requestType,
          actionLabel,
          executedBy: actorUserId,
          note: note ?? null
        },
        createdAt: now
      });

      return {
        executionId,
        approvalRequestId: requestId,
        actionType: request.requestType,
        actionLabel,
        status: 'success' as const,
        executedBy: actorUserId,
        executedAt: now
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      db.prepare(`
        INSERT INTO approval_action_executions (
          id, approval_request_id, action_type, action_label,
          executed_by, payload_json, status, error_message, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?)
      `).run(executionId, requestId, request.requestType, actionLabel, actorUserId, payloadJson, errorMessage, now, now);

      this.runtimeEventService.emitEvent({
        type: 'approval.action.failed',
        payload: {
          requestId,
          actionType: request.requestType,
          actionLabel,
          entityType: request.entityType,
          entityId: request.entityId,
          executedBy: actorUserId,
          errorMessage
        },
        actorUserId,
        sourceModule: 'approval',
        severity: 'warning'
      });

      this.auditService.record({
        actorUserId,
        actionType: 'approval.action.failed',
        moduleKey: 'approval',
        entityType: 'approval_request',
        entityId: requestId,
        metadata: {
          actionType: request.requestType,
          actionLabel,
          executedBy: actorUserId,
          errorMessage,
          note: note ?? null
        },
        createdAt: now
      });

      throw new Error(`Failed to execute approved action: ${errorMessage}`);
    }
  }

  getExecutableApprovalCount() {
    if (!tableExists('approval_action_executions')) {
      return Number((db.prepare(`SELECT COUNT(1) as c FROM approval_requests WHERE status = 'approved'`).get() as { c?: number } | undefined)?.c ?? 0);
    }
    return Number((db.prepare(`
      SELECT COUNT(1) as c
      FROM approval_requests r
      WHERE r.status = 'approved'
        AND NOT EXISTS (
          SELECT 1
          FROM approval_action_executions e
          WHERE e.approval_request_id = r.id
            AND e.status = 'success'
        )
    `).get() as { c?: number } | undefined)?.c ?? 0);
  }

  getFailedExecutionCount() {
    if (!tableExists('approval_action_executions')) return 0;
    return Number((db.prepare(`SELECT COUNT(1) as c FROM approval_action_executions WHERE status = 'failed'`).get() as { c?: number } | undefined)?.c ?? 0);
  }

  listRecentFailedExecutions(limit = 20, offset = 0) {
    if (!tableExists('approval_action_executions')) return [];
    const rows = db.prepare(`
      SELECT id, approval_request_id as approvalRequestId, action_type as actionType,
             action_label as actionLabel, executed_by as executedBy,
             payload_json as payloadJson, status, error_message as errorMessage,
             created_at as createdAt, completed_at as completedAt
      FROM approval_action_executions
      WHERE status = 'failed'
      ORDER BY completed_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      approvalRequestId: String(row.approvalRequestId),
      actionType: String(row.actionType),
      actionLabel: row.actionLabel === null ? null : String(row.actionLabel),
      executedBy: String(row.executedBy),
      payload: row.payloadJson ? JSON.parse(String(row.payloadJson)) : null,
      status: String(row.status) as ApprovalActionExecutionStatus,
      errorMessage: row.errorMessage === null ? null : String(row.errorMessage),
      createdAt: String(row.createdAt),
      completedAt: String(row.completedAt)
    }));
  }
}
