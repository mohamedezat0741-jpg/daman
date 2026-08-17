import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeRepository, type SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeImportService } from '../mobile-knowledge-import.service.js';

// Phase MKI-4B functional tests. Hermetic: every test runs against a fresh in-memory node:sqlite DB seeded with
// a compact device registry + migration 121. NO real/dev DB is touched, no network, no filesystem, no product/
// stock/price mutation. Proves preview is read-only, approve is the only writer, dedup reuses device_models, and
// images/sources are stored as references.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-import-service test');
}
const ROOT = repoRoot();
const MIGRATION_121 = readFileSync(resolve(ROOT, 'app/server/db/migrations/121_mobile_knowledge_foundation.sql'), 'utf8');

// A compact but faithful device registry (the columns the repository actually writes) + migration 121.
function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE device_brands (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_families (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, family_id TEXT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, release_year INTEGER NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_aliases (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, alias TEXT NOT NULL, normalized_alias TEXT NOT NULL, alias_type TEXT NOT NULL DEFAULT 'market');
    CREATE TABLE device_variants (id TEXT PRIMARY KEY, model_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, specs_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE products (id TEXT PRIMARY KEY, sku TEXT);
  `);
  db.exec(MIGRATION_121);
  return db;
}
const count = (db: DatabaseSync, table: string): number => (db.prepare(`SELECT COUNT(*) c FROM ${table}`).get() as { c: number }).c;

const SAMPLE = [{
  brand: 'Samsung', model: 'Galaxy A15', os: 'Android 14', chipset: 'Helio G99', ram: '4/6/8', storage: '128/256',
  battery: '5000mAh', charging: '25W', rear_camera: '50MP', display_size: '6.5"', release_year: '2023',
  nfc: 'yes', aliases: 'A15,سامسونج A15', image_url: 'https://example.test/a15.jpg', source_url: 'https://example.test/a15',
}];

function makeService(db: DatabaseSync): MobileKnowledgeImportService {
  return new MobileKnowledgeImportService(new MobileKnowledgeRepository(db as unknown as SqliteHandle));
}

test('analyzeImportSession is READ-ONLY (no DB writes)', () => {
  const db = freshDb();
  const svc = makeService(db);
  const res = svc.analyzeImportSession({ sourceName: 'unit', json: SAMPLE });
  assert.equal(res.summary.total, 1);
  assert.equal(res.rows[0].device.model, 'Galaxy A15');
  assert.equal(count(db, 'device_models'), 0, 'analyze must not write device_models');
  assert.equal(count(db, 'mobile_device_profiles'), 0, 'analyze must not write profiles');
  assert.ok(svc.hasSession(res.sessionId), 'preview session must be cached');
});

test('approveImportSession requires an explicit approve flag and actor', () => {
  const db = freshDb();
  const svc = makeService(db);
  const { sessionId } = svc.analyzeImportSession({ json: SAMPLE });
  assert.throws(() => svc.approveImportSession({ sessionId, actorUserId: 'u1', approve: false }), /explicit approve/);
  assert.throws(() => svc.approveImportSession({ sessionId, actorUserId: '', approve: true }), /actorUserId/);
  assert.equal(count(db, 'mobile_device_profiles'), 0, 'no persistence without a valid approve');
});

test('unknown / expired sessions are rejected', () => {
  const db = freshDb();
  const svc = makeService(db);
  assert.throws(() => svc.approveImportSession({ sessionId: 'nope', actorUserId: 'u1', approve: true }), /unknown_or_expired_session/);
  const { sessionId } = svc.analyzeImportSession({ json: SAMPLE, nowMs: 0 });
  assert.throws(() => svc.approveImportSession({ sessionId, actorUserId: 'u1', approve: true, nowMs: 16 * 60 * 1000 }), /unknown_or_expired_session/);
});

test('approveImportSession persists into the device registry + mobile knowledge tables', () => {
  const db = freshDb();
  const svc = makeService(db);
  const { sessionId } = svc.analyzeImportSession({ sourceName: 'unit', json: SAMPLE });
  const result = svc.approveImportSession({ sessionId, actorUserId: 'u1', approve: true });
  assert.equal(result.created, 1);
  assert.equal(count(db, 'device_brands'), 1);
  assert.equal(count(db, 'device_models'), 1);
  assert.equal(count(db, 'mobile_device_profiles'), 1);
  assert.ok(count(db, 'device_aliases') >= 1, 'aliases reused into device_aliases');
  // profile is keyed to the canonical device_models row (reuse, not a parallel identity).
  const profile = db.prepare(`SELECT p.device_model_id, m.name FROM mobile_device_profiles p JOIN device_models m ON m.id = p.device_model_id`).get() as { device_model_id: string; name: string };
  assert.equal(profile.name, 'Galaxy A15');
  assert.ok(profile.device_model_id, 'profile must reference a device_models id');
});

test('duplicate model REUSES device_models instead of creating a parallel identity', () => {
  const db = freshDb();
  const svc = makeService(db);
  const first = svc.analyzeImportSession({ json: SAMPLE });
  svc.approveImportSession({ sessionId: first.sessionId, actorUserId: 'u1', approve: true });
  // Re-import the same device: analyze flags it as an existing-registry duplicate, approve skips it.
  const second = svc.analyzeImportSession({ json: SAMPLE });
  assert.ok(second.rows[0].duplicateOf, 're-imported device must be flagged duplicate');
  const r2 = svc.approveImportSession({ sessionId: second.sessionId, actorUserId: 'u1', approve: true });
  assert.equal(r2.created, 0);
  assert.equal(r2.skippedDuplicates, 1);
  assert.equal(count(db, 'device_models'), 1, 'no duplicate device_models created');
  assert.equal(count(db, 'mobile_device_profiles'), 1, 'no duplicate profile created');
});

test('images and sources are stored as REFERENCES (image_url/source_url, local_path NULL), no products mutation', () => {
  const db = freshDb();
  const svc = makeService(db);
  const { sessionId } = svc.analyzeImportSession({ json: SAMPLE });
  svc.approveImportSession({ sessionId, actorUserId: 'u1', approve: true });
  const img = db.prepare(`SELECT image_url, local_path, license_status FROM mobile_device_images LIMIT 1`).get() as { image_url: string; local_path: string | null; license_status: string };
  assert.equal(img.image_url, 'https://example.test/a15.jpg');
  assert.equal(img.local_path, null, 'no image download/copy — local_path stays NULL');
  assert.ok(['unknown', 'allowed', 'user_uploaded', 'manual'].includes(img.license_status));
  assert.ok(count(db, 'mobile_device_sources') >= 1, 'source attribution stored');
  assert.equal(count(db, 'products'), 0, 'no product creation/mutation');
});

test('rejectImportSession drops the preview and blocks later approve; no DB mutation', () => {
  const db = freshDb();
  const svc = makeService(db);
  const { sessionId } = svc.analyzeImportSession({ json: SAMPLE });
  assert.deepEqual(svc.rejectImportSession({ sessionId }), { rejected: true });
  assert.ok(!svc.hasSession(sessionId));
  assert.throws(() => svc.approveImportSession({ sessionId, actorUserId: 'u1', approve: true }), /unknown_or_expired_session/);
  assert.equal(count(db, 'mobile_device_profiles'), 0);
});
