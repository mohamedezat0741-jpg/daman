import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16A schema guard for migration 124: the eight mk_* tables, the bidirectional evidence CHECK, the partial
// unique indexes, RESTRICT FKs, the four integrity triggers, the DEFERRED FKs, and the full provenance-replacement
// and conflict-resolution transactions (including rollback).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG124 = readFileSync(resolve(ROOT, 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(MIG124);
  return db;
}
const NOW = '2026-07-16T10:00:00.000Z';
function seedSource(db: DatabaseSync, id = 's1'): void {
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, created_by, created_at, updated_at) VALUES (?, 'Vendor', 'vendor-${id}', 'official_vendor', 'T0', 'u1', ?, ?)`).run(id, NOW, NOW);
}
function seedJob(db: DatabaseSync, id = 'j1', sourceId = 's1'): void {
  db.prepare(`INSERT INTO mk_acquisition_jobs (id, source_id, target_kind, target_ref, mode, status, created_by, created_at, updated_at) VALUES (?, ?, 'device_model', 'Galaxy A15', 'manual_paste', 'draft', 'u1', ?, ?)`).run(id, sourceId, NOW, NOW);
}
function seedDoc(db: DatabaseSync, id = 'd1', jobId = 'j1', sourceId = 's1', sha = 'a'.repeat(64)): void {
  db.prepare(`INSERT INTO mk_raw_documents (id, job_id, source_id, content_text, content_sha256, char_count, retrieved_at, capture_mode, parser_version, normalization_version, created_at) VALUES (?, ?, ?, 'battery 5000 mAh', ?, 16, ?, 'manual_paste', 'capture-1', 'evnorm-1', ?)`).run(id, jobId, sourceId, sha, NOW, NOW);
}
function seedClaim(db: DatabaseSync, id = 'c1', fp = 'fp1'): void {
  db.prepare(`INSERT INTO mk_extracted_claims (id, raw_document_id, job_id, claim_fingerprint, field_key, field_value_raw, evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset, evidence_match_method, extractor_kind, status, created_at)
              VALUES (?, 'd1', 'j1', ?, 'battery_mah', '5000', '5000 mAh', '5000 mah', 8, 16, 'exact', 'manual', 'pending', ?)`).run(id, fp, NOW);
}
function seeded(): DatabaseSync { const db = freshDb(); seedSource(db); seedJob(db); seedDoc(db); return db; }

test('1. the eight mk_* tables and the four triggers exist', () => {
  const db = freshDb();
  const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mk_%' ORDER BY name`).all() as Array<{ name: string }>).map((r) => r.name);
  assert.deepEqual(tables, ['mk_acquisition_jobs', 'mk_claim_conflicts', 'mk_embeddings', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_knowledge_audit_events', 'mk_raw_documents', 'mk_trusted_sources']);
  const triggers = (db.prepare(`SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name`).all() as Array<{ name: string }>).map((r) => r.name);
  assert.deepEqual(triggers, ['trg_mk_audit_no_delete', 'trg_mk_audit_no_update', 'trg_mk_rawdoc_immutable', 'trg_mk_sources_no_delete']);
});

test('2. bidirectional evidence CHECK: no hybrid states are possible', () => {
  const db = seeded();
  const ins = (method: string, status: string, start: number | null, end: number | null, fp: string) =>
    db.prepare(`INSERT INTO mk_extracted_claims (id, raw_document_id, job_id, claim_fingerprint, field_key, field_value_raw, evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset, evidence_match_method, extractor_kind, status, created_at)
                VALUES ('c-${fp}', 'd1', 'j1', '${fp}', 'battery_mah', '5000', 'q', 'q', ?, ?, ?, 'manual', ?, '${NOW}')`).run(start, end, method, status);
  // valid states
  ins('exact', 'pending', 0, 4, 'v1');
  ins('normalized', 'approved', 2, 9, 'v2');
  ins('not_found', 'technical_rejected', null, null, 'v3');
  ins('ambiguous', 'technical_rejected', null, null, 'v4');
  // hybrid states must all fail
  assert.throws(() => ins('exact', 'technical_rejected', 0, 4, 'h1'), /CHECK/i, 'verified evidence cannot be technical_rejected');
  assert.throws(() => ins('exact', 'pending', null, null, 'h2'), /CHECK/i, 'verified evidence requires offsets');
  assert.throws(() => ins('exact', 'pending', 5, 5, 'h3'), /CHECK/i, 'end must be > start');
  assert.throws(() => ins('not_found', 'pending', null, null, 'h4'), /CHECK/i, 'unverified evidence must be technical_rejected');
  assert.throws(() => ins('ambiguous', 'technical_rejected', 0, 4, 'h5'), /CHECK/i, 'unverified evidence must have NULL offsets');
});

test('3. raw-document immutability trigger: evidential fields blocked, curation fields allowed', () => {
  const db = seeded();
  // curation updates allowed
  db.prepare(`UPDATE mk_raw_documents SET source_title='عنوان', language='ar', region='EG', retention_state='purgeable', license_note='ok' WHERE id='d1'`).run();
  // each evidential field blocked
  for (const [col, val] of [
    ['content_text', "'changed'"], ['content_sha256', `'${'b'.repeat(64)}'`], ['job_id', "'j1'"],
    ['capture_mode', "'local_file'"], ['retrieved_at', "'2026-01-01T00:00:00.000Z'"],
    ['parser_version', "'capture-2'"], ['normalization_version', "'evnorm-2'"], ['char_count', '99'],
    ['source_ref', "'ref'"], ['published_at', "'2026-01-01'"],
  ] as const) {
    if (col === 'job_id') { seedJob(db, 'j2'); assert.throws(() => db.prepare(`UPDATE mk_raw_documents SET job_id='j2' WHERE id='d1'`).run(), /immutable/i, 'job_id immutable'); continue; }
    assert.throws(() => db.prepare(`UPDATE mk_raw_documents SET ${col}=${val} WHERE id='d1'`).run(), /immutable/i, `${col} must be immutable`);
  }
});

test('4. knowledge audit is append-only at the SQL level (UPDATE and DELETE abort)', () => {
  const db = freshDb();
  db.prepare(`INSERT INTO mk_knowledge_audit_events (id, entity_kind, event_type, created_at) VALUES ('a1', 'platform', 'x', ?)`).run(NOW);
  assert.throws(() => db.prepare(`UPDATE mk_knowledge_audit_events SET event_type='y' WHERE id='a1'`).run(), /append-only/i);
  assert.throws(() => db.prepare(`DELETE FROM mk_knowledge_audit_events WHERE id='a1'`).run(), /append-only/i);
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_knowledge_audit_events`).get() as { n: number }).n, 1);
});

test('5. trusted sources can never be hard-deleted; normalized identity is unique', () => {
  const db = freshDb();
  seedSource(db, 's1');
  assert.throws(() => db.prepare(`DELETE FROM mk_trusted_sources WHERE id='s1'`).run(), /cannot be deleted/i);
  // normalized-name uniqueness
  assert.throws(() => db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, created_by, created_at, updated_at) VALUES ('s2', 'VENDOR  ', 'vendor-s1', 'official_vendor', 'T0', 'u1', '${NOW}', '${NOW}')`).run(), /UNIQUE/i);
  // normalized-domain uniqueness allows NULLs (manual sources)
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, base_domain_normalized, created_by, created_at, updated_at) VALUES ('s3', 'D1', 'd1', 'industry_db', 'T1', 'example.com', 'u1', '${NOW}', '${NOW}')`).run();
  assert.throws(() => db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, base_domain_normalized, created_by, created_at, updated_at) VALUES ('s4', 'D2', 'd2', 'industry_db', 'T1', 'example.com', 'u1', '${NOW}', '${NOW}')`).run(), /UNIQUE/i);
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, created_by, created_at, updated_at) VALUES ('s5', 'M1', 'm1', 'manual_expert', 'T3', 'u1', '${NOW}', '${NOW}')`).run();
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, created_by, created_at, updated_at) VALUES ('s6', 'M2', 'm2', 'manual_expert', 'T3', 'u1', '${NOW}', '${NOW}')`).run();
});

test('6. RESTRICT FKs: a document with claims cannot be deleted; capture idempotency is unique', () => {
  const db = seeded();
  seedClaim(db);
  assert.throws(() => db.prepare(`DELETE FROM mk_raw_documents WHERE id='d1'`).run(), /FOREIGN KEY/i, 'claims protect their document');
  assert.throws(() => seedDoc(db, 'd2', 'j1', 's1', 'a'.repeat(64)), /UNIQUE/i, 'same source+sha cannot be captured twice');
});

test('7. provenance invariants: one current row per field; version unique; supersede shape enforced', () => {
  const db = seeded();
  seedClaim(db, 'c1', 'fp1');
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES ('p1', 'device_profile', 'e1', 'battery_mah', 'c1', 1, 'u1', '${NOW}', 1)`).run();
  // second current row for the same field must fail (partial unique index)
  seedClaim(db, 'c2', 'fp2');
  assert.throws(() => db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES ('p2', 'device_profile', 'e1', 'battery_mah', 'c2', 2, 'u1', '${NOW}', 1)`).run(), /UNIQUE/i);
  // is_current=1 with superseded_by must fail; is_current=0 without superseded_by must fail
  assert.throws(() => db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current, superseded_by_provenance_id) VALUES ('p3', 'device_profile', 'e2', 'battery_mah', 'c1', 1, 'u1', '${NOW}', 1, 'p1')`).run(), /CHECK/i);
  assert.throws(() => db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES ('p4', 'device_profile', 'e3', 'battery_mah', 'c1', 1, 'u1', '${NOW}', 0)`).run(), /CHECK/i);
  // free-text entity kinds are rejected
  assert.throws(() => db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES ('p5', 'some_table', 'e4', 'battery_mah', 'c1', 1, 'u1', '${NOW}', 1)`).run(), /CHECK/i);
});

test('8. DEFERRED FK: the full provenance replacement transaction works, and rollback restores everything', () => {
  const db = seeded();
  seedClaim(db, 'c1', 'fp1');
  seedClaim(db, 'c2', 'fp2');
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES ('p1', 'device_profile', 'e1', 'battery_mah', 'c1', 1, 'u1', '${NOW}', 1)`).run();

  // the replacement transaction: link old -> NEW ID BEFORE the new row exists (deferred FK allows it)
  db.exec('BEGIN');
  db.prepare(`UPDATE mk_fact_provenance SET is_current = 0, superseded_by_provenance_id = 'p2' WHERE id = 'p1'`).run();
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES ('p2', 'device_profile', 'e1', 'battery_mah', 'c2', 2, 'u1', '${NOW}', 1)`).run();
  db.exec('COMMIT');

  const rows = JSON.parse(JSON.stringify(db.prepare(`SELECT id, is_current AS c, superseded_by_provenance_id AS s, fact_version AS v FROM mk_fact_provenance ORDER BY fact_version`).all())) as Array<{ id: string; c: number; s: string | null; v: number }>;
  assert.deepEqual(rows, [{ id: 'p1', c: 0, s: 'p2', v: 1 }, { id: 'p2', c: 1, s: null, v: 2 }]);
  assert.equal((db.prepare(`SELECT COUNT(*) n FROM mk_fact_provenance WHERE entity_kind='device_profile' AND entity_id='e1' AND field_key='battery_mah' AND is_current=1`).get() as { n: number }).n, 1, 'exactly one current row');

  // failure inside the transaction => FULL rollback (deferred FK violation surfaces at COMMIT)
  db.exec('BEGIN');
  db.prepare(`UPDATE mk_fact_provenance SET is_current = 0, superseded_by_provenance_id = 'p3-missing' WHERE id = 'p2'`).run();
  assert.throws(() => db.exec('COMMIT'), /FOREIGN KEY/i, 'dangling supersede pointer must fail at commit');
  try { db.exec('ROLLBACK'); } catch { /* commit already rolled back */ }
  const p2 = JSON.parse(JSON.stringify(db.prepare(`SELECT is_current AS c, superseded_by_provenance_id AS s FROM mk_fact_provenance WHERE id='p2'`).get())) as { c: number; s: string | null };
  assert.deepEqual(p2, { c: 1, s: null }, 'rollback restored the current row untouched');
});

test('9. conflicts: one open conflict per group; resolve-inside-a-transaction works (deferred winning FK)', () => {
  const db = seeded();
  seedClaim(db, 'c1', 'fp1');
  db.prepare(`INSERT INTO mk_claim_conflicts (id, group_key, status, detected_at) VALUES ('k1', 'm1|battery_mah|global', 'open', '${NOW}')`).run();
  assert.throws(() => db.prepare(`INSERT INTO mk_claim_conflicts (id, group_key, status, detected_at) VALUES ('k2', 'm1|battery_mah|global', 'open', '${NOW}')`).run(), /UNIQUE/i, 'one open conflict per group');
  // resolved requires winner + resolver + time
  assert.throws(() => db.prepare(`UPDATE mk_claim_conflicts SET status='resolved' WHERE id='k1'`).run(), /CHECK/i);
  // create + resolve inside one transaction
  db.exec('BEGIN');
  db.prepare(`INSERT INTO mk_claim_conflicts (id, group_key, status, detected_at) VALUES ('k3', 'm1|chipset|global', 'open', '${NOW}')`).run();
  db.prepare(`UPDATE mk_claim_conflicts SET status='resolved', winning_claim_id='c1', resolved_by='u1', resolved_at='${NOW}' WHERE id='k3'`).run();
  db.exec('COMMIT');
  const k3 = JSON.parse(JSON.stringify(db.prepare(`SELECT status AS s, winning_claim_id AS w FROM mk_claim_conflicts WHERE id='k3'`).get())) as { s: string; w: string };
  assert.deepEqual(k3, { s: 'resolved', w: 'c1' });
});

test('10. migration 124 is additive only: no ALTER/DROP and no reference to existing tables', () => {
  assert.doesNotMatch(MIG124, /ALTER\s+TABLE/i, 'no ALTER');
  assert.doesNotMatch(MIG124, /DROP\s+TABLE/i, 'no DROP');
  for (const t of ['mobile_device_profiles', 'mobile_knowledge_source_suppliers', 'mobile_knowledge_source_template_audit', 'products', 'sales', 'cashbox']) {
    assert.ok(!MIG124.includes(t), `124 must not touch existing table: ${t}`);
  }
  const creates = MIG124.match(/CREATE TABLE IF NOT EXISTS mk_/g) ?? [];
  assert.equal(creates.length, 8, 'exactly eight new tables');
});
