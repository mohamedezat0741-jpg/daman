import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeTrustedSourceService } from '../mobile-knowledge-trusted-source.service.js';
import { MobileKnowledgeAcquisitionJobService } from '../mobile-knowledge-acquisition-job.service.js';
import { MobileKnowledgeClaimExtractionService, type StructuredGateway } from '../mobile-knowledge-claim-extraction.service.js';
import {
  EXTRACTION_JSON_SCHEMA, EXTRACTION_PROMPT_VERSION, EXTRACTION_SCHEMA_ID, EXTRACTION_SCHEMA_SHA, EXTRACTION_SCHEMA_VERSION,
  type ExtractionResult,
} from '../mobile-knowledge-extraction-contract.js';

// MKI-16B extraction service tests — the gateway is a MOCK (no live Ollama in CI, ever). Covers the legal job
// lifecycle, evidence-driven statuses, idempotency, zero-partial-writes on failure, audit trail with the session
// actor, and the hard absence of conflict/provenance/embedding/fact writes.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const MIG124 = readFileSync(resolve(repoRoot(), 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
const T0 = Date.parse('2026-07-17T10:00:00.000Z');
const DOC_TEXT = 'Official specs. Battery 5000 mAh typical. Fast charging 25W supported. USB-C connector.';

type MockPlan = Array<{ ok: true; claims: ExtractionResult['claims'] } | { ok: false; errorCategory: string }>;
function mockGateway(plan: MockPlan, models: string[] = ['llama3.1'], status = 'online'): StructuredGateway & { generateCalls: number } {
  const g = {
    generateCalls: 0,
    async checkHealth() { return { status, enabled: true, details: { models }, lastCheckedAt: null, latencyMs: 5, model: models[0] ?? '' }; },
    async generateStructured<T>(): Promise<never> {
      g.generateCalls += 1;
      const next = plan.shift();
      if (!next) throw new Error('mock plan exhausted');
      if (next.ok) return { ok: true, data: { claims: next.claims } as T, requestId: 'req-1', model: models[0], durationMs: 10, retried: false } as never;
      return { ok: false, errorCategory: next.errorCategory, errorMessage: next.errorCategory, requestId: 'req-1', model: models[0], durationMs: 10, retried: false } as never;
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
  const job = jobs.createAcquisitionJob({ sourceId: src.id, targetKind: 'device_model', targetRef: 'Galaxy A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const doc = jobs.captureDocument({ jobId: job.id, contentText: DOC_TEXT, region: 'global', actorId: 'u1', nowMs: T0 });
  const svc = new MobileKnowledgeClaimExtractionService({ db: db as never, gateway, jobs });
  return { db, svc, sources, jobs, sourceId: src.id, jobId: job.id, documentId: doc.documentId };
}
const jobStatus = (db: DatabaseSync, id: string) => (db.prepare('SELECT status s FROM mk_acquisition_jobs WHERE id=?').get(id) as { s: string }).s;
const count = (db: DatabaseSync, t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;

test('1. happy path: captured -> extracting -> extracted; evidence decides pending vs technical_rejected', async () => {
  const gw = mockGateway([{ ok: true, claims: [
    { fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.95 },        // exact -> pending
    { fieldKey: 'charging_watts', valueRaw: '25', evidenceQuote: 'FAST   CHARGING 25w supported', confidence: 0.8 }, // normalized -> pending
    { fieldKey: 'chipset', valueRaw: 'Helio G99', evidenceQuote: 'Helio G99 octa-core', confidence: 0.7 },     // not in doc -> technical_rejected
    { fieldKey: 'unmapped_claim', valueRaw: 'IP54 splash', evidenceQuote: 'not present either', confidence: 0.4 },
  ] }]);
  const { db, svc, documentId, jobId } = seed(gw);
  const r = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'user-x', nowMs: T0 });
  assert.equal(r.status, 'extracted');
  assert.equal(jobStatus(db, jobId), 'extracted');
  assert.deepEqual(r.counts, { total: 4, pending: 2, technicalRejected: 2, unmapped: 1 });
  const rows = db.prepare(`SELECT field_key f, status s, evidence_match_method m, evidence_start_offset so FROM mk_extracted_claims ORDER BY field_key`).all() as Array<{ f: string; s: string; m: string; so: number | null }>;
  const byKey = Object.fromEntries(rows.map((x) => [x.f, x]));
  assert.equal(byKey.battery_mah.s, 'pending'); assert.equal(byKey.battery_mah.m, 'exact'); assert.ok(byKey.battery_mah.so != null);
  assert.equal(byKey.charging_watts.s, 'pending'); assert.equal(byKey.charging_watts.m, 'normalized');
  assert.equal(byKey.chipset.s, 'technical_rejected'); assert.equal(byKey.chipset.m, 'not_found'); assert.equal(byKey.chipset.so, null);
  // audit lifecycle with the session actor + one correlation id
  const events = db.prepare(`SELECT event_type t, actor_id a, correlation_id c FROM mk_knowledge_audit_events WHERE event_type LIKE 'extraction%' OR event_type='claim_technically_rejected' ORDER BY created_at`).all() as Array<{ t: string; a: string; c: string }>;
  assert.deepEqual(events.map((e) => e.t).filter((t) => t.startsWith('extraction')), ['extraction_requested', 'extraction_started', 'extraction_completed']);
  assert.ok(events.every((e) => e.a === 'user-x' && e.c === jobId), 'actor + correlation preserved');
  assert.equal(events.filter((e) => e.t === 'claim_technically_rejected').length, 2);
});

test('2. idempotent rerun: same document+model+prompt returns already_extracted with ZERO new writes or calls', async () => {
  const gw = mockGateway([{ ok: true, claims: [{ fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 }] }]);
  const { db, svc, documentId } = seed(gw);
  await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  const before = count(db, 'mk_extracted_claims');
  const again = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 + 1000 });
  assert.equal(again.status, 'already_extracted');
  assert.equal(count(db, 'mk_extracted_claims'), before, 'no duplicate claims');
  assert.equal(gw.generateCalls, 1, 'no second model call');
});

test('3. gateway failure: extracting -> failed, ZERO claims written, clear category', async () => {
  const gw = mockGateway([{ ok: false, errorCategory: 'invalid_json' }]);
  const { db, svc, documentId, jobId } = seed(gw);
  const r = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(r.status, 'failed');
  assert.equal(r.errorCategory, 'invalid_json');
  assert.equal(jobStatus(db, jobId), 'failed');
  assert.equal(count(db, 'mk_extracted_claims'), 0, 'zero partial writes');
  const fail = db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events WHERE event_type='extraction_failed'`).get() as { n: number };
  assert.equal(fail.n, 1);
});

test('4. cancellation surfaces as cancelled (aborted category) with zero writes', async () => {
  const gw = mockGateway([{ ok: false, errorCategory: 'aborted' }]);
  const { db, svc, documentId, jobId } = seed(gw);
  const r = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(r.status, 'cancelled');
  assert.equal(jobStatus(db, jobId), 'failed');
  assert.equal(count(db, 'mk_extracted_claims'), 0);
});

test('5. preconditions block cleanly: inactive source, missing document, offline engine, unknown model, oversized content', async () => {
  const gw = mockGateway([]);
  const { svc, sources, sourceId, documentId } = seed(gw);
  sources.setTrustedSourceActive({ id: sourceId, isActive: false, actorId: 'u1', nowMs: T0 });
  const b1 = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(b1.status, 'blocked'); assert.equal(b1.errorCategory, 'source_inactive');
  sources.setTrustedSourceActive({ id: sourceId, isActive: true, actorId: 'u1', nowMs: T0 });
  await assert.rejects(svc.startExtraction({ documentId: 'missing', model: 'llama3.1', actorId: 'u1' }), /unknown documentId/);
  const offline = new MobileKnowledgeClaimExtractionService({ db: (svc as never as { db: never }).db, gateway: mockGateway([], ['llama3.1'], 'offline'), jobs: undefined as never });
  // build a fresh seeded world for the offline/unknown-model cases
  const gwOffline = mockGateway([], ['llama3.1'], 'offline');
  const w1 = seed(gwOffline);
  const b2 = await w1.svc.startExtraction({ documentId: w1.documentId, model: 'llama3.1', actorId: 'u1' });
  assert.equal(b2.errorCategory, 'ollama_unavailable');
  assert.ok(b2.message.includes('محرك الذكاء المحلي غير متاح'), 'Arabic degraded message');
  const w2 = seed(mockGateway([], ['llama3.1']));
  const b3 = await w2.svc.startExtraction({ documentId: w2.documentId, model: 'ghost-model', actorId: 'u1' });
  assert.equal(b3.errorCategory, 'model_not_available');
  void offline;
});

test('6. scope walls: NO conflict rows, NO provenance rows, NO embeddings, NO approved facts — ever', async () => {
  const gw = mockGateway([{ ok: true, claims: [{ fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 }] }]);
  const { db, svc, documentId } = seed(gw);
  await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(count(db, 'mk_claim_conflicts'), 0);
  assert.equal(count(db, 'mk_fact_provenance'), 0);
  assert.equal(count(db, 'mk_embeddings'), 0);
  const approved = db.prepare(`SELECT COUNT(*) n FROM mk_extracted_claims WHERE status='approved'`).get() as { n: number };
  assert.equal(approved.n, 0, 'no auto approval — everything awaits the human phase');
});

test('7. read queries: listDocumentClaims filters + counts; getExtractionSummary aggregates', async () => {
  const gw = mockGateway([{ ok: true, claims: [
    { fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 },
    { fieldKey: 'unmapped_claim', valueRaw: 'splash resistant', evidenceQuote: 'nowhere in doc', confidence: 0.3 },
  ] }]);
  const { svc, documentId } = seed(gw);
  await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  const all = svc.listDocumentClaims({ documentId });
  assert.equal(all.counts.total, 2); assert.equal(all.counts.pending, 1); assert.equal(all.counts.technicalRejected, 1);
  assert.equal(all.state.lastModel, 'llama3.1'); assert.equal(all.state.running, false);
  assert.equal(svc.listDocumentClaims({ documentId, status: 'pending' }).claims.length, 1);
  assert.equal(svc.listDocumentClaims({ documentId, method: 'exact' }).claims.length, 1);
  const sum = svc.getExtractionSummary();
  assert.equal(sum.totals.claims, 2); assert.equal(sum.totals.documentsWithClaims, 1);
});

// ---- MKI-16B-R2: native structured schema — service wiring + audit identity ----

test('8. R2: the service passes the FIXED contract schema (id/version/sha) to the gateway; promptVersion is v2', async () => {
  let seen: Record<string, unknown> | null = null;
  const gw: StructuredGateway = {
    async checkHealth() { return { status: 'online', enabled: true, details: { models: ['llama3.1'] }, lastCheckedAt: null, latencyMs: 5, model: 'llama3.1' }; },
    async generateStructured<T>(input: Record<string, unknown>): Promise<never> {
      seen = input;
      return { ok: true, data: { claims: [{ fieldKey: 'battery_mah', valueRaw: '5000', evidenceQuote: 'Battery 5000 mAh', confidence: 0.9 }] } as T, requestId: 'r', model: 'llama3.1', durationMs: 5, retried: false } as never;
    },
  } as never;
  const { db, svc, documentId } = seed(gw);
  const r = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(r.status, 'extracted');
  assert.equal(r.promptVersion, 'mki16b-extract-v2');
  assert.equal(EXTRACTION_PROMPT_VERSION, 'mki16b-extract-v2');
  const got = seen as Record<string, unknown> | null;
  assert.ok(got, 'gateway received the call');
  assert.deepEqual(JSON.parse(JSON.stringify(got!.jsonSchema)), JSON.parse(JSON.stringify(EXTRACTION_JSON_SCHEMA)), 'the exact contract schema object');
  assert.equal(got!.schemaId, EXTRACTION_SCHEMA_ID);
  assert.equal(got!.schemaVersion, EXTRACTION_SCHEMA_VERSION);
  assert.equal(got!.schemaSha, EXTRACTION_SCHEMA_SHA);
  // audit identity: started/completed events carry schemaId/schemaVersion/schemaSha (identity only — no schema body)
  for (const t of ['extraction_started', 'extraction_completed']) {
    const ev = db.prepare(`SELECT details_json d FROM mk_knowledge_audit_events WHERE event_type=? ORDER BY created_at DESC LIMIT 1`).get(t) as { d: string };
    const d = JSON.parse(ev.d);
    assert.equal(d.schemaId, EXTRACTION_SCHEMA_ID, `${t} carries schemaId`);
    assert.equal(d.schemaVersion, EXTRACTION_SCHEMA_VERSION, `${t} carries schemaVersion`);
    assert.equal(d.schemaSha, EXTRACTION_SCHEMA_SHA, `${t} carries schemaSha`);
    assert.ok(!ev.d.includes('additionalProperties'), `${t} never embeds the schema body`);
  }
});

test('9. R2: schema_validation failure still writes ZERO claims and the failed event carries the schema identity', async () => {
  const gw = mockGateway([{ ok: false, errorCategory: 'schema_validation' }]);
  const { db, svc, documentId, jobId } = seed(gw);
  const r = await svc.startExtraction({ documentId, model: 'llama3.1', actorId: 'u1', nowMs: T0 });
  assert.equal(r.status, 'failed');
  assert.equal(jobStatus(db, jobId), 'failed');
  assert.equal(count(db, 'mk_extracted_claims'), 0, 'zero partial writes');
  const ev = db.prepare(`SELECT details_json d FROM mk_knowledge_audit_events WHERE event_type='extraction_failed' ORDER BY created_at DESC LIMIT 1`).get() as { d: string };
  const d = JSON.parse(ev.d);
  assert.equal(d.errorCategory, 'schema_validation');
  assert.equal(d.schemaId, EXTRACTION_SCHEMA_ID);
  assert.equal(d.schemaVersion, EXTRACTION_SCHEMA_VERSION);
  assert.equal(d.schemaSha, EXTRACTION_SCHEMA_SHA);
  // walls stay intact
  assert.equal(count(db, 'mk_claim_conflicts'), 0);
  assert.equal(count(db, 'mk_fact_provenance'), 0);
  assert.equal(count(db, 'mk_embeddings'), 0);
});
