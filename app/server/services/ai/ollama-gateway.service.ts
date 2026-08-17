import crypto from 'node:crypto';
import type { ZodType } from 'zod';
import { db, withTransaction } from '../../db/database.js';
import type { AiContextBuilderService, AiContextSummary } from './ai-context-builder.service.js';
import type { AiPurpose, AiSafetyService, AiSafetyStatus } from './ai-safety.service.js';

export type AiRequestStatus = 'pending' | 'completed' | 'failed' | 'blocked' | 'degraded';
export type AiModelConnectionStatus = 'online' | 'offline' | 'degraded' | 'unknown';

export interface LocalAiConfig {
  enabled: boolean;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export interface AiStatusSummary {
  provider: 'ollama';
  enabled: boolean;
  baseUrl: string;
  model: string;
  status: AiModelConnectionStatus;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  details: Record<string, unknown>;
  requestsToday: number;
  failuresToday: number;
}

export interface AiGenerateInput {
  purpose: AiPurpose | string;
  prompt: string;
  userId?: string | null;
  role?: string | null;
  model?: string | null;
  context?: Record<string, unknown> | null;
  maxResponseChars?: number;
  temperature?: number;
}

export interface AiGenerateResult {
  provider: 'ollama';
  requestId: string | null;
  purpose: string;
  model: string;
  status: AiRequestStatus;
  safetyStatus: AiSafetyStatus;
  responseText: string;
  degraded: boolean;
  durationMs: number | null;
  errorMessage: string | null;
  contextSummary: AiContextSummary | null;
}

export interface AiModelListResult {
  provider: 'ollama';
  enabled: boolean;
  baseUrl: string;
  model: string;
  status: AiModelConnectionStatus;
  models: string[];
  errorMessage: string | null;
}

const DEFAULT_CONFIG: LocalAiConfig = {
  enabled: true,
  baseUrl: 'http://127.0.0.1:11434',
  model: 'llama3.1',
  timeoutMs: 8000
};

const SETTINGS_KEY = 'ai.local_ollama';
const SAFETY_NOTE = 'Draft text only. No purchase, sale, campaign, WhatsApp, inventory, payroll, approval, shell, SQL, or file action is executed.';

// ---- MKI-16B structured extraction mode ----
// Error categories for structured calls. Retry policy: EXACTLY ONE retry, and ONLY for invalid_json /
// schema_validation. timeout / aborted / connection / non_local_base_url / blocked / unavailable never retry.
export type StructuredErrorCategory =
  | 'invalid_json' | 'schema_validation' | 'timeout' | 'aborted' | 'connection'
  | 'non_local_base_url' | 'blocked' | 'unavailable' | 'model_not_available' | 'empty_response';

export interface StructuredGenerateInput<T> {
  purpose: AiPurpose;
  model?: string | null;          // must exist in the local model list (validated here)
  systemPrompt: string;           // FIXED code-owned prompt (never from the renderer)
  userPrompt: string;             // document metadata + dictionary + content (data, not instructions)
  schema: ZodType<T>;
  // MKI-16B-R2: native structured mode. When provided, this SERVER-OWNED JSON Schema object is sent verbatim as
  // Ollama's `format` (constrained decoding) instead of the generic 'json'. It comes exclusively from a fixed
  // code-owned contract — NEVER from the renderer/IPC — and is never written to the AI log (identity fields only).
  jsonSchema?: Record<string, unknown> | null;
  schemaId?: string | null;
  schemaVersion?: string | null;
  schemaSha?: string | null;
  timeoutMs?: number;
  correlationId?: string | null;
  signal?: AbortSignal | null;    // external cancellation (merged with the timeout controller)
  userId?: string | null;
  role?: string | null;
  // descriptive sizes for the request log — raw text is NEVER written to the AI log
  inputChars: number;
}
export type StructuredGenerateResult<T> =
  | { ok: true; data: T; requestId: string | null; model: string; durationMs: number; retried: boolean }
  | { ok: false; errorCategory: StructuredErrorCategory; errorMessage: string; requestId: string | null; model: string; durationMs: number; retried: boolean };

// Structured extraction talks to the LOCAL engine only. Any non-local base URL is rejected before any request.
export function assertLocalBaseUrl(baseUrl: string): void {
  let host = '';
  try { host = new URL(baseUrl).hostname.toLowerCase(); } catch { throw new Error('non_local_base_url'); }
  const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (!LOCAL.has(host)) throw new Error('non_local_base_url');
}

export class OllamaGatewayService {
  constructor(
    private readonly safetyService: AiSafetyService,
    private readonly contextBuilderService: AiContextBuilderService
  ) {}

  async checkHealth(): Promise<AiStatusSummary> {
    const config = this.getConfig();
    const checkedAt = new Date().toISOString();

    if (!config.enabled) {
      this.recordModelStatus(config, 'degraded', null, { reason: 'local_ai_disabled' }, checkedAt);
      return this.getAiStatus({ status: 'degraded', latencyMs: null, lastCheckedAt: checkedAt, details: { reason: 'local_ai_disabled' } });
    }

    const startedAt = Date.now();
    try {
      const response = await this.fetchJson(`${config.baseUrl}/api/tags`, { method: 'GET' }, config.timeoutMs);
      const latencyMs = Date.now() - startedAt;
      if (!response.ok) {
        const details = { httpStatus: response.status, reason: 'ollama_tags_failed' };
        this.recordModelStatus(config, 'degraded', latencyMs, details, checkedAt);
        return this.getAiStatus({ status: 'degraded', latencyMs, lastCheckedAt: checkedAt, details });
      }

      const models = this.extractModelNames(response.data);
      const status: AiModelConnectionStatus = models.length === 0 || !models.includes(config.model) ? 'degraded' : 'online';
      const details = {
        models,
        selectedModelAvailable: models.includes(config.model),
        modelCount: models.length
      };
      this.recordModelStatus(config, status, latencyMs, details, checkedAt);
      return this.getAiStatus({ status, latencyMs, lastCheckedAt: checkedAt, details });
    } catch (error) {
      const details = { error: this.errorMessage(error), reason: 'ollama_unreachable' };
      this.recordModelStatus(config, 'offline', null, details, checkedAt);
      return this.getAiStatus({ status: 'offline', latencyMs: null, lastCheckedAt: checkedAt, details });
    }
  }

  async listModels(): Promise<AiModelListResult> {
    const config = this.getConfig();
    const health = await this.checkHealth();
    if (!config.enabled || health.status === 'offline') {
      return {
        provider: 'ollama',
        enabled: config.enabled,
        baseUrl: config.baseUrl,
        model: config.model,
        status: health.status,
        models: Array.isArray(health.details.models) ? health.details.models as string[] : [],
        errorMessage: String(health.details.error ?? health.details.reason ?? '')
      };
    }
    return {
      provider: 'ollama',
      enabled: config.enabled,
      baseUrl: config.baseUrl,
      model: config.model,
      status: health.status,
      models: Array.isArray(health.details.models) ? health.details.models as string[] : [],
      errorMessage: null
    };
  }

  async generateText(input: AiGenerateInput): Promise<AiGenerateResult> {
    const config = this.getConfig(input.model);
    const safety = this.safetyService.inspectPrompt({
      purpose: input.purpose,
      prompt: input.prompt,
      maxResponseChars: input.maxResponseChars
    });
    const contextSummary = this.contextBuilderService.buildContextSummary({
      purpose: String(input.purpose ?? ''),
      focus: input.context?.focus ? String(input.context.focus) : null,
      limit: 3
    });
    const requestId = this.createRequest({
      userId: input.userId ?? null,
      role: input.role ?? 'unknown',
      purpose: String(input.purpose ?? ''),
      model: config.model,
      prompt: safety.prompt || String(input.prompt ?? ''),
      contextSummary
    });

    if (!safety.allowed) {
      const responseText = `Local AI request blocked by safety policy: ${safety.blockedReason ?? 'blocked'}. ${SAFETY_NOTE}`;
      this.finishRequest(requestId, 'blocked', responseText, 'blocked', 0, safety.blockedReason);
      this.recordEvent('ai.request_blocked', requestId, { reason: safety.blockedReason, purpose: input.purpose });
      return this.result({
        requestId,
        purpose: String(input.purpose ?? ''),
        model: config.model,
        status: 'blocked',
        safetyStatus: 'blocked',
        responseText,
        degraded: true,
        durationMs: 0,
        errorMessage: safety.blockedReason,
        contextSummary
      });
    }

    if (!config.enabled) {
      const responseText = `Local AI is disabled. Status: degraded. ${SAFETY_NOTE}`;
      this.finishRequest(requestId, 'degraded', responseText, 'degraded', 0, 'local_ai_disabled');
      this.recordEvent('ai.request_degraded', requestId, { reason: 'local_ai_disabled' });
      return this.result({
        requestId,
        purpose: safety.purpose ?? String(input.purpose ?? ''),
        model: config.model,
        status: 'degraded',
        safetyStatus: 'degraded',
        responseText,
        degraded: true,
        durationMs: 0,
        errorMessage: 'local_ai_disabled',
        contextSummary
      });
    }

    const health = await this.checkHealth();
    if (health.status !== 'online') {
      const responseText = `Local AI unavailable. Status: ${health.status}. ${SAFETY_NOTE}`;
      this.finishRequest(requestId, 'degraded', responseText, 'degraded', health.latencyMs, String(health.details.error ?? health.details.reason ?? health.status));
      this.recordEvent('ai.request_degraded', requestId, { status: health.status, details: health.details });
      return this.result({
        requestId,
        purpose: safety.purpose ?? String(input.purpose ?? ''),
        model: config.model,
        status: 'degraded',
        safetyStatus: 'degraded',
        responseText,
        degraded: true,
        durationMs: health.latencyMs,
        errorMessage: String(health.details.error ?? health.details.reason ?? health.status),
        contextSummary
      });
    }

    const startedAt = Date.now();
    try {
      const responseText = await this.callOllamaGenerate(
        config,
        this.composePrompt(safety.purpose ?? 'executive_summary_rewrite', safety.prompt, contextSummary, safety.maxResponseChars),
        input.temperature
      );
      const durationMs = Date.now() - startedAt;
      const trimmed = this.safetyService.trimResponse(responseText, safety.maxResponseChars);
      this.finishRequest(requestId, 'completed', trimmed, safety.safetyStatus, durationMs, null);
      this.recordEvent('ai.request_completed', requestId, {
        purpose: safety.purpose,
        model: config.model,
        durationMs,
        safetyStatus: safety.safetyStatus
      });
      return this.result({
        requestId,
        purpose: safety.purpose ?? String(input.purpose ?? ''),
        model: config.model,
        status: 'completed',
        safetyStatus: safety.safetyStatus,
        responseText: trimmed,
        degraded: false,
        durationMs,
        errorMessage: null,
        contextSummary
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const errorMessage = this.errorMessage(error);
      const responseText = `Local AI unavailable. Status: degraded. ${SAFETY_NOTE}`;
      this.finishRequest(requestId, 'degraded', responseText, 'degraded', durationMs, errorMessage);
      this.recordEvent('ai.request_degraded', requestId, { error: errorMessage, model: config.model });
      return this.result({
        requestId,
        purpose: safety.purpose ?? String(input.purpose ?? ''),
        model: config.model,
        status: 'degraded',
        safetyStatus: 'degraded',
        responseText,
        degraded: true,
        durationMs,
        errorMessage,
        contextSummary
      });
    }
  }

  // ---- MKI-16B: structured JSON generation for mobile-knowledge claim extraction ----
  // A separate path from generateText on purpose: its own retry policy (one retry, parse/schema failures only),
  // strict local-host validation, Zod-verified output, external abort support, and a REDACTED request log entry
  // (hash + sizes + correlationId — never the raw document text). No partial output is ever returned.
  async generateStructured<T>(input: StructuredGenerateInput<T>): Promise<StructuredGenerateResult<T>> {
    const startedAt = Date.now();
    // schema identity for the log (id/version/sha ONLY — the schema body itself is never logged)
    const schemaIdentity = input.jsonSchema
      ? { schemaId: input.schemaId ?? null, schemaVersion: input.schemaVersion ?? null, schemaSha: input.schemaSha ?? null }
      : null;
    const fail = (errorCategory: StructuredErrorCategory, errorMessage: string, requestId: string | null, model: string, retried = false): StructuredGenerateResult<T> => {
      this.finishRequest(requestId, errorCategory === 'blocked' ? 'blocked' : 'failed', `structured_error:${errorCategory}`, errorCategory === 'blocked' ? 'blocked' : 'degraded', Date.now() - startedAt, errorMessage);
      this.recordEvent('ai.structured_failed', requestId, { purpose: input.purpose, errorCategory, correlationId: input.correlationId ?? null, retried, ...(schemaIdentity ?? {}) });
      return { ok: false, errorCategory, errorMessage, requestId, model, durationMs: Date.now() - startedAt, retried };
    };

    // purpose gate (extraction purposes are explicitly allow-listed in AiSafetyService)
    const purpose = this.safetyService.normalizePurpose(input.purpose);
    if (!purpose) return fail('blocked', 'unknown_purpose', null, String(input.model ?? ''));

    const config = this.getConfig(input.model);
    // local-only engine: reject any non-local base URL before any request (no retry)
    try { assertLocalBaseUrl(config.baseUrl); } catch { return fail('non_local_base_url', `base URL host is not local: ${config.baseUrl}`, null, config.model); }
    if (!config.enabled) return fail('unavailable', 'local_ai_disabled', null, config.model);

    // availability + model policy: the requested model must exist in the LOCAL list (renderer names are untrusted)
    const health = await this.checkHealth();
    if (health.status === 'offline') return fail('unavailable', String(health.details.error ?? 'ollama_unreachable'), null, config.model);
    const models = Array.isArray(health.details.models) ? (health.details.models as string[]) : [];
    if (!models.includes(config.model)) return fail('model_not_available', `model '${config.model}' is not in the local model list`, null, config.model);

    // REDACTED request log: hash of the real prompts + descriptive preview only (no raw content, no secrets)
    const promptSha = crypto.createHash('sha256').update(`${input.systemPrompt}\n---\n${input.userPrompt}`, 'utf8').digest('hex');
    const requestId = this.createStructuredRequest({
      userId: input.userId ?? null, role: input.role ?? 'system', purpose,
      model: config.model, promptSha,
      preview: `structured purpose=${purpose} corr=${input.correlationId ?? '-'} inputChars=${input.inputChars} promptSha=${promptSha.slice(0, 16)}`
        + (schemaIdentity ? ` schema=${schemaIdentity.schemaId ?? '-'}@${schemaIdentity.schemaVersion ?? '-'} schemaSha=${String(schemaIdentity.schemaSha ?? '').slice(0, 16)}` : '')
    });

    const timeoutMs = this.normalizeTimeout(input.timeoutMs ?? config.timeoutMs);
    let retried = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt === 1) retried = true;
      let response: { ok: boolean; status: number; data: unknown };
      try {
        response = await this.fetchJson(`${config.baseUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.model,
            system: input.systemPrompt,
            prompt: input.userPrompt,
            stream: false,
            // R2: native structured mode sends the server-owned JSON Schema object; legacy callers keep 'json'
            format: input.jsonSchema ?? 'json',
            options: { temperature: 0 }     // deterministic extraction
          })
        }, timeoutMs, input.signal ?? null);
      } catch (error) {
        // transport failures NEVER retry
        const msg = this.errorMessage(error);
        if (input.signal?.aborted) return fail('aborted', 'cancelled', requestId, config.model, retried);
        if (msg === 'ollama_timeout') return fail('timeout', msg, requestId, config.model, retried);
        return fail('connection', msg, requestId, config.model, retried);
      }
      if (!response.ok) return fail('connection', `HTTP ${response.status}`, requestId, config.model, retried);

      const text = String((response.data as Record<string, unknown>)?.response ?? '').trim();
      if (!text) {
        if (attempt === 0) continue;                       // one retry for an empty body (a parse-class failure)
        return fail('empty_response', 'Ollama returned an empty response', requestId, config.model, retried);
      }
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch {
        if (attempt === 0) continue;                       // ONE retry on JSON parse failure
        return fail('invalid_json', 'model output is not valid JSON', requestId, config.model, retried);
      }
      const validated = input.schema.safeParse(parsed);
      if (!validated.success) {
        if (attempt === 0) continue;                       // ONE retry on schema validation failure
        return fail('schema_validation', validated.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join(' | '), requestId, config.model, retried);
      }

      const durationMs = Date.now() - startedAt;
      // redacted completion record: sizes only, never the raw JSON payload
      this.finishRequest(requestId, 'completed', `structured_json bytes=${text.length}`, 'allowed', durationMs, null);
      this.recordEvent('ai.structured_completed', requestId, { purpose, model: config.model, durationMs, correlationId: input.correlationId ?? null, outputBytes: text.length, retried, ...(schemaIdentity ?? {}) });
      return { ok: true, data: validated.data, requestId, model: config.model, durationMs, retried };
    }
    return fail('invalid_json', 'unreachable', requestId, config.model, retried);
  }

  private createStructuredRequest(input: { userId: string | null; role: string; purpose: string; model: string; promptSha: string; preview: string }) {
    if (!this.tableExists('ai_requests')) return null;
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO ai_requests (
        id, user_id, role, purpose, model, prompt_hash, prompt_preview,
        context_summary_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(id, input.userId, String(input.role ?? 'system').slice(0, 80), input.purpose, input.model,
      input.promptSha, input.preview.slice(0, 500), JSON.stringify({ redacted: true }), new Date().toISOString());
    return id;
  }

  generateDeveloperDraft(input: Omit<AiGenerateInput, 'purpose'>) {
    return this.generateText({ ...input, purpose: 'developer_prompt_draft' });
  }

  generateMarketingDraft(input: Omit<AiGenerateInput, 'purpose'>) {
    return this.generateText({ ...input, purpose: 'marketing_copy_draft' });
  }

  generateExecutiveNarrative(input: Omit<AiGenerateInput, 'purpose'>) {
    return this.generateText({ ...input, purpose: 'executive_summary_rewrite' });
  }

  generateAssistantDraft(input: Omit<AiGenerateInput, 'purpose'>) {
    return this.generateText({ ...input, purpose: 'assistant_local_draft' });
  }

  getAiStatus(override?: Partial<AiStatusSummary>): AiStatusSummary {
    const config = this.getConfig();
    const latest = this.latestModelStatus();
    return {
      provider: 'ollama',
      enabled: config.enabled,
      baseUrl: config.baseUrl,
      model: config.model,
      status: override?.status ?? latest?.status ?? 'unknown',
      latencyMs: override?.latencyMs ?? latest?.latencyMs ?? null,
      lastCheckedAt: override?.lastCheckedAt ?? latest?.lastCheckedAt ?? null,
      details: override?.details ?? latest?.details ?? {},
      requestsToday: this.countRequestsToday(),
      failuresToday: this.countFailuresToday()
    };
  }

  private async callOllamaGenerate(config: LocalAiConfig, prompt: string, temperature?: number) {
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await this.fetchJson(`${config.baseUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.model,
            prompt,
            stream: false,
            options: {
              temperature: this.normalizeTemperature(temperature)
            }
          })
        }, config.timeoutMs);
        if (!response.ok) throw new Error(`Ollama generate failed with HTTP ${response.status}`);
        const text = String((response.data as Record<string, unknown>)?.response ?? '').trim();
        if (!text) throw new Error('Ollama returned an empty response');
        return text;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError ?? 'ollama_generate_failed'));
  }

  private composePrompt(purpose: AiPurpose, prompt: string, contextSummary: AiContextSummary, maxResponseChars: number) {
    return [
      'You are DAMAN POS Local Ollama Assistant.',
      'Write, explain, summarize, or improve wording only.',
      SAFETY_NOTE,
      `Purpose: ${purpose}`,
      `Maximum response characters: ${maxResponseChars}`,
      'Use this safe context summary. Do not invent facts beyond it:',
      JSON.stringify(contextSummary),
      'User request:',
      prompt,
      'Return a concise Arabic draft unless the user clearly asked for another language.'
    ].join('\n\n');
  }

  private async fetchJson(url: string, options: Record<string, unknown>, timeoutMs: number, externalSignal?: AbortSignal | null) {
    const fetchFn = globalThis.fetch;
    if (typeof fetchFn !== 'function') throw new Error('fetch_unavailable');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // merge an external cancellation signal (MKI-16B) with the timeout controller
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
      const response = await fetchFn(url, { ...options, signal: controller.signal } as RequestInit);
      const text = await response.text();
      let data: unknown = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text.slice(0, 500) };
      }
      return { ok: response.ok, status: response.status, data };
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  private getConfig(modelOverride?: string | null): LocalAiConfig {
    const row = this.tableExists('app_settings')
      ? db.prepare(`SELECT value_json as valueJson FROM app_settings WHERE key = ? LIMIT 1`).get(SETTINGS_KEY) as { valueJson?: string } | undefined
      : undefined;
    const parsed = this.parseRecord(row?.valueJson);
    const baseUrl = String(parsed.baseUrl ?? DEFAULT_CONFIG.baseUrl).trim().replace(/\/+$/, '') || DEFAULT_CONFIG.baseUrl;
    const model = String(modelOverride ?? parsed.model ?? DEFAULT_CONFIG.model).trim() || DEFAULT_CONFIG.model;
    return {
      enabled: parsed.enabled === undefined ? DEFAULT_CONFIG.enabled : Boolean(parsed.enabled),
      baseUrl,
      model,
      timeoutMs: this.normalizeTimeout(parsed.timeoutMs)
    };
  }

  private createRequest(input: {
    userId: string | null;
    role: string;
    purpose: string;
    model: string;
    prompt: string;
    contextSummary: AiContextSummary;
  }) {
    if (!this.tableExists('ai_requests')) return null;
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO ai_requests (
        id, user_id, role, purpose, model, prompt_hash, prompt_preview,
        context_summary_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      id,
      input.userId,
      String(input.role ?? 'unknown').slice(0, 80),
      input.purpose,
      input.model,
      crypto.createHash('sha256').update(input.prompt).digest('hex'),
      input.prompt.slice(0, 500),
      JSON.stringify(input.contextSummary),
      createdAt
    );
    return id;
  }

  private finishRequest(
    requestId: string | null,
    status: AiRequestStatus,
    responseText: string,
    safetyStatus: AiSafetyStatus,
    durationMs: number | null,
    errorMessage: string | null
  ) {
    if (!requestId || !this.tableExists('ai_requests')) return;
    const completedAt = new Date().toISOString();
    withTransaction(() => {
      db.prepare(`
        UPDATE ai_requests
        SET status = ?, completed_at = ?, error_message = ?
        WHERE id = ?
      `).run(status, completedAt, errorMessage, requestId);

      if (this.tableExists('ai_responses')) {
        db.prepare(`
          INSERT INTO ai_responses (
            id, request_id, response_text, response_preview, token_estimate,
            duration_ms, safety_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          requestId,
          responseText,
          responseText.slice(0, 500),
          this.estimateTokens(responseText),
          durationMs,
          safetyStatus,
          completedAt
        );
      }
    });
  }

  private recordModelStatus(config: LocalAiConfig, status: AiModelConnectionStatus, latencyMs: number | null, details: Record<string, unknown>, checkedAt: string) {
    if (!this.tableExists('ai_model_status')) return;
    db.prepare(`
      INSERT INTO ai_model_status (id, provider, base_url, model, status, latency_ms, last_checked_at, details_json)
      VALUES (?, 'ollama', ?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), config.baseUrl, config.model, status, latencyMs, checkedAt, JSON.stringify(details));
  }

  private recordEvent(eventType: string, requestId: string | null, payload: Record<string, unknown>) {
    if (!this.tableExists('ai_events')) return;
    db.prepare(`
      INSERT INTO ai_events (id, request_id, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), requestId, eventType, JSON.stringify(payload), new Date().toISOString());
  }

  private latestModelStatus() {
    if (!this.tableExists('ai_model_status')) return null;
    const row = db.prepare(`
      SELECT status, latency_ms as latencyMs, last_checked_at as lastCheckedAt, details_json as detailsJson
      FROM ai_model_status
      WHERE provider = 'ollama'
      ORDER BY last_checked_at DESC
      LIMIT 1
    `).get() as { status?: AiModelConnectionStatus; latencyMs?: number | null; lastCheckedAt?: string | null; detailsJson?: string } | undefined;
    if (!row) return null;
    return {
      status: row.status ?? 'unknown',
      latencyMs: row.latencyMs ?? null,
      lastCheckedAt: row.lastCheckedAt ?? null,
      details: this.parseRecord(row.detailsJson)
    };
  }

  private countRequestsToday() {
    if (!this.tableExists('ai_requests')) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ai_requests WHERE created_at >= ?`, this.todayPrefix());
  }

  private countFailuresToday() {
    if (!this.tableExists('ai_requests')) return 0;
    return this.scalar(`SELECT COUNT(1) as value FROM ai_requests WHERE created_at >= ? AND status IN ('failed', 'blocked', 'degraded')`, this.todayPrefix());
  }

  private extractModelNames(data: unknown): string[] {
    const models = (data as { models?: Array<{ name?: string; model?: string }> })?.models;
    if (!Array.isArray(models)) return [];
    return models.map((item) => String(item.name ?? item.model ?? '').trim()).filter(Boolean);
  }

  private parseRecord(value: unknown): Record<string, unknown> {
    if (!value) return {};
    if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    try {
      const parsed = JSON.parse(String(value));
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }

  private tableExists(name: string) {
    const row = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name) as { name?: string } | undefined;
    return Boolean(row?.name);
  }

  private scalar(sql: string, ...params: Array<string | number | null>) {
    const row = db.prepare(sql).get(...params) as { value?: unknown } | undefined;
    const value = Number(row?.value ?? 0);
    return Number.isFinite(value) ? value : 0;
  }

  private normalizeTimeout(value: unknown) {
    const numeric = Number(value ?? DEFAULT_CONFIG.timeoutMs);
    if (!Number.isFinite(numeric) || numeric < 1000) return DEFAULT_CONFIG.timeoutMs;
    return Math.min(Math.floor(numeric), 60000);
  }

  private normalizeTemperature(value: unknown) {
    const numeric = Number(value ?? 0.2);
    if (!Number.isFinite(numeric)) return 0.2;
    return Math.max(0, Math.min(1, numeric));
  }

  private todayPrefix() {
    return new Date().toISOString().slice(0, 10);
  }

  private estimateTokens(text: string) {
    const length = String(text ?? '').length;
    return Math.max(1, Math.ceil(length / 4));
  }

  private errorMessage(error: unknown) {
    if (error instanceof Error) return error.name === 'AbortError' ? 'ollama_timeout' : error.message;
    return String(error);
  }

  private result(input: Omit<AiGenerateResult, 'provider'>): AiGenerateResult {
    return { provider: 'ollama', ...input };
  }
}
