import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

// MKI-16B gateway tests. The gateway module binds to the app DB singleton, so we point DAMAN_DB_PATH at a
// throw-away sqlite file BEFORE importing it (node:test runs each file in its own process). fetch is mocked —
// NO live Ollama is ever needed. Covers: local-host enforcement, valid structured JSON, one-retry policy for
// parse/schema failures ONLY, no-retry for timeout/abort/connection, request-log redaction, correlation ids.

process.env.DAMAN_DB_PATH = join(mkdtempSync(join(tmpdir(), 'mki16b-ai-')), 'ai-test.db');

type GatewayModule = typeof import('../ollama-gateway.service.js');
let gatewayMod: GatewayModule;
let dbMod: typeof import('../../../db/database.js');
let safetyMod: typeof import('../ai-safety.service.js');
let ctxMod: typeof import('../ai-context-builder.service.js');

const SCHEMA = z.object({ claims: z.array(z.object({ fieldKey: z.string(), valueRaw: z.string() })) }).strict();
type FetchCall = { url: string; body?: string };
const calls: FetchCall[] = [];
let fetchQueue: Array<() => Promise<{ ok: boolean; status: number; body: string }>> = [];
const realFetch = globalThis.fetch;

function queueTags(models: string[]) {
  fetchQueue.push(async () => ({ ok: true, status: 200, body: JSON.stringify({ models: models.map((name) => ({ name })) }) }));
}
function queueGenerate(responseText: string) {
  fetchQueue.push(async () => ({ ok: true, status: 200, body: JSON.stringify({ response: responseText }) }));
}
function installMockFetch() {
  (globalThis as { fetch: unknown }).fetch = async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? String(init.body) : undefined });
    if (init?.signal?.aborted) { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }
    const next = fetchQueue.shift();
    if (!next) throw new Error('ECONNREFUSED');
    const r = await next();
    return { ok: r.ok, status: r.status, text: async () => r.body } as Response;
  };
}

before(async () => {
  gatewayMod = await import('../ollama-gateway.service.js');
  dbMod = await import('../../../db/database.js');
  safetyMod = await import('../ai-safety.service.js');
  ctxMod = await import('../ai-context-builder.service.js');
  // minimal AI log tables so redaction behavior is observable
  dbMod.db.exec(`
    CREATE TABLE IF NOT EXISTS ai_requests (id TEXT PRIMARY KEY, user_id TEXT, role TEXT, purpose TEXT, model TEXT,
      prompt_hash TEXT, prompt_preview TEXT, context_summary_json TEXT, status TEXT, created_at TEXT, completed_at TEXT, error_message TEXT);
    CREATE TABLE IF NOT EXISTS ai_responses (id TEXT PRIMARY KEY, request_id TEXT, response_text TEXT, response_preview TEXT,
      token_estimate INTEGER, duration_ms INTEGER, safety_status TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value_json TEXT);
  `);
  installMockFetch();
});

function makeGateway() {
  return new gatewayMod.OllamaGatewayService(new safetyMod.AiSafetyService(), new ctxMod.AiContextBuilderService());
}
function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    purpose: 'mobile_knowledge_extraction' as const,
    model: 'llama3.1',
    systemPrompt: 'SYS', userPrompt: 'DOC CONTENT battery 5000 mAh',
    schema: SCHEMA, inputChars: 30, correlationId: 'corr-1',
    ...overrides,
  };
}
function setBaseUrl(url: string) {
  dbMod.db.prepare(`INSERT INTO app_settings (key, value_json) VALUES ('ai.local_ollama', ?)
                    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`)
    .run(JSON.stringify({ enabled: true, baseUrl: url, model: 'llama3.1', timeoutMs: 3000 }));
}

test('1. assertLocalBaseUrl: localhost family allowed, anything external rejected', () => {
  const { assertLocalBaseUrl } = gatewayMod;
  for (const ok of ['http://localhost:11434', 'http://127.0.0.1:11434', 'http://[::1]:11434']) assertLocalBaseUrl(ok);
  for (const bad of ['http://192.168.1.10:11434', 'https://api.example.com', 'http://ollama.internal:11434', 'not-a-url']) {
    assert.throws(() => assertLocalBaseUrl(bad), /non_local_base_url/, `must reject: ${bad}`);
  }
});

test('2. external base URL fails as non_local_base_url with NO request and NO retry', async () => {
  setBaseUrl('http://10.0.0.5:11434');
  calls.length = 0; fetchQueue = [];
  const r = await makeGateway().generateStructured(baseInput());
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'non_local_base_url');
  assert.equal(calls.length, 0, 'no network call at all');
});

test('3. valid structured JSON on first attempt (format:json, temperature 0, correlationId logged)', async () => {
  setBaseUrl('http://127.0.0.1:11434');
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate(JSON.stringify({ claims: [{ fieldKey: 'battery_mah', valueRaw: '5000' }] }));
  const r = await makeGateway().generateStructured<z.infer<typeof SCHEMA>>(baseInput());
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.data.claims[0].fieldKey, 'battery_mah'); assert.equal(r.retried, false); }
  const gen = calls.find((c) => c.url.includes('/api/generate'))!;
  const body = JSON.parse(gen.body!);
  assert.equal(body.format, 'json');
  assert.equal(body.options.temperature, 0);
  assert.equal(body.system, 'SYS');
});

test('4. invalid JSON once then valid => ONE retry, success, retried=true', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate('not-json at all');
  queueGenerate(JSON.stringify({ claims: [] }));
  const r = await makeGateway().generateStructured<z.infer<typeof SCHEMA>>(baseInput());
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.retried, true);
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 2);
});

test('5. invalid JSON twice => invalid_json failure (exactly two attempts, never a third)', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate('garbage-1'); queueGenerate('garbage-2');
  const r = await makeGateway().generateStructured(baseInput());
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.errorCategory, 'invalid_json'); assert.equal(r.retried, true); }
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 2);
});

test('6. schema validation failure twice => schema_validation failure', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate(JSON.stringify({ wrong: true })); queueGenerate(JSON.stringify({ wrong: true }));
  const r = await makeGateway().generateStructured(baseInput());
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'schema_validation');
});

test('7. timeout => NO retry (single generate attempt)', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  fetchQueue.push(async () => { const e = new Error('timed out'); e.name = 'AbortError'; throw e; });
  const r = await makeGateway().generateStructured(baseInput());
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'timeout');
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 1, 'no retry on timeout');
});

test('8. external abort => aborted, NO retry', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  const controller = new AbortController();
  fetchQueue.push(async () => { controller.abort(); const e = new Error('aborted'); e.name = 'AbortError'; throw e; });
  const r = await makeGateway().generateStructured(baseInput({ signal: controller.signal }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'aborted');
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 1);
});

test('9. connection refused => connection, NO retry; unknown model => model_not_available with no generate call', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  // no generate queued => mock throws ECONNREFUSED
  const r = await makeGateway().generateStructured(baseInput());
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'connection');
  calls.length = 0; fetchQueue = [];
  queueTags(['other-model']);
  const r2 = await makeGateway().generateStructured(baseInput());
  assert.equal(r2.ok, false);
  if (!r2.ok) assert.equal(r2.errorCategory, 'model_not_available');
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 0);
});

// ---- MKI-16B-R2: native structured-schema mode (format = server-owned JSON Schema object) ----

const R2_JSON_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['claims'],
  properties: {
    claims: {
      type: 'array', maxItems: 100,
      items: {
        type: 'object', additionalProperties: false,
        required: ['fieldKey', 'valueRaw'],
        properties: { fieldKey: { type: 'string', enum: ['battery_mah', 'unmapped_claim'] }, valueRaw: { type: 'string', minLength: 1 } },
      },
    },
  },
});
function schemaInput(overrides: Record<string, unknown> = {}) {
  return baseInput({
    jsonSchema: R2_JSON_SCHEMA as Record<string, unknown>,
    schemaId: 'mobile-knowledge-claims', schemaVersion: 'mki16b-schema-v1',
    schemaSha: 'a'.repeat(64),
    ...overrides,
  });
}

test('R2-1. jsonSchema is sent INSIDE format as the schema OBJECT — never the string "json"', async () => {
  setBaseUrl('http://127.0.0.1:11434');
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate(JSON.stringify({ claims: [{ fieldKey: 'battery_mah', valueRaw: '5000' }] }));
  const r = await makeGateway().generateStructured<z.infer<typeof SCHEMA>>(schemaInput());
  assert.equal(r.ok, true);
  const body = JSON.parse(calls.find((c) => c.url.includes('/api/generate'))!.body!);
  assert.equal(typeof body.format, 'object', 'format is an object in structured-schema mode');
  assert.notEqual(body.format, 'json');
  assert.deepEqual(body.format, JSON.parse(JSON.stringify(R2_JSON_SCHEMA)), 'the exact server-owned schema object');
  assert.equal(body.format.additionalProperties, false);
});

test('R2-2. schema identity (id/version/sha) is logged — the raw schema body is NOT', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate(JSON.stringify({ claims: [] }));
  await makeGateway().generateStructured(schemaInput({ correlationId: 'corr-schema' }));
  const row = dbMod.db.prepare(`SELECT prompt_preview AS p FROM ai_requests WHERE purpose='mobile_knowledge_extraction' ORDER BY created_at DESC LIMIT 1`).get() as { p: string };
  assert.ok(row.p.includes('schema=mobile-knowledge-claims@mki16b-schema-v1'), 'schemaId@schemaVersion logged');
  assert.ok(row.p.includes(`schemaSha=${'a'.repeat(16)}`), 'schemaSha prefix logged');
  assert.ok(!row.p.includes('additionalProperties') && !row.p.includes('maxItems'), 'raw schema body never logged');
});

test('R2-3. Zod stays the guard AFTER Ollama: snake_case keys fail as schema_validation even if the engine let them through', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  // a hostile/buggy engine returns snake_case twice — Zod must reject BOTH attempts (one retry, then clean failure)
  const snake = JSON.stringify({ claims: [{ field_key: 'battery_mah', value_raw: '5000' }] });
  queueGenerate(snake); queueGenerate(snake);
  const r = await makeGateway().generateStructured(schemaInput());
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.errorCategory, 'schema_validation'); assert.equal(r.retried, true); }
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 2, 'exactly one retry, never a third');
});

test('R2-4. unknown extra property fails (strict Zod); timeout in schema mode still NEVER retries', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  // fully-strict Zod (like the real contract: strict at the claim level too)
  const STRICT = z.object({ claims: z.array(z.object({ fieldKey: z.string(), valueRaw: z.string() }).strict()) }).strict();
  const extra = JSON.stringify({ claims: [{ fieldKey: 'battery_mah', valueRaw: '5000', hacked: true }] });
  queueGenerate(extra); queueGenerate(extra);
  const r = await makeGateway().generateStructured(schemaInput({ schema: STRICT }));
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'schema_validation');
  // timeout: single attempt only, even with jsonSchema present
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  fetchQueue.push(async () => { const e = new Error('timed out'); e.name = 'AbortError'; throw e; });
  const t = await makeGateway().generateStructured(schemaInput());
  assert.equal(t.ok, false);
  if (!t.ok) assert.equal(t.errorCategory, 'timeout');
  assert.equal(calls.filter((c) => c.url.includes('/api/generate')).length, 1, 'no retry on timeout in schema mode');
});

test('R2-5. external host stays blocked in schema mode; the schema comes ONLY from the server contract (never the renderer)', async () => {
  setBaseUrl('http://10.1.1.9:11434');
  calls.length = 0; fetchQueue = [];
  const r = await makeGateway().generateStructured(schemaInput());
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errorCategory, 'non_local_base_url');
  assert.equal(calls.length, 0);
  setBaseUrl('http://127.0.0.1:11434');
  // static wall: the IPC layer never builds or forwards a schema — it lives in the server contract only
  const { readFileSync, existsSync } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  let root = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12 && !existsSync(resolve(root, 'package.json')); i += 1) root = dirname(root);
  const ipc = readFileSync(resolve(root, 'app/electron/ipc/handlers/register-mobile-knowledge.ts'), 'utf8');
  assert.ok(!/jsonSchema|EXTRACTION_JSON_SCHEMA|schemaId/.test(ipc), 'IPC handlers never touch the schema');
  const svc = readFileSync(resolve(root, 'app/server/services/mobile-knowledge/mobile-knowledge-claim-extraction.service.ts'), 'utf8');
  assert.ok(svc.includes("EXTRACTION_JSON_SCHEMA") && svc.includes("from './mobile-knowledge-extraction-contract.js'"), 'service takes the schema from the fixed contract module');
});

test('10. request log is REDACTED: hash + descriptive preview only — never the document text', async () => {
  calls.length = 0; fetchQueue = [];
  queueTags(['llama3.1']);
  queueGenerate(JSON.stringify({ claims: [] }));
  const SECRET_DOC = 'SECRET-BATTERY-DOC-CONTENT-98765';
  await makeGateway().generateStructured(baseInput({ userPrompt: SECRET_DOC, correlationId: 'corr-red' }));
  const rows = dbMod.db.prepare(`SELECT prompt_preview AS p, prompt_hash AS h FROM ai_requests WHERE purpose='mobile_knowledge_extraction' ORDER BY created_at DESC LIMIT 1`).all() as Array<{ p: string; h: string }>;
  assert.equal(rows.length, 1);
  assert.ok(!rows[0].p.includes(SECRET_DOC), 'raw content never lands in the log');
  assert.ok(rows[0].p.includes('corr-red') && rows[0].p.includes('structured'), 'descriptive preview with correlationId');
  assert.match(rows[0].h, /^[0-9a-f]{64}$/, 'real prompt hash recorded');
  const resp = dbMod.db.prepare(`SELECT response_text AS t FROM ai_responses ORDER BY created_at DESC LIMIT 1`).get() as { t: string };
  assert.ok(resp.t.startsWith('structured_json bytes='), 'response log stores sizes, not payload');
});
