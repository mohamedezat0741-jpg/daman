import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeTrustedSourceService } from '../mobile-knowledge-trusted-source.service.js';
import { MobileKnowledgeAcquisitionJobService } from '../mobile-knowledge-acquisition-job.service.js';
import { MobileKnowledgeClaimExtractionService, isRetryableCategory, toCanonicalErrorCategory, type StructuredGateway } from '../mobile-knowledge-claim-extraction.service.js';
import type { ExtractionResult } from '../mobile-knowledge-extraction-contract.js';

// MKI-16B-R1 integrity fix: failure lookup is scoped to the EXACT attempt identity (job + document + model +
// promptSha); a job with several documents/models never leaks the wrong failure into a retry decision; the
// canonical error-category map drives every decision; previousCorrelationId is the REAL prior correlation.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const MIG124 = readFileSync(resolve(repoRoot(), 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
const T0 = Date.parse('2026-07-17T14:00:00.000Z');
const OK_CLAIM = { fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 } as const;

type PlanItem = { ok: true; claims: ExtractionResult['claims'] } | { ok: false; errorCategory: string };
// plan keyed by model so multi-model scenarios are deterministic
function mockGateway(planByModel: Record<string, PlanItem[]>, models: string[]): StructuredGateway {
  return {
    async checkHealth() { return { status: 'online', enabled: true, details: { models }, lastCheckedAt: null, latencyMs: 5, model: models[0] ?? '' }; },
    async generateStructured<T>(input: { model?: string | null }): Promise<never> {
      const plan = planByModel[String(input.model)];
      const next = plan?.shift();
      if (!next) throw new Error(`mock plan exhausted for ${input.model}`);
      if (next.ok) return { ok: true, data: { claims: next.claims } as T, requestId: 'r', model: String(input.model), durationMs: 5, retried: false } as never;
      return { ok: false, errorCategory: next.errorCategory, errorMessage: next.errorCategory, requestId: 'r', model: String(input.model), durationMs: 5, retried: false } as never;
    },
  } as never;
}

function world(planByModel: Record<string, PlanItem[]>, models = ['model-a', 'model-b']) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); db.exec(MIG124);
  const sources = new MobileKnowledgeTrustedSourceService({ db: db as never });
  const jobs = new MobileKnowledgeAcquisitionJobService({ db: db as never });
  const src = sources.createTrustedSource({ sourceName: 'Vendor', sourceKind: 'official_vendor', trustTier: 'T0', actorId: 'u1', nowMs: T0 });
  const job = jobs.createAcquisitionJob({ sourceId: src.id, targetKind: 'device_model', targetRef: 'A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const svc = new MobileKnowledgeClaimExtractionService({ db: db as never, gateway: mockGateway(planByModel, models), jobs });
  const capture = (text: string, at: number) => jobs.captureDocument({ jobId: job.id, contentText: text, actorId: 'u1', nowMs: at }).documentId;
  return { db, svc, jobs, jobId: job.id, capture };
}
const jobStatus = (db: DatabaseSync, id: string) => (db.prepare('SELECT status s FROM mk_acquisition_jobs WHERE id=?').get(id) as { s: string }).s;

test('I-1. one job, two documents, two different failures: each document reads ONLY its own failure', async () => {
  const w = world({ 'model-a': [{ ok: false, errorCategory: 'timeout' }, { ok: false, errorCategory: 'blocked' }] });
  const doc1 = w.capture('Battery 5000 mAh doc one', T0);
  const doc2 = w.capture('Battery 4000 mAh doc two', T0 + 1000);
  await w.svc.startExtraction({ documentId: doc1, model: 'model-a', actorId: 'u1', nowMs: T0 + 2000 });        // timeout
  // job is failed now; doc2 attempt runs as a retry-path attempt (no matching failure for doc2 => allowed)
  await w.svc.startExtraction({ documentId: doc2, model: 'model-a', actorId: 'u1', nowMs: T0 + 3000 });        // safety_rejection
  const f1 = w.svc.listDocumentClaims({ documentId: doc1, model: 'model-a' }).state.lastFailure;
  const f2 = w.svc.listDocumentClaims({ documentId: doc2, model: 'model-a' }).state.lastFailure;
  assert.equal(f1?.errorCategory, 'timeout', 'doc1 sees its own timeout');
  assert.equal(f1?.retryable, true);
  assert.equal(f2?.errorCategory, 'safety_rejection', 'doc2 sees its own safety rejection (canonical)');
  assert.equal(f2?.retryable, false);
});

test('I-2. same document, two models: a failure of model A never controls a retry with model B', async () => {
  const w = world({
    'model-a': [{ ok: false, errorCategory: 'blocked' }],                 // non-retryable failure for A
    'model-b': [{ ok: true, claims: [OK_CLAIM] }],                        // B never failed before
  });
  const doc = w.capture('Battery 5000 mAh', T0);
  await w.svc.startExtraction({ documentId: doc, model: 'model-a', actorId: 'u1', nowMs: T0 + 1000 });
  assert.equal(jobStatus(w.db, w.jobId), 'failed');
  // retry with model B: no matching failure for (doc, model-b) => allowed and succeeds
  const r = await w.svc.startExtraction({ documentId: doc, model: 'model-b', actorId: 'u1', nowMs: T0 + 2000 });
  assert.equal(r.status, 'extracted', 'model B attempt is not blocked by model A failure');
  // and the reverse stays blocked: retry with model A hits ITS non-retryable failure
  w.jobs.beginExtraction({ jobId: w.jobId, actorId: 'u1', nowMs: T0 + 3000 });
  w.jobs.failAcquisitionJob({ jobId: w.jobId, error: 'x', actorId: 'u1', nowMs: T0 + 3000 });
  const blockedA = await w.svc.startExtraction({ documentId: doc, model: 'model-a', actorId: 'u1', nowMs: T0 + 4000 });
  assert.equal(blockedA.errorCategory, 'retry_not_allowed', 'model A retry still blocked by its own safety_rejection');
});

test('I-3. previousCorrelationId equals the REAL correlation_id of the matching failed attempt', async () => {
  const w = world({ 'model-a': [{ ok: false, errorCategory: 'timeout' }, { ok: false, errorCategory: 'timeout' }, { ok: true, claims: [OK_CLAIM] }] });
  const doc = w.capture('Battery 5000 mAh', T0);
  await w.svc.startExtraction({ documentId: doc, model: 'model-a', actorId: 'u1', nowMs: T0 + 1000 });  // fail #1 (corr = jobId)
  await w.svc.startExtraction({ documentId: doc, model: 'model-a', actorId: 'u1', nowMs: T0 + 2000 });  // retry -> fail #2 (corr = jobId:retry:x)
  await w.svc.startExtraction({ documentId: doc, model: 'model-a', actorId: 'u1', nowMs: T0 + 3000 });  // retry -> success
  const reqs = w.db.prepare(`SELECT details_json d, correlation_id c, created_at t FROM mk_knowledge_audit_events WHERE event_type='extraction_retry_requested' ORDER BY created_at`).all() as Array<{ d: string; c: string; t: string }>;
  assert.equal(reqs.length, 2);
  const first = JSON.parse(reqs[0].d); const second = JSON.parse(reqs[1].d);
  assert.equal(first.previousCorrelationId, w.jobId, 'first retry links to the initial attempt (corr = jobId, first attempt only)');
  assert.equal(second.previousCorrelationId, reqs[0].c, 'second retry links to the FIRST RETRY correlation, not jobId');
  assert.notEqual(reqs[0].c, reqs[1].c, 'every retry correlation is unique');
});

test('I-4. canonical alias map: gateway names normalize to one decision', () => {
  assert.equal(toCanonicalErrorCategory('connection'), 'connection_refused');
  assert.equal(toCanonicalErrorCategory('connection_refused'), 'connection_refused');
  assert.equal(toCanonicalErrorCategory('empty_response'), 'empty_output');
  assert.equal(toCanonicalErrorCategory('model_not_available'), 'model_temporarily_unavailable');
  assert.equal(toCanonicalErrorCategory('blocked'), 'safety_rejection');
  assert.equal(toCanonicalErrorCategory('persist_failed'), 'internal_integrity_error');
  for (const alias of ['connection', 'connection_refused']) assert.equal(isRetryableCategory(alias), true, `alias retryable: ${alias}`);
  for (const alias of ['empty_response', 'empty_output', 'model_not_available', 'model_temporarily_unavailable', 'timeout', 'aborted', 'invalid_json', 'schema_validation']) {
    assert.equal(isRetryableCategory(alias), true, `retryable: ${alias}`);
  }
  for (const alias of ['blocked', 'safety_rejection', 'persist_failed', 'internal_integrity_error', 'non_local_base_url', 'source_inactive']) {
    assert.equal(isRetryableCategory(alias), false, `non-retryable: ${alias}`);
  }
});

test('I-5. failure events carry the full attempt identity; stored category is canonical', async () => {
  const w = world({ 'model-a': [{ ok: false, errorCategory: 'connection' }] });
  const doc = w.capture('Battery 5000 mAh', T0);
  const r = await w.svc.startExtraction({ documentId: doc, model: 'model-a', actorId: 'u1', nowMs: T0 + 1000 });
  assert.equal(r.status, 'failed');
  const ev = w.db.prepare(`SELECT details_json d FROM mk_knowledge_audit_events WHERE event_type='extraction_failed' ORDER BY created_at DESC LIMIT 1`).get() as { d: string };
  const d = JSON.parse(ev.d);
  assert.equal(d.documentId, doc);
  assert.equal(d.model, 'model-a');
  assert.match(String(d.promptSha), /^[0-9a-f]{64}$/);
  assert.equal(d.attemptKind, 'initial');
  assert.equal(d.errorCategory, 'connection_refused', 'stored category is CANONICAL');
  assert.equal(d.gatewayCategory, 'connection', 'raw gateway name kept for the trail');
  // and the UI read surfaces the canonical category for this exact doc+model
  const lf = w.svc.listDocumentClaims({ documentId: doc, model: 'model-a' }).state.lastFailure;
  assert.equal(lf?.errorCategory, 'connection_refused');
  assert.equal(lf?.model, 'model-a');
});
