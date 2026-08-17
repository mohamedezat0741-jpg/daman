import crypto from 'node:crypto';
import { db } from '../db/database.js';
import { assertAccountingMapEntry } from './financial-posting-rules.js';
import { createCorrelationContext } from './correlation-context.js';

type GuardViolationInput = {
  scope: string;
  entityType?: string | null;
  entityId?: string | null;
  refType?: string | null;
  correlationId?: string | null;
  message: string;
  metadata?: unknown;
  createdAt?: string;
  createdBy?: string | null;
};

type GuardContextInput = {
  scope: string;
  origin: string;
  entityType: string;
  entityId: string;
  refType: string;
  metadata?: Record<string, unknown> | null;
  correlationId?: string | null;
  createdAt: string;
  createdBy: string;
  requireAccountingMap?: boolean;
};

function safeStringify(value: unknown) {
  try {
    return value === undefined ? null : JSON.stringify(value);
  } catch {
    return JSON.stringify({ serializationError: true });
  }
}

export function logFinancialIntegrityViolation(input: GuardViolationInput) {
  const createdAt = input.createdAt ?? new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO financial_integrity_violations (
        id, scope, entity_type, entity_id, ref_type, correlation_id,
        message, metadata_json, created_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.scope,
      input.entityType ?? null,
      input.entityId ?? null,
      input.refType ?? null,
      input.correlationId ?? null,
      input.message,
      safeStringify(input.metadata),
      createdAt,
      input.createdBy ?? null
    );
  } catch {
    // do not block the main workflow if the violation logger itself fails
  }
}

export function prepareFinancialIntegrityContext(input: GuardContextInput) {
  const entityType = String(input.entityType ?? '').trim();
  const entityId = String(input.entityId ?? '').trim();
  const refType = String(input.refType ?? '').trim();
  const createdBy = String(input.createdBy ?? '').trim();
  const metadata = { ...(input.metadata ?? {}) };

  if (!entityType || !entityId || !refType || !createdBy) {
    const message = 'بيانات السلامة المالية ناقصة قبل تسجيل الحركة';
    logFinancialIntegrityViolation({
      scope: input.scope,
      entityType,
      entityId,
      refType,
      correlationId: typeof metadata.correlationId === 'string' ? metadata.correlationId : input.correlationId ?? null,
      message,
      metadata,
      createdAt: input.createdAt,
      createdBy
    });
    throw new Error(message);
  }

  const providedCorrelationId = String(metadata.correlationId ?? input.correlationId ?? '').trim() || null;
  const correlation = createCorrelationContext(input.origin, providedCorrelationId);

  try {
    if (input.requireAccountingMap !== false) {
      assertAccountingMapEntry(entityType, refType);
    }
  } catch (error) {
    const message = String((error as Error).message ?? 'accounting map violation');
    logFinancialIntegrityViolation({
      scope: input.scope,
      entityType,
      entityId,
      refType,
      correlationId: correlation.correlationId,
      message,
      metadata,
      createdAt: input.createdAt,
      createdBy
    });
    throw error;
  }

  return {
    correlationId: correlation.correlationId,
    metadata: {
      ...metadata,
      correlationId: correlation.correlationId,
      correlationOrigin: correlation.origin,
      integrityScope: input.scope
    }
  };
}

export function assertLedgerWriteRecorded(input: {
  scope: string;
  entityType: string;
  entityId: string;
  refType: string;
  correlationId?: string | null;
  metadata?: unknown;
  createdAt: string;
  createdBy: string;
  changes?: number;
}) {
  if ((input.changes ?? 0) > 0) return true;
  const message = 'فشل تسجيل القيد المالي داخل ledger';
  logFinancialIntegrityViolation({
    scope: input.scope,
    entityType: input.entityType,
    entityId: input.entityId,
    refType: input.refType,
    correlationId: input.correlationId ?? null,
    message,
    metadata: input.metadata,
    createdAt: input.createdAt,
    createdBy: input.createdBy
  });
  throw new Error(message);
}
