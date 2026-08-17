import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import { AuditService } from '../audit.service.js';
import { resolveRuntimeActor } from '../runtime-actor.service.js';
import { RuntimeEventRegistry, type RuntimeEventRecord } from './runtime-event-registry.js';

function cleanText(value: unknown) {
  const cleaned = String(value ?? '').trim();
  return cleaned || null;
}

function requiredText(value: unknown, message: string) {
  const cleaned = cleanText(value);
  if (!cleaned) throw new Error(message);
  return cleaned;
}

export class RuntimeEventService {
  constructor(
    private readonly auditService: AuditService,
    private readonly registry = new RuntimeEventRegistry()
  ) {}

  emitEvent(input: {
    type: string;
    payload?: Record<string, unknown>;
    actorUserId?: string | null;
    sourceModule?: string | null;
    aggregateType?: string | null;
    aggregateId?: string | null;
    severity?: string | null;
  }) {
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const rawActorUserId = cleanText(input.actorUserId);
    const actorResolution = resolveRuntimeActor(rawActorUserId ?? '', { allowSystemFallback: true });
    const actorUserId = actorResolution.ok ? actorResolution.userId : null;
    const payloadJson = JSON.stringify(input.payload ?? {});
    const sourceModule = cleanText(input.sourceModule) ?? 'runtime';
    const aggregateType = cleanText(input.aggregateType);
    const aggregateId = cleanText(input.aggregateId);
    const severity = cleanText(input.severity) ?? 'info';

    db.prepare(`
      INSERT INTO compatibility_events (id, event_type, payload_json, actor_user_id, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, requiredText(input.type, 'event type required'), payloadJson, actorUserId, createdAt);

    db.prepare(`
      INSERT INTO runtime_events (
        id, event_type, source_module, aggregate_type, aggregate_id, severity, payload_json, processed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
    `).run(id, requiredText(input.type, 'event type required'), sourceModule, aggregateType, aggregateId, severity, payloadJson, createdAt);

    const event: RuntimeEventRecord = {
      id,
      type: input.type,
      payload: input.payload ?? {},
      actorUserId,
      createdAt
    };
    this.registry.register(event);

    this.auditService.record({
      actorUserId: rawActorUserId ?? 'system',
      actionType: `compatibility.${input.type}`,
      moduleKey: 'compatibility',
      entityType: 'compatibility_event',
      entityId: id,
      before: null,
      after: event.payload,
      createdAt
    });

    return { id, createdAt };
  }

  listEvents(input: { type?: string; limit?: number; offset?: number; sourceModule?: string; severity?: string } = {}) {
    let sql = `
      SELECT id, event_type as eventType, source_module as sourceModule, aggregate_type as aggregateType,
             aggregate_id as aggregateId, severity, payload_json as payloadJson,
             processed_at as processedAt, created_at as createdAt
      FROM runtime_events
    `;
    const params: Array<string | number> = [];
    const clauses: string[] = [];
    if (input.type) {
      clauses.push('event_type = ?');
      params.push(input.type);
    }
    if (input.sourceModule) {
      clauses.push('source_module = ?');
      params.push(input.sourceModule);
    }
    if (input.severity) {
      clauses.push('severity = ?');
      params.push(input.severity);
    }
    if (clauses.length) sql += ` WHERE ${clauses.join(' AND ')}`;
    sql += ` ORDER BY created_at DESC LIMIT ?`;
    params.push(Number(input.limit ?? 100));

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      eventType: String(row.eventType),
      sourceModule: row.sourceModule === null ? null : String(row.sourceModule),
      aggregateType: row.aggregateType === null ? null : String(row.aggregateType),
      aggregateId: row.aggregateId === null ? null : String(row.aggregateId),
      severity: String(row.severity ?? 'info'),
      payload: row.payloadJson ? JSON.parse(String(row.payloadJson)) : {},
      processedAt: row.processedAt === null ? null : String(row.processedAt),
      createdAt: String(row.createdAt)
    }));
  }

  markProcessed(eventId: string) {
    const id = cleanText(eventId) ?? '';
    if (!id) throw new Error('event id required');
    db.prepare(`UPDATE runtime_events SET processed_at = ? WHERE id = ?`).run(new Date().toISOString(), id);
    return { id, processedAt: new Date().toISOString() };
  }

  getEventStats() {
    const total = Number((db.prepare(`SELECT COUNT(*) as value FROM runtime_events`).get() as { value?: number } | undefined)?.value ?? 0);
    const unprocessed = Number((db.prepare(`SELECT COUNT(*) as value FROM runtime_events WHERE processed_at IS NULL`).get() as { value?: number } | undefined)?.value ?? 0);
    const bySeverity = db.prepare(`SELECT severity, COUNT(*) as total FROM runtime_events GROUP BY severity`).all() as Array<{ severity: string; total: number }>;
    const bySourceModule = db.prepare(`SELECT source_module as sourceModule, COUNT(*) as total FROM runtime_events GROUP BY source_module`).all() as Array<{ sourceModule: string; total: number }>;
    const latestCreatedAt = (db.prepare(`SELECT MAX(created_at) as createdAt FROM runtime_events`).get() as { createdAt?: string | null } | undefined)?.createdAt ?? null;

    return {
      total,
      unprocessed,
      bySeverity: Object.fromEntries(bySeverity.map((item) => [item.severity, item.total])),
      bySourceModule: Object.fromEntries(bySourceModule.map((item) => [item.sourceModule, item.total])),
      latestCreatedAt
    };
  }

  getRecentEvents(limit = 50) {
    return this.registry.listRecent(limit);
  }
}
