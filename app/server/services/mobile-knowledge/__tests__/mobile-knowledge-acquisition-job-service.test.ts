import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeTrustedSourceService } from '../mobile-knowledge-trusted-source.service.js';
import { MobileKnowledgeAcquisitionJobService, DOCUMENT_RETENTION_DAYS } from '../mobile-knowledge-acquisition-job.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const MIG124 = readFileSync(resolve(repoRoot(), 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
const T0 = Date.parse('2026-07-16T10:00:00.000Z');
function make() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); db.exec(MIG124);
  const sources = new MobileKnowledgeTrustedSourceService({ db: db as never });
  const svc = new MobileKnowledgeAcquisitionJobService({ db: db as never });
  const src = sources.createTrustedSource({ sourceName: 'Vendor', sourceKind: 'official_vendor', trustTier: 'T0', actorId: 'u1', nowMs: T0 });
  return { db, svc, sources, sourceId: src.id };
}

test('1. job creation: 16A allows manual_paste/local_file ONLY; controlled_online is hard-rejected; inactive source blocked', () => {
  const { svc, sources, sourceId } = make();
  const j = svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: 'Galaxy A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  assert.ok(j.id);
  assert.throws(() => svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: 'X', mode: 'controlled_online', actorId: 'u1' }), /not enabled in MKI-16A/);
  sources.setTrustedSourceActive({ id: sourceId, isActive: false, actorId: 'u1', nowMs: T0 });
  assert.throws(() => svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: 'Y', mode: 'local_file', actorId: 'u1' }), /deactivated/);
});

test('1b. target_ref is a bounded single-line label: newlines collapse, whitespace trims, >160 chars rejected', () => {
  const { svc, sourceId } = make();
  const j = svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: '  Samsung\n Galaxy\t A15  ', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const row = svc.getAcquisitionJob(j.id).job!;
  assert.equal(String(row.targetRef), 'Samsung Galaxy A15', 'normalized to a single clean line');
  assert.throws(() => svc.createAcquisitionJob({ sourceId, targetKind: 'topic', targetRef: 'x'.repeat(200), mode: 'manual_paste', actorId: 'u1' }), /160 characters/, 'document-sized targets rejected');
  assert.throws(() => svc.createAcquisitionJob({ sourceId, targetKind: 'topic', targetRef: '  \n \t ', mode: 'manual_paste', actorId: 'u1' }), /targetRef is required/, 'whitespace-only rejected');
});

test('2. capture: idempotent by (source, sha); immutable content; metadata stored; job transitions draft->captured', () => {
  const { db, svc, sourceId } = make();
  const { id: jobId } = svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: 'A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const doc = svc.captureDocument({ jobId, contentText: 'Battery 5000 mAh', sourceTitle: 'صفحة المواصفات', language: 'en', region: 'global', actorId: 'u1', nowMs: T0 });
  assert.equal(doc.duplicate, false);
  assert.match(doc.contentSha256, /^[0-9a-f]{64}$/);
  const again = svc.captureDocument({ jobId, contentText: 'Battery 5000 mAh', actorId: 'u1', nowMs: T0 + 1000 });
  assert.equal(again.duplicate, true, 'same content is the same evidence document');
  assert.equal(again.documentId, doc.documentId);
  const job = svc.getAcquisitionJob(jobId);
  assert.equal(String(job.job!.status), 'captured');
  assert.equal(job.documents.length, 1);
  // content immutability: no service update API for content, and SQL update is trigger-blocked
  assert.throws(() => db.prepare(`UPDATE mk_raw_documents SET content_text='changed' WHERE id=?`).run(doc.documentId), /immutable/i);
  // region stays exactly as captured — unknown region is NEVER auto-assigned
  const meta = svc.getRawDocument(doc.documentId);
  assert.equal(String((meta.document as { region: string }).region), 'global');
});

test('3. status transitions are legal-only; close/fail audited with correlation = job id', () => {
  const { db, svc, sourceId } = make();
  const { id: jobId } = svc.createAcquisitionJob({ sourceId, targetKind: 'topic', targetRef: 'chargers', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  svc.closeAcquisitionJob({ jobId, actorId: 'u1', nowMs: T0 });
  assert.throws(() => svc.closeAcquisitionJob({ jobId, actorId: 'u1' }), /illegal job transition/);
  assert.throws(() => svc.captureDocument({ jobId, contentText: 'late', actorId: 'u1' }), /cannot capture/);
  const events = db.prepare(`SELECT event_type AS t, correlation_id AS c FROM mk_knowledge_audit_events WHERE correlation_id = ? ORDER BY created_at`).all(jobId) as Array<{ t: string; c: string }>;
  assert.deepEqual(events.map((e) => e.t), ['job_created', 'job_closed']);
});

test('4. purge (16A): evaluate blocks on dependencies/retention; markPurgeable only flips retention_state; NO delete exists', () => {
  const { db, svc, sourceId } = make();
  const { id: jobId } = svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: 'A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  const { documentId } = svc.captureDocument({ jobId, contentText: 'doc-body', actorId: 'u1', nowMs: T0 });
  // too fresh
  const fresh = svc.evaluatePurgeEligibility({ documentId, nowMs: T0 + 1000 });
  assert.equal(fresh.eligible, false);
  assert.ok(fresh.reasons.includes('retention_period_not_elapsed'));
  assert.equal(fresh.retentionDays, DOCUMENT_RETENTION_DAYS);
  // after retention: eligible; mark flips state only
  const later = T0 + (DOCUMENT_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000;
  assert.equal(svc.evaluatePurgeEligibility({ documentId, nowMs: later }).eligible, true);
  assert.throws(() => svc.markPurgeable({ documentId, actorId: 'u1', nowMs: later } as never), /approve===true/);
  const marked = svc.markPurgeable({ documentId, actorId: 'u1', approve: true, nowMs: later });
  assert.equal(marked.marked, true);
  const st = db.prepare('SELECT retention_state AS s FROM mk_raw_documents WHERE id = ?').get(documentId) as { s: string };
  assert.equal(st.s, 'purgeable');
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_raw_documents').get() as { n: number }).n, 1, 'row still exists — no physical delete in 16A');
  // dependencies block: a claim on the document makes it ineligible
  db.prepare(`INSERT INTO mk_extracted_claims (id, raw_document_id, job_id, claim_fingerprint, field_key, field_value_raw, evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset, evidence_match_method, extractor_kind, status, created_at)
              VALUES ('c1', ?, ?, 'fp', 'battery_mah', '5000', 'doc', 'doc', 0, 3, 'exact', 'manual', 'pending', ?)`).run(documentId, jobId, new Date(later).toISOString());
  const withClaims = svc.evaluatePurgeEligibility({ documentId, nowMs: later });
  assert.equal(withClaims.eligible, false);
  assert.ok(withClaims.reasons.includes('has_claims'));
  // service has no delete/purge-execute API
  const api = Object.getOwnPropertyNames(Object.getPrototypeOf(svc));
  assert.ok(!api.some((m) => /delete|remove|destroy|purgeNow|executePurge/i.test(m)), 'no physical purge API in 16A');
});

test('5. capture limits + required fields', () => {
  const { svc, sourceId } = make();
  const { id: jobId } = svc.createAcquisitionJob({ sourceId, targetKind: 'device_model', targetRef: 'A15', mode: 'manual_paste', actorId: 'u1', nowMs: T0 });
  assert.throws(() => svc.captureDocument({ jobId, contentText: '   ', actorId: 'u1' }), /contentText/);
  assert.throws(() => svc.captureDocument({ jobId, contentText: 'x'.repeat(2_000_001), actorId: 'u1' }), /max text size/);
  assert.throws(() => svc.captureDocument({ jobId, contentText: 'ok' } as never), /actorId/);
});
