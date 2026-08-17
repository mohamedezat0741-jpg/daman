// Mobile Knowledge — Knowledge Audit Trail (MKI-16A). INSERT-ONLY helper over mk_knowledge_audit_events.
// This module exposes NO update and NO delete API by design; migration-124 triggers additionally abort any
// UPDATE/DELETE at the SQL level. Every MKI-16 lifecycle event is recorded here — NEVER on the MKI-11A template
// audit table.

import crypto from 'node:crypto';
import type { SqliteHandle } from './mobile-knowledge.repository.js';

export type KnowledgeAuditEntityKind =
  | 'trusted_source' | 'acquisition_job' | 'raw_document' | 'claim' | 'conflict' | 'provenance' | 'platform';

export class MobileKnowledgeAuditTrail {
  constructor(private readonly db: SqliteHandle) {}

  record(input: {
    entityKind: KnowledgeAuditEntityKind; entityId?: string | null; eventType: string;
    actorId?: string | null; details?: unknown; correlationId?: string | null; atIso?: string;
  }): string {
    const id = crypto.randomUUID();
    this.db.prepare(
      `INSERT INTO mk_knowledge_audit_events (id, entity_kind, entity_id, event_type, actor_id, details_json, correlation_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, input.entityKind, input.entityId ?? null, String(input.eventType),
      input.actorId ?? null, input.details != null ? JSON.stringify(input.details) : null,
      input.correlationId ?? null, input.atIso ?? new Date().toISOString(),
    );
    return id;
  }

  list(input?: { entityKind?: string; entityId?: string; eventType?: string; correlationId?: string; limit?: number }): {
    ok: true; events: Array<{ id: string; entityKind: string; entityId: string | null; eventType: string; actorId: string | null; detailsJson: string | null; correlationId: string | null; createdAt: string }>;
  } {
    const limit = Math.max(1, Math.min(200, Number(input?.limit ?? 50)));
    const clauses: string[] = []; const params: unknown[] = [];
    if (input?.entityKind) { clauses.push('entity_kind = ?'); params.push(String(input.entityKind)); }
    if (input?.entityId) { clauses.push('entity_id = ?'); params.push(String(input.entityId)); }
    if (input?.eventType) { clauses.push('event_type = ?'); params.push(String(input.eventType)); }
    if (input?.correlationId) { clauses.push('correlation_id = ?'); params.push(String(input.correlationId)); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.prepare(
      `SELECT id, entity_kind AS entityKind, entity_id AS entityId, event_type AS eventType, actor_id AS actorId,
              details_json AS detailsJson, correlation_id AS correlationId, created_at AS createdAt
       FROM mk_knowledge_audit_events ${where} ORDER BY created_at DESC LIMIT ?`
    ).all(...params, limit) as never[];
    return { ok: true, events: rows };
  }
}
