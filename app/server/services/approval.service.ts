import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { AuditService } from './audit.service.js';
import { RuntimeEventService } from './runtime/runtime-event.service.js';

export type ApprovalRequestStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled';

export interface ApprovalRequestRecord {
  id: string;
  requestType: string;
  sourceModule: string;
  entityType: string;
  entityId: string;
  requestedBy: string;
  payload: Record<string, unknown> | null;
  status: ApprovalRequestStatus;
  expiresAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
}

export class ApprovalService {
  private decisionListeners: Array<(requestId: string, decision: 'approved' | 'rejected') => void> = [];

  constructor(
    private readonly auditService: AuditService,
    private readonly runtimeEventService: RuntimeEventService
  ) {}

  registerDecisionListener(fn: (requestId: string, decision: 'approved' | 'rejected') => void) {
    this.decisionListeners.push(fn);
  }

  createRequest(input: {
    requestType: string;
    sourceModule: string;
    entityType: string;
    entityId: string;
    requestedBy: string;
    payload?: Record<string, unknown>;
    expiresAt?: string | null;
  }): ApprovalRequestRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const payloadJson = input.payload ? JSON.stringify(input.payload) : null;
    db.prepare(`
      INSERT INTO approval_requests (
        id, request_type, source_module, entity_type, entity_id,
        requested_by, payload_json, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      id,
      input.requestType,
      input.sourceModule,
      input.entityType,
      input.entityId,
      input.requestedBy,
      payloadJson,
      input.expiresAt || null,
      now
    );

    this.runtimeEventService.emitEvent({
      type: 'approval.request.created',
      payload: {
        requestId: id,
        requestType: input.requestType,
        sourceModule: input.sourceModule,
        entityType: input.entityType,
        entityId: input.entityId
      },
      actorUserId: input.requestedBy,
      sourceModule: 'approval',
      severity: 'warning'
    });

    this.auditService.record({
      actorUserId: input.requestedBy,
      actionType: 'approval.request.created',
      moduleKey: 'approval',
      entityType: 'approval_request',
      entityId: id,
      metadata: {
        requestType: input.requestType,
        sourceModule: input.sourceModule,
        entityType: input.entityType,
        entityId: input.entityId
      },
      createdAt: now
    });

    const request = this.getRequest(id);
    if (!request) {
      throw new Error(`Approval request could not be loaded after creation: ${id}`);
    }
    return request;
  }

  listPending(limit = 20, offset = 0): ApprovalRequestRecord[] {
    const rows = db.prepare(`
      SELECT id, request_type as requestType, source_module as sourceModule,
             entity_type as entityType, entity_id as entityId, requested_by as requestedBy,
             payload_json as payloadJson, status, expires_at as expiresAt,
             created_at as createdAt, resolved_at as resolvedAt,
             resolved_by as resolvedBy, resolution_note as resolutionNote
      FROM approval_requests
      WHERE status = 'pending'
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(limit, offset) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      requestType: String(row.requestType),
      sourceModule: String(row.sourceModule),
      entityType: String(row.entityType),
      entityId: String(row.entityId),
      requestedBy: String(row.requestedBy),
      payload: row.payloadJson ? JSON.parse(String(row.payloadJson)) : null,
      status: String(row.status) as ApprovalRequestStatus,
      expiresAt: row.expiresAt === null ? null : String(row.expiresAt),
      createdAt: String(row.createdAt),
      resolvedAt: row.resolvedAt === null ? null : String(row.resolvedAt),
      resolvedBy: row.resolvedBy === null ? null : String(row.resolvedBy),
      resolutionNote: row.resolutionNote === null ? null : String(row.resolutionNote)
    }));
  }

  getRequest(id: string): ApprovalRequestRecord | null {
    const row = db.prepare(`
      SELECT id, request_type as requestType, source_module as sourceModule,
             entity_type as entityType, entity_id as entityId, requested_by as requestedBy,
             payload_json as payloadJson, status, expires_at as expiresAt,
             created_at as createdAt, resolved_at as resolvedAt,
             resolved_by as resolvedBy, resolution_note as resolutionNote
      FROM approval_requests
      WHERE id = ?
      LIMIT 1
    `).get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      requestType: String(row.requestType),
      sourceModule: String(row.sourceModule),
      entityType: String(row.entityType),
      entityId: String(row.entityId),
      requestedBy: String(row.requestedBy),
      payload: row.payloadJson ? JSON.parse(String(row.payloadJson)) : null,
      status: String(row.status) as ApprovalRequestStatus,
      expiresAt: row.expiresAt === null ? null : String(row.expiresAt),
      createdAt: String(row.createdAt),
      resolvedAt: row.resolvedAt === null ? null : String(row.resolvedAt),
      resolvedBy: row.resolvedBy === null ? null : String(row.resolvedBy),
      resolutionNote: row.resolutionNote === null ? null : String(row.resolutionNote)
    };
  }

  approve(requestId: string, decidedBy: string, note?: string) {
    return this.resolveRequest(requestId, 'approved', decidedBy, note);
  }

  reject(requestId: string, decidedBy: string, note?: string) {
    return this.resolveRequest(requestId, 'rejected', decidedBy, note);
  }

  expireOldRequests() {
    const now = new Date().toISOString();
    const rows = db.prepare(`
      SELECT id FROM approval_requests
      WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= ?
    `).all(now) as Array<{ id: string }>;
    const expiredIds = rows.map((row) => row.id);
    if (!expiredIds.length) return { expired: 0 };
    const nowText = new Date().toISOString();
    for (const id of expiredIds) {
      db.prepare(`
        UPDATE approval_requests
        SET status = 'expired', resolved_at = ?, resolved_by = NULL, resolution_note = 'expired'
        WHERE id = ?
      `).run(nowText, id);
    }
    return { expired: expiredIds.length };
  }

  getPendingCount() {
    return Number((db.prepare(`SELECT COUNT(1) as c FROM approval_requests WHERE status = 'pending'`).get() as { c?: number } | undefined)?.c ?? 0);
  }

  getExpiredCount() {
    return Number((db.prepare(`SELECT COUNT(1) as c FROM approval_requests WHERE status = 'expired'`).get() as { c?: number } | undefined)?.c ?? 0);
  }

  private resolveRequest(requestId: string, decision: 'approved' | 'rejected', decidedBy: string, note?: string) {
    const request = this.getRequest(requestId);
    if (!request) throw new Error(`Approval request not found: ${requestId}`);
    if (request.status !== 'pending') {
      return request;
    }
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE approval_requests
      SET status = ?, resolved_at = ?, resolved_by = ?, resolution_note = ?
      WHERE id = ?
    `).run(decision, now, decidedBy, note ?? null, requestId);
    const decisionId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO approval_decisions (id, approval_request_id, decision, decided_by, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(decisionId, requestId, decision, decidedBy, note ?? null, now);

    this.runtimeEventService.emitEvent({
      type: `approval.request.${decision}`,
      payload: { requestId, decision, note },
      actorUserId: decidedBy,
      sourceModule: 'approval',
      severity: 'info'
    });

    // notify listeners about decision (mapping service will register)
    try {
      for (const l of this.decisionListeners) {
        try { l(requestId, decision); } catch { /* silence listener errors */ }
      }
    } catch {}

    this.auditService.record({
      actorUserId: decidedBy,
      actionType: `approval.request.${decision}`,
      moduleKey: 'approval',
      entityType: 'approval_request',
      entityId: requestId,
      metadata: { decision, note },
      createdAt: now
    });

    return this.getRequest(requestId);
  }
}
