// MKI-16F-R3: migration 126 (mk_evidence_requests) tests. Proves the additive table, closed status domain, real
// RESTRICT foreign keys, single-row state invariants, JSON integrity, the legal-transition trigger, status_version
// trigger, and the partial-unique idempotency index — all on a disposable in-memory DB. No Dev DB is touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { try { readFileSync(resolve(dir, 'package.json')); return dir; } catch { dir = dirname(dir); } }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG126 = readFileSync(resolve(ROOT, 'app/server/db/migrations/126_mobile_evidence_requests.sql'), 'utf8');

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY);
           CREATE TABLE mk_trusted_sources (id TEXT PRIMARY KEY);
           CREATE TABLE mk_raw_documents (id TEXT PRIMARY KEY);
           CREATE TABLE mk_extracted_claims (id TEXT PRIMARY KEY);`);
  db.exec(`INSERT INTO mobile_device_profiles VALUES ('p1'); INSERT INTO mk_trusted_sources VALUES ('s1'); INSERT INTO mk_raw_documents VALUES ('d1'); INSERT INTO mk_extracted_claims VALUES ('c1');`);
  db.exec(MIG126);
  return db;
}
const BASE = { id: 'e1', profile_id: 'p1', field_key: 'min_wattage', semantic_group: 'charger_output_wattage', legacy_row_ids_json: '["r1"]', requested_source_tier: 'T1', reason: 'legacy_value_unproven', status: 'draft', request_fingerprint: 'fp1', requested_by: 'op', created_at: 't', updated_at: 't' };
function ins(db: DatabaseSync, o: Record<string, unknown>): void { const cols = Object.keys(o); db.prepare(`INSERT INTO mk_evidence_requests (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...Object.values(o) as never[]); }

test('MIG126-01 table + columns + FKs + indexes + triggers exist', () => {
  const db = freshDb();
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='mk_evidence_requests'`).get() as { n: number }).n, 1);
  const cols = (db.prepare(`PRAGMA table_info(mk_evidence_requests)`).all() as Array<{ name: string }>).map((c) => c.name);
  for (const c of ['id', 'profile_id', 'field_key', 'semantic_group', 'legacy_row_ids_json', 'requested_source_tier', 'reason', 'status', 'status_version', 'source_id', 'raw_document_id', 'claim_id', 'request_fingerprint', 'requested_by', 'created_at', 'updated_at', 'resolved_at', 'resolved_by', 'deferred_at', 'cancelled_at', 'cancellation_reason']) {
    assert.ok(cols.includes(c), `column ${c} present`);
  }
  const fks = db.prepare(`PRAGMA foreign_key_list(mk_evidence_requests)`).all() as Array<{ table: string; on_delete: string }>;
  assert.equal(fks.length, 4);
  assert.ok(fks.every((f) => f.on_delete === 'RESTRICT'), 'all FKs are RESTRICT (no CASCADE)');
  const trg = (db.prepare(`SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='mk_evidence_requests'`).all() as Array<{ name: string }>).map((t) => t.name);
  assert.ok(trg.includes('trg_mk_evreq_transition') && trg.includes('trg_mk_evreq_version'));
});

test('MIG126-02 closed status domain rejects an unknown status', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, status: 'bogus' }));
});
test('MIG126-03 source_id nullable in draft/requested', () => {
  const db = freshDb();
  ins(db, { ...BASE, id: 'e1', status: 'draft' });
  ins(db, { ...BASE, id: 'e2', status: 'requested', request_fingerprint: 'fp2' });
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_evidence_requests').get() as { n: number }).n, 2);
});
test('MIG126-04 source_attached requires source_id', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, status: 'source_attached' }));
  ins(db, { ...BASE, status: 'source_attached', source_id: 's1' });   // ok with source
});
test('MIG126-05 document_ingested requires raw_document_id', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, status: 'document_ingested', source_id: 's1' }));
});
test('MIG126-06 claim_created requires claim_id', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, status: 'claim_created', source_id: 's1', raw_document_id: 'd1' }));
});
test('MIG126-07 resolved requires resolved_at/by + claim', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, status: 'resolved', source_id: 's1', raw_document_id: 'd1', claim_id: 'c1' }));   // missing resolved_at/by
  ins(db, { ...BASE, status: 'resolved', source_id: 's1', raw_document_id: 'd1', claim_id: 'c1', resolved_at: 't', resolved_by: 'op' });
});
test('MIG126-08 cancelled requires timestamp + non-empty reason; deferred requires timestamp', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, id: 'e1', status: 'cancelled', cancelled_at: 't', cancellation_reason: '   ' }));
  assert.throws(() => ins(db, { ...BASE, id: 'e2', status: 'deferred', request_fingerprint: 'fp2' }));   // no deferred_at
  ins(db, { ...BASE, id: 'e3', status: 'cancelled', cancelled_at: 't', cancellation_reason: 'obsolete', request_fingerprint: 'fp3' });
});
test('MIG126-09 legacy_row_ids_json must be a JSON array', () => {
  const db = freshDb();
  assert.throws(() => ins(db, { ...BASE, id: 'e1', legacy_row_ids_json: 'not-json' }));
  assert.throws(() => ins(db, { ...BASE, id: 'e2', legacy_row_ids_json: '{"a":1}', request_fingerprint: 'fp2' }));
});
test('MIG126-10 partial unique blocks a duplicate OPEN fingerprint but allows one after closure', () => {
  const db = freshDb();
  ins(db, { ...BASE, id: 'e1', status: 'draft', request_fingerprint: 'dup' });
  assert.throws(() => ins(db, { ...BASE, id: 'e2', status: 'requested', request_fingerprint: 'dup' }), /UNIQUE|constraint/i);
  // close e1, then a new open request with the same fingerprint is allowed
  db.prepare(`UPDATE mk_evidence_requests SET status='cancelled', status_version=2, cancelled_at='t', cancellation_reason='x' WHERE id='e1'`).run();
  ins(db, { ...BASE, id: 'e3', status: 'draft', request_fingerprint: 'dup' });
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_evidence_requests WHERE request_fingerprint='dup'`).get() as { n: number }).n, 2);
});
test('MIG126-11 legal transitions pass; illegal transitions abort', () => {
  const db = freshDb();
  ins(db, { ...BASE, id: 'e1', status: 'draft' });
  db.prepare(`UPDATE mk_evidence_requests SET status='requested', status_version=2 WHERE id='e1'`).run();   // legal
  assert.throws(() => db.prepare(`UPDATE mk_evidence_requests SET status='resolved', status_version=3 WHERE id='e1'`).run(), /illegal/i);
  assert.throws(() => db.prepare(`UPDATE mk_evidence_requests SET status='claim_created', status_version=3 WHERE id='e1'`).run(), /illegal/i);
});
test('MIG126-12 a status change must bump status_version by exactly 1', () => {
  const db = freshDb();
  ins(db, { ...BASE, id: 'e1', status: 'draft' });
  assert.throws(() => db.prepare(`UPDATE mk_evidence_requests SET status='requested', status_version=1 WHERE id='e1'`).run(), /status_version/i);
  assert.throws(() => db.prepare(`UPDATE mk_evidence_requests SET status='requested', status_version=5 WHERE id='e1'`).run(), /status_version/i);
});
test('MIG126-13 foreign_key_check passes on a populated table', () => {
  const db = freshDb();
  ins(db, { ...BASE, id: 'e1', status: 'source_attached', source_id: 's1' });
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
