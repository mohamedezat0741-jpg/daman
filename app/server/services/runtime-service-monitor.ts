export type RuntimeServiceCriticality = 'critical' | 'optional' | 'background' | 'experimental';
export type RuntimeServiceSeverity = 'info' | 'warning' | 'error' | 'fatal';

export interface RuntimeServiceEvent {
  service: string;
  criticality: RuntimeServiceCriticality;
  severity: RuntimeServiceSeverity;
  message: string;
  recoverable: boolean;
  retryStrategy?: string | null;
  context?: Record<string, unknown>;
}

export interface RuntimeHealthItem {
  service: string;
  criticality: RuntimeServiceCriticality;
  status: 'ok' | 'warn' | 'error';
  message: string;
}

function serializeError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack ?? null
    };
  }
  return {
    name: 'UnknownError',
    message: String(error),
    stack: null
  };
}

export function logRuntimeServiceEvent(event: RuntimeServiceEvent) {
  const payload = {
    service: event.service,
    criticality: event.criticality,
    severity: event.severity,
    recoverable: event.recoverable,
    retryStrategy: event.retryStrategy ?? null,
    ...(event.context ? { context: event.context } : {})
  };
  const line = `[runtime] [${event.service}] [${event.severity.toUpperCase()}] ${event.message}`;
  if (event.severity === 'fatal' || event.severity === 'error') console.error(line, payload);
  else if (event.severity === 'warning') console.warn(line, payload);
  else console.info(line, payload);
}

export function logRuntimeServiceError(input: {
  service: string;
  criticality: RuntimeServiceCriticality;
  severity: RuntimeServiceSeverity;
  error: unknown;
  recoverable: boolean;
  retryStrategy?: string | null;
  message?: string;
  context?: Record<string, unknown>;
}) {
  const normalized = serializeError(input.error);
  logRuntimeServiceEvent({
    service: input.service,
    criticality: input.criticality,
    severity: input.severity,
    message: input.message ?? normalized.message,
    recoverable: input.recoverable,
    retryStrategy: input.retryStrategy ?? null,
    context: {
      ...input.context,
      error: normalized
    }
  });
}

export function printStartupHealthReport(items: RuntimeHealthItem[]) {
  console.info('[startup] Runtime Health Report');
  for (const item of items) {
    const marker = item.status === 'ok' ? 'OK' : item.status === 'warn' ? 'WARN' : 'ERROR';
    console.info(`[${marker}] ${item.service} (${item.criticality}) ${item.message}`);
  }
}
