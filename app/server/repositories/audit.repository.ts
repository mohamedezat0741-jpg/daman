import { BaseRepository } from './base.repository.js';

export class AuditRepository extends BaseRepository {
  log(input: {
    actorUserId: string;
    actionType: string;
    moduleKey: string;
    entityType: string;
    entityId: string;
    beforeJson?: string;
    afterJson?: string;
    metadataJson?: string;
    correlationId?: string;
    createdAt: string;
  }) {
    this.db.prepare(`
      INSERT INTO audit_logs (
        id, actor_user_id, action_type, module_key, entity_type, entity_id,
        before_json, after_json, metadata_json, correlation_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.actorUserId,
      input.actionType,
      input.moduleKey,
      input.entityType,
      input.entityId,
      input.beforeJson ?? null,
      input.afterJson ?? null,
      input.metadataJson ?? null,
      input.correlationId ?? null,
      input.createdAt
    );
  }
}
