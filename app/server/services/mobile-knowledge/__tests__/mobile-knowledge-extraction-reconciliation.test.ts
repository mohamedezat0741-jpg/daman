import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeTrustedSourceService } from '../mobile-knowledge-trusted-source.service.js';
import { MobileKnowledgeAcquisitionJobService } from '../mobile-knowledge-acquisition-job.service.js';
import { MobileKnowledgeClaimExtractionService, type StructuredGateway } from '../mobile-knowledge-claim-extraction.service.js';
import type { ExtractionResult } from '../mobile-knowledge-extraction-contract.js';

// MKI-16B-R3: successful-extraction state reconciliation. When the idempotency path finds a matching SUCCESSFUL
// result while the job sits at failed/captured (e.g. a stale app instance failed a later v1 attempt AFTER a v2
// success), the jobs-table owner heals failed|captured -> extracted — evidence-driven only: matching claims AND
// the extraction_completed audit proof of the SAME (document, model, promptSha). Never from draft/extracting/
// closed/extracted, never an Ollama call, never a claim write, naturally idempotent (one event, ever).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const MIG124 = readFileSync(resolve(repoRoot(), 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
const T0 = Date.parse('2026-07-18T09:00:00.000Z');
const OK_CLAIM = { fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 } as const;

type MockPlan = Array<{ ok: true; claims: ExtractionResult['claims'] } | { ok: false; errorCategory: string }>;
function mockGateway(plan: MockPlan, models: string[] = ['llama3.1']): StructuredGateway & { generateCalls: number } {
  const g = {
    generateCalls: 0,
    async checkHealth() { return { status: 'online', enabled: true, details: { models }, lastCheckedAt: null, latencyMs: 5, model: models[0] ?? '' }; },
    async generateStructured<T>(): Promise<never> {
      g.generateCalls += 1;
      const next = plan.shift();
      if (!next) throw new Error('mock plan exhausted');
      if (next.ok) return { ok: true, data: { claims: next.claims } as T, requestId: 'r', model: models[0], durationMs: 5, retried: false } as never;
      return { ok: false, errorCategory: next.errorCategory, errorMessage: next.errorCategory, requestId: 'r', model: models[0], durationMs: 5, retried: false } as never;
    },
  };
  return g as never;
}
function seed(gateway: StructuredGateway) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); db.exec(MIG124);
  const sources = new MobileKnowledgeTrustedSourceService({ db: db as never });
  const jobs = new MobileKnowledgeAcquisitionJobService({ db: db as never });
  const src = sources.createTrustedSource({ sourceName: 'Vendor', sourceKind: 'official_vendor', trustTier: 'T0', actorId: 'u1', nowMs: T0 });
  const job = jobs.createAcquisitionJob({ sourceId: src.id, targetKind: 'device_model', targetRef: 'A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const doc = jobs.captureDocument({ jobId: job.id, contentText: 'Battery 5000 mAh typical.', actorId: 'u1', nowMs: T0 });
  const svc = new MobileKnowledgeClaimExtractionService({ db: db as never, gateway, jobs });
  return { db, svc, jobs, jobId: job.id, documentId: doc.documentId };
}
const jobStatus = (db: DatabaseSync, id: string) => (db.prepare('SELECT status s FROM mk_acquisition_jobs WHERE id=?').get(id) as { s: string }).s;
const claimCount = (db: DatabaseSync) => (db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n;
const reconcileEvents = (db: DatabaseSync) => (db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='extraction_state_reconciled'`).get() as { n: number }).n;

// success first, then a LATER unrelated failure knocks the job to failed (like the stale-app live scenario)
async function successThenKnockedToFailed() {
  const gw = mockGateway([{ ok: true, claims: [OK_CLAIM] }]);
  const w = seed(gw);
  const first = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 1000 });
  assert.equal(first.status, 'extracted');
  const identity = { model: String(first.model), promptSha: String(first.promptSha) };
  w.jobs.beginExtraction({ jobId: w.jobId, actorId: 'u1', nowMs: T0 + 2000 });
  w.jobs.failAcquisitionJob({ jobId: w.jobId, error: 'extraction:schema_validation', actorId: 'u1', nowMs: T0 + 2000 });
  assert.equal(jobStatus(w.db, w.jobId), 'failed');
  return { ...w, gw, identity };
}

test('RC-1. idempotent rerun on a knocked-to-failed job: already_extracted AND failed -> extracted, claims intact', async () => {
  const w = await successThenKnockedToFailed();
  const before = claimCount(w.db);
  const r = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u2', nowMs: T0 + 3000 });
  assert.equal(r.status, 'already_extracted');
  assert.ok(r.message.includes('idempotent'), 'idempotent Arabic message kept');
  assert.equal(jobStatus(w.db, w.jobId), 'extracted', 'job healed to extracted');
  assert.equal(claimCount(w.db), before, 'no extra claims');
  assert.equal(reconcileEvents(w.db), 1, 'exactly one reconciliation event');
});

test('RC-2. captured job with a matching success heals to extracted through the owner method', async () => {
  const w = await successThenKnockedToFailed();
  // simulate the captured edge state directly in the test DB (unreachable via owner methods once extracted)
  w.db.prepare(`UPDATE mk_acquisition_jobs SET status='captured' WHERE id=?`).run(w.jobId);
  const r = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: w.documentId, ...w.identity, actorId: 'u1', nowMs: T0 + 3000 });
  assert.equal(r.reconciled, true);
  assert.equal(r.previousStatus, 'captured');
  assert.equal(jobStatus(w.db, w.jobId), 'extracted');
});

test('RC-3. a success of a DIFFERENT model never reconciles', async () => {
  const w = await successThenKnockedToFailed();
  const r = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: w.documentId, model: 'other-model', promptSha: w.identity.promptSha, actorId: 'u1', nowMs: T0 + 3000 });
  assert.equal(r.reconciled, false);
  assert.equal(r.reason, 'no_matching_claims');
  assert.equal(jobStatus(w.db, w.jobId), 'failed', 'job stays failed');
  assert.equal(reconcileEvents(w.db), 0);
});

test('RC-4. a success of a DIFFERENT promptSha never reconciles', async () => {
  const w = await successThenKnockedToFailed();
  const r = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: w.documentId, model: w.identity.model, promptSha: 'f'.repeat(64), actorId: 'u1', nowMs: T0 + 3000 });
  assert.equal(r.reconciled, false);
  assert.equal(r.reason, 'no_matching_claims');
  assert.equal(jobStatus(w.db, w.jobId), 'failed');
});

test('RC-5. zero matching claims never reconciles (failed job without any success)', async () => {
  const gw = mockGateway([{ ok: false, errorCategory: 'timeout' }]);
  const w = seed(gw);
  const first = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 1000 });
  assert.equal(first.status, 'failed');
  const r = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: w.documentId, model: 'llama3.1', promptSha: String(first.promptSha), actorId: 'u1', nowMs: T0 + 2000 });
  assert.equal(r.reconciled, false);
  assert.equal(r.reason, 'no_matching_claims');
  assert.equal(jobStatus(w.db, w.jobId), 'failed');
});

test('RC-6. transition walls: draft / extracting / closed / extracted are NEVER reconcilable', async () => {
  const w = await successThenKnockedToFailed();
  for (const s of ['draft', 'extracting', 'closed', 'extracted']) {
    w.db.prepare(`UPDATE mk_acquisition_jobs SET status=? WHERE id=?`).run(s, w.jobId);
    const r = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: w.documentId, ...w.identity, actorId: 'u1', nowMs: T0 + 3000 });
    assert.equal(r.reconciled, false, `must not reconcile from '${s}'`);
    assert.equal(r.reason, `status_not_reconcilable:${s}`);
    assert.equal(jobStatus(w.db, w.jobId), s, 'status untouched');
  }
  assert.equal(reconcileEvents(w.db), 0);
});

test('RC-7. reconciliation runs with ZERO Ollama calls and ZERO claim writes', async () => {
  const w = await successThenKnockedToFailed();
  const callsBefore = w.gw.generateCalls;
  const claimsBefore = claimCount(w.db);
  await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 3000 });
  assert.equal(w.gw.generateCalls, callsBefore, 'no model call on the idempotent+reconcile path');
  assert.equal(claimCount(w.db), claimsBefore, 'no claim writes');
  // walls stay intact
  for (const t of ['mk_claim_conflicts', 'mk_fact_provenance', 'mk_embeddings']) {
    assert.equal((w.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n, 0);
  }
});

test('RC-8. the audit event carries the full reconciliation record', async () => {
  const w = await successThenKnockedToFailed();
  await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u9', nowMs: T0 + 3000 });
  const ev = w.db.prepare(`SELECT details_json d, correlation_id c, actor_id a FROM mk_knowledge_audit_events WHERE event_type='extraction_state_reconciled'`).get() as { d: string; c: string; a: string };
  const d = JSON.parse(ev.d);
  assert.equal(d.documentId, w.documentId);
  assert.equal(d.model, w.identity.model);
  assert.equal(d.promptSha, w.identity.promptSha);
  assert.equal(d.previousStatus, 'failed');
  assert.equal(d.newStatus, 'extracted');
  assert.equal(d.reason, 'matching_successful_extraction_exists');
  assert.equal(d.matchingClaimsCount, 1);
  assert.equal(d.sourceCorrelationId, w.jobId, 'the REAL correlation of the successful extraction');
  assert.match(String(d.reconciliationCorrelationId), /:reconcile:/);
  assert.equal(ev.c, d.reconciliationCorrelationId, 'event runs under the NEW reconciliation correlation');
  assert.equal(ev.a, 'u9', 'session actor stamped');
});

test('RC-9. claims WITHOUT their extraction_completed proof do not reconcile (integrity doubt)', async () => {
  const w = await successThenKnockedToFailed();
  // erase the proof rows directly (append-only trigger blocks DELETE — so simulate by identity mismatch instead)
  const r = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: w.documentId, ...w.identity, actorId: 'u1', nowMs: T0 + 3000 });
  assert.equal(r.reconciled, true, 'proof exists => reconciles');
  // a second job/document with claims inserted OUTSIDE the extraction path can never carry the proof:
  const gw2 = mockGateway([]);
  const w2 = seed(gw2);
  w2.db.prepare(`UPDATE mk_acquisition_jobs SET status='failed' WHERE id=?`).run(w2.jobId);
  w2.db.prepare(
    `INSERT INTO mk_extracted_claims (id, raw_document_id, job_id, claim_fingerprint, field_key, field_value_raw,
       evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset,
       evidence_match_method, extractor_kind, extractor_model, extractor_prompt_sha, extractor_confidence, status, created_at)
     VALUES ('c-x', ?, ?, 'fp-x', 'battery_mah', '5000', 'q', 'q', 0, 1, 'exact', 'ollama', 'm-x', ?, 0.9, 'pending', ?)`
  ).run(w2.documentId, w2.jobId, 'a'.repeat(64), new Date(T0).toISOString());
  const r2 = w2.jobs.reconcileSuccessfulExtraction({ jobId: w2.jobId, documentId: w2.documentId, model: 'm-x', promptSha: 'a'.repeat(64), actorId: 'u1', nowMs: T0 + 4000 });
  assert.equal(r2.reconciled, false);
  assert.equal(r2.reason, 'no_completed_extraction_proof');
  assert.equal(jobStatus(w2.db, w2.jobId), 'failed');
});

test('RC-10. repeated idempotent calls never duplicate the reconciliation event', async () => {
  const w = await successThenKnockedToFailed();
  await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 3000 });
  assert.equal(reconcileEvents(w.db), 1);
  const again = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 4000 });
  assert.equal(again.status, 'already_extracted');
  const third = await w.svc.startExtraction({ documentId: w.documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 5000 });
  assert.equal(third.status, 'already_extracted');
  assert.equal(reconcileEvents(w.db), 1, 'still exactly one — the healed status leaves the reconcilable set');
  assert.equal(jobStatus(w.db, w.jobId), 'extracted');
  // document not in job: defensive wall (checked on a reconcilable status — the status wall fires first otherwise)
  w.db.prepare(`UPDATE mk_acquisition_jobs SET status='failed' WHERE id=?`).run(w.jobId);
  const bad = w.jobs.reconcileSuccessfulExtraction({ jobId: w.jobId, documentId: 'foreign-doc-id', ...w.identity, actorId: 'u1' });
  assert.equal(bad.reconciled, false);
  assert.equal(bad.reason, 'document_not_in_job');
});
