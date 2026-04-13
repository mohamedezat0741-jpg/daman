import crypto from 'node:crypto';

export type CorrelationContext = {
  correlationId: string;
  origin: string;
};

export function createCorrelationContext(origin: string, providedCorrelationId?: string | null): CorrelationContext {
  const normalizedOrigin = String(origin ?? '').trim() || 'unknown';
  const incoming = String(providedCorrelationId ?? '').trim();
  return {
    correlationId: incoming || `${normalizedOrigin}:${crypto.randomUUID()}`,
    origin: normalizedOrigin
  };
}

export function withCorrelationMetadata<T extends Record<string, unknown> | undefined | null>(
  metadata: T,
  context: CorrelationContext
): Record<string, unknown> {
  return {
    ...(metadata ?? {}),
    correlationId: context.correlationId,
    correlationOrigin: context.origin
  };
}
