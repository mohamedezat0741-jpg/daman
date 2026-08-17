import { AuditRepository } from '../repositories/audit.repository.js';
import { db } from '../db/database.js';
import { normalizeAuditActionType, normalizeAuditModuleKey } from '../../shared/audit/audit-normalization.js';
import { isSystemActor } from './runtime-actor.service.js';

const SYSTEM_AUDIT_FALLBACK_USER_ID = 'user-admin';

export class AuditService {
  private readonly userExistenceCache = new Map<string, boolean>();

  constructor(private readonly auditRepo = new AuditRepository()) {}

  private doesUserExist(userId: string) {
    const normalized = String(userId ?? '').trim();
    if (!normalized) return false;
    const cached = this.userExistenceCache.get(normalized);
    if (typeof cached === 'boolean') return cached;
    const row = db.prepare(`SELECT id FROM users WHERE id = ? LIMIT 1`).get(normalized) as { id: string } | undefined;
    const exists = Boolean(row?.id);
    this.userExistenceCache.set(normalized, exists);
    return exists;
  }

  private isSystemActor(actorUserId: string) {
    return isSystemActor(actorUserId);
  }

  private resolveActorUserId(actorUserId: string) {
    const normalized = String(actorUserId ?? '').trim();
    if (!normalized) {
      throw new Error('Audit actor user id is required');
    }
    if (this.doesUserExist(normalized)) {
      return normalized;
    }
    if (!this.isSystemActor(normalized)) {
      throw new Error(`Audit actor user "${normalized}" does not exist`);
    }
    if (this.doesUserExist(SYSTEM_AUDIT_FALLBACK_USER_ID)) {
      console.warn(
        `[audit] remapped system actor "${normalized}" to "${SYSTEM_AUDIT_FALLBACK_USER_ID}" for startup/maintenance audit logging.`
      );
      return SYSTEM_AUDIT_FALLBACK_USER_ID;
    }
    console.warn(
      `[audit] skipped system audit log because actor "${normalized}" does not exist and fallback "${SYSTEM_AUDIT_FALLBACK_USER_ID}" is unavailable.`
    );
    return null;
  }

  record(input: {
    actorUserId: string;
    actionType: string;
    moduleKey: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
    metadata?: Record<string, unknown>;
    correlationId?: string;
    createdAt: string;
  }) {
    const actionType = normalizeAuditActionType(input.actionType);
    const moduleKey = normalizeAuditModuleKey(input.moduleKey);
    const actorUserId = this.resolveActorUserId(input.actorUserId);
    if (!actorUserId) return;
    this.auditRepo.log({
      actorUserId,
      actionType,
      moduleKey,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeJson: input.before ? JSON.stringify(input.before) : undefined,
      afterJson: input.after ? JSON.stringify(input.after) : undefined,
      metadataJson: input.metadata ? JSON.stringify(input.metadata) : undefined,
      correlationId: input.correlationId,
      createdAt: input.createdAt
    });
  }
}
