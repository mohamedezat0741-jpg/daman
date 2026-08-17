import crypto from 'node:crypto';
import { db } from '../../db/database.js';
import { AuditService } from '../audit.service.js';
import { RuntimeEventService } from './runtime-event.service.js';

function cleanText(value: unknown) {
  const cleaned = String(value ?? '').trim();
  return cleaned || null;
}

function requiredText(value: unknown, message: string) {
  const cleaned = cleanText(value);
  if (!cleaned) throw new Error(message);
  return cleaned;
}

export class RuntimeConfidenceService {
  constructor(
    private readonly auditService: AuditService,
    private readonly eventService?: RuntimeEventService
  ) {}

  clampConfidence(value: number) {
    const normalized = Number.isFinite(value) ? value : 0;
    return Math.max(0, Math.min(1, normalized));
  }

  applyDelta(current: number, delta: number) {
    return this.clampConfidence(Number(current ?? 0) + Number(delta ?? 0));
  }

  classifyConfidence(value: number) {
    const confidence = this.clampConfidence(Number(value ?? 0));
    if (confidence >= 0.75) return 'high';
    if (confidence >= 0.35) return 'medium';
    return 'low';
  }

  classifyDelta(delta: number) {
    const value = Number(delta ?? 0);
    if (value > 0.01) return 'positive';
    if (value < -0.01) return 'negative';
    return 'neutral';
  }

  recordConfidenceEvent(input: {
    sourceProductId: string;
    targetProductId: string;
    eventType: string;
    delta: number;
    reason?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    actorUserId?: string | null;
  }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const sourceProductId = requiredText(input.sourceProductId, 'sourceProductId required');
    const targetProductId = requiredText(input.targetProductId, 'targetProductId required');
    const eventType = requiredText(input.eventType, 'eventType required');
    const delta = Number(input.delta ?? 0);

    db.prepare(`
      INSERT INTO compatibility_confidence_events (
        id, source_product_id, target_product_id, event_type, delta, reason, reference_type, reference_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      sourceProductId,
      targetProductId,
      eventType,
      delta,
      cleanText(input.reason),
      cleanText(input.referenceType),
      cleanText(input.referenceId),
      now
    );

    this.auditService.record({
      actorUserId: input.actorUserId ?? 'system',
      actionType: 'compatibility.confidence_event',
      moduleKey: 'compatibility',
      entityType: 'compatibility_confidence_event',
      entityId: id,
      before: null,
      after: {
        sourceProductId,
        targetProductId,
        eventType,
        delta,
        reason: input.reason,
        referenceType: input.referenceType,
        referenceId: input.referenceId
      },
      createdAt: now
    });

    const result = this.recalculateEdgeConfidence(sourceProductId, targetProductId);
    try {
      if (this.eventService && result) {
        this.eventService.emitEvent({
          type: 'compatibility.confidence_recalculated',
          payload: { ...result, confidenceClass: this.classifyConfidence(result.confidence), deltaClass: this.classifyDelta(delta) },
          actorUserId: input.actorUserId ?? 'system'
        });
      }
    } catch {
      // swallow, the core confidence event should not fail because of optional event emission
    }

    return { id, newConfidence: result?.confidence ?? null, confidenceClass: result ? this.classifyConfidence(result.confidence) : null };
  }

  recalculateEdgeConfidence(sourceProductId: string, targetProductId: string) {
    const src = requiredText(sourceProductId, 'sourceProductId required');
    const tgt = requiredText(targetProductId, 'targetProductId required');
    const baseRows = db.prepare(`SELECT confidence FROM product_graph_edges WHERE source_product_id = ? AND target_product_id = ?`).all(src, tgt) as Array<{ confidence: number }>;
    if (!baseRows.length) return null;

    const base = baseRows.reduce((sum, row) => sum + Number(row.confidence ?? 0), 0) / baseRows.length;
    const events = db.prepare(`SELECT delta FROM compatibility_confidence_events WHERE source_product_id = ? AND target_product_id = ?`).all(src, tgt) as Array<{ delta: number }>;
    const deltaSum = events.reduce((sum, row) => sum + Number(row.delta ?? 0), 0);
    let next = this.applyDelta(base, deltaSum);
    const incompatibleExists = Boolean(
      db.prepare(`SELECT 1 FROM product_graph_edges WHERE source_product_id = ? AND target_product_id = ? AND edge_type = 'incompatible_with' LIMIT 1`).get(src, tgt)
    );
    if (incompatibleExists) next = Math.min(next, 0.5);

    db.prepare(`UPDATE product_graph_edges SET confidence = ?, updated_at = ? WHERE source_product_id = ? AND target_product_id = ?`).run(next, new Date().toISOString(), src, tgt);
    const auditAt = new Date().toISOString();
    this.auditService.record({
      actorUserId: 'system',
      actionType: 'compatibility.recalculate_confidence',
      moduleKey: 'compatibility',
      entityType: 'product_graph_edge',
      entityId: `${src}:${tgt}`,
      before: base,
      after: next,
      createdAt: auditAt
    });

    return { sourceProductId: src, targetProductId: tgt, confidence: next };
  }

  getConfidenceHistory(sourceProductId: string, targetProductId: string) {
    const src = requiredText(sourceProductId, 'sourceProductId required');
    const tgt = requiredText(targetProductId, 'targetProductId required');
    const rows = db.prepare(`
      SELECT
        id,
        source_product_id as sourceProductId,
        target_product_id as targetProductId,
        event_type as eventType,
        delta,
        reason,
        reference_type as referenceType,
        reference_id as referenceId,
        created_at as createdAt
      FROM compatibility_confidence_events
      WHERE source_product_id = ? AND target_product_id = ?
      ORDER BY created_at DESC
      LIMIT 200
    `).all(src, tgt) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: String(row.id),
      sourceProductId: String(row.sourceProductId),
      targetProductId: String(row.targetProductId),
      eventType: String(row.eventType),
      delta: Number(row.delta ?? 0),
      reason: row.reason === null ? null : String(row.reason),
      referenceType: row.referenceType === null ? null : String(row.referenceType),
      referenceId: row.referenceId === null ? null : String(row.referenceId),
      createdAt: String(row.createdAt)
    }));
  }
}
