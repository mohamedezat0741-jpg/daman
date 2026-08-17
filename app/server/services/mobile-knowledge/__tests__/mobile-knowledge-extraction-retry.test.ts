import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeTrustedSourceService } from '../mobile-knowledge-trusted-source.service.js';
import { MobileKnowledgeAcquisitionJobService } from '../mobile-knowledge-acquisition-job.service.js';
import { MobileKnowledgeClaimExtractionService, isRetryableCategory, type StructuredGateway } from '../mobile-knowledge-claim-extraction.service.js';
import type { ExtractionResult } from '../mobile-knowledge-extraction-contract.js';

// MKI-16B-R1: failed-state retry recovery. failed -> extracting exists ONLY through the explicit retry path,
// eligibility comes from the STRUCTURED errorCategory in the audit trail, idempotent success blocks retry,
// prior audit is never touched, and zero partial claims is enforced throughout.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const MIG124 = readFileSync(resolve(repoRoot(), 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
const T0 = Date.parse('2026-07-17T12:00:00.000Z');
const DOC_TEXT = 'Official specs. Battery 5000 mAh typical. Fast charging 25W supported.';

type MockPlan = Array<{ ok: true; claims: ExtractionResult['claims'] } | { ok: false; errorCategory: string }>;
function mockGateway(plan: MockPlan, models: string[] = ['llama3.1']): StructuredGateway {
  return {
    async checkHealth() { return { status: 'online', enabled: true, details: { models }, lastCheckedAt: null, latencyMs: 5, model: models[0] ?? '' }; },
    async generateStructured<T>(): Promise<never> {
      const next = plan.shift();
      if (!next) throw new Error('mock plan exhausted');
      if (next.ok) return { ok: true, data: { claims: next.claims } as T, requestId: 'r', model: models[0], durationMs: 5, retried: false } as never;
      return { ok: false, errorCategory: next.errorCategory, errorMessage: next.errorCategory, requestId: 'r', model: models[0], durationMs: 5, retried: false } as never;
    },
  } as never;
}
function seed(gateway: StructuredGateway) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); db.exec(MIG124);
  const sources = new MobileKnowledgeTrustedSourceService({ db: db as never });
  const jobs = new MobileKnowledgeAcquisitionJobService({ db: db as never });
  const src = sources.createTrustedSource({ sourceName: 'Vendor', sourceKind: 'official_vendor', trustTier: 'T0', actorId: 'u1', nowMs: T0 });
  const job = jobs.createAcquisitionJob({ sourceId: src.id, targetKind: 'device_model', targetRef: 'A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const doc = jobs.captureDocument({ jobId: job.id, contentText: DOC_TEXT, actorId: 'u1', nowMs: T0 });
  const svc = new MobileKnowledgeClaimExtractionService({ db: db as never, gateway, jobs });
  return { db, svc, sources, jobs, sourceId: src.id, jobId: job.id, documentId: doc.documentId };
}
const jobStatus = (db: DatabaseSync, id: string) => (db.prepare('SELECT status s FROM mk_acquisition_jobs WHERE id=?').get(id) as { s: string }).s;
const count = (db: DatabaseSync, t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const OK_CLAIM = { fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 } as const;

async function failOnce(rest: MockPlan, category = 'timeout') {
  const w = seed(mockGateway([{ ok: false, errorCategory: category }, ...rest]));
  const first = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(first.status, category === 'aborted' ? 'cancelled' : 'failed');
  assert.equal(jobStatus(w.db, w.jobId), 'failed');
  return w;
}

test('R1-1. retryable categories allow an explicit retry that succeeds (timeout/connection/invalid_json/aborted)', async () => {
  for (const category of ['timeout', 'connection', 'invalid_json', 'aborted']) {
    const w = await failOnce([{ ok: true, claims: [OK_CLAIM] }], category);
    const retry = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u2', nowMs: T0 + 5000 });
    assert.equal(retry.status, 'extracted', `retry after ${category} must succeed`);
    assert.equal(jobStatus(w.db, w.jobId), 'extracted');
    assert.equal(count(w.db, 'mk_extracted_claims'), 1);
  }
  assert.equal(isRetryableCategory('schema_validation'), true);
  assert.equal(isRetryableCategory('empty_response'), true);
  assert.equal(isRetryableCategory('model_not_available'), true);
});

test('R1-2. non-retryable category blocks retry with an Arabic reason and an extraction_retry_blocked audit event', async () => {
  const w = await failOnce([], 'non_local_base_url');
  const retry = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 5000 });
  assert.equal(retry.status, 'blocked');
  assert.equal(retry.errorCategory, 'retry_not_allowed');
  assert.ok(retry.message.includes('لا يمكن إعادة المحاولة'));
  assert.equal(jobStatus(w.db, w.jobId), 'failed', 'job stays failed');
  assert.equal((w.db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='extraction_retry_blocked'`).get() as { n: number }).n, 1);
  assert.equal(isRetryableCategory('blocked'), false);
  assert.equal(isRetryableCategory('persist_failed'), false);
});

test('R1-3. source deactivated after failure blocks retry as source_inactive', async () => {
  const w = await failOnce([{ ok: true, claims: [] }], 'timeout');
  w.sources.setTrustedSourceActive({ id: w.sourceId, isActive: false, actorId: 'u1', nowMs: T0 });
  const retry = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1' });
  assert.equal(retry.status, 'blocked');
  assert.equal(retry.errorCategory, 'source_inactive');
});

test('R1-4. retry failure returns to failed cleanly: both attempts audited, zero claims', async () => {
  const w = await failOnce([{ ok: false, errorCategory: 'timeout' }], 'timeout');
  const retry = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 9000 });
  assert.equal(retry.status, 'failed');
  assert.equal(jobStatus(w.db, w.jobId), 'failed');
  assert.equal(count(w.db, 'mk_extracted_claims'), 0, 'still zero partial claims');
  assert.equal((w.db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='extraction_failed'`).get() as { n: number }).n, 2);
});

test('R1-5. retry runs under a NEW correlationId linked to the previous run; prior audit is preserved', async () => {
  const w = await failOnce([{ ok: true, claims: [OK_CLAIM] }], 'timeout');
  const beforeEvents = count(w.db, 'mk_knowledge_audit_events');
  await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 5000 });
  assert.ok(count(w.db, 'mk_knowledge_audit_events') > beforeEvents, 'append-only: events only grow');
  const req = w.db.prepare(`SELECT correlation_id c, details_json d FROM mk_knowledge_audit_events WHERE event_type='extraction_retry_requested'`).get() as { c: string; d: string };
  assert.ok(req.c.includes(':retry:') && req.c !== w.jobId, 'new marked correlation id');
  assert.equal(JSON.parse(req.d).previousCorrelationId, w.jobId, 'linked to the first run');
  assert.equal((w.db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='extraction_started'`).get() as { n: number }).n, 2, 'first attempt events untouched');
});

test('R1-6. an existing matching SUCCESSFUL extraction wins over retry (already_extracted, no duplicates)', async () => {
  const w = seed(mockGateway([{ ok: true, claims: [OK_CLAIM] }]));
  await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  // force the job into failed through the owner (a later unrelated failure)
  w.jobs.beginExtraction({ jobId: w.jobId, actorId: 'u1', nowMs: T0 });
  w.jobs.failAcquisitionJob({ jobId: w.jobId, error: 'extraction:timeout', actorId: 'u1', nowMs: T0 });
  const retry = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 5000 });
  assert.equal(retry.status, 'already_extracted', 'idempotency blocks the retry');
  assert.equal(count(w.db, 'mk_extracted_claims'), 1, 'no duplicate claims');
});

test('R1-7. failed -> extracting exists ONLY via retryExtractionTransition on the jobs owner', () => {
  const w = seed(mockGateway([]));
  w.jobs.beginExtraction({ jobId: w.jobId, actorId: 'u1' });
  w.jobs.failAcquisitionJob({ jobId: w.jobId, error: 'x', actorId: 'u1' });
  assert.throws(() => w.jobs.beginExtraction({ jobId: w.jobId, actorId: 'u1' }), /illegal job transition/, 'normal begin cannot leave failed');
  assert.throws(() => w.jobs.completeExtraction({ jobId: w.jobId, actorId: 'u1' }), /illegal job transition/);
  w.jobs.retryExtractionTransition({ jobId: w.jobId, actorId: 'u1' });
  assert.equal(jobStatus(w.db, w.jobId), 'extracting');
  assert.throws(() => w.jobs.retryExtractionTransition({ jobId: w.jobId, actorId: 'u1' }), /illegal job transition/, 'retry transition only FROM failed');
});

test('R1-8. listDocumentClaims surfaces jobStatus + structured lastFailure + retryability for the UI', async () => {
  const w = await failOnce([], 'timeout');
  const r = w.svc.listDocumentClaims({ documentId: w.documentId });
  assert.equal(r.state.jobStatus, 'failed');
  assert.equal(r.state.lastFailure?.errorCategory, 'timeout');
  assert.equal(r.state.lastFailure?.retryable, true);
  const w2 = await failOnce([], 'non_local_base_url');
  const r2 = w2.svc.listDocumentClaims({ documentId: w2.documentId });
  assert.equal(r2.state.lastFailure?.retryable, false);
  assert.ok(r2.state.lastFailure?.blockedReasonAr, 'Arabic blocked reason surfaced');
});
