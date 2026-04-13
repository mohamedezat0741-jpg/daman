import { AuditRepository } from '../repositories/audit.repository.js';

export class AuditService {
  constructor(private readonly auditRepo = new AuditRepository()) {}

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
    this.auditRepo.log({
      actorUserId: input.actorUserId,
      actionType: input.actionType,
      moduleKey: input.moduleKey,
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
