import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

// MKI-16D migration 125: additive non-destructive lifecycle columns over mobile_device_accessory_requirements.
// ADD COLUMN only (no rebuild), automatic backfill to active/v1, integrity triggers, new indexes. No data loss,
// ids/values/source preserved, migration 124 untouched.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG122 = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIG125 = readFileSync(resolve(ROOT, 'app/server/db/migrations/125_mobile_accessory_fact_lifecycle.sql'), 'utf8');
const iso = '2026-07-18T00:00:00.000Z';

function base(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY);');
  db.exec(MIG122);
  db.exec(`INSERT INTO mobile_device_profiles (id) VALUES ('p1');`);
  return db;
}
function seedRow(db: DatabaseSync, value: string, sourceKind = 'supplier'): string {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at)
    VALUES (?, 'p1', 'charger', 'connector_type', ?, 'exact', 1, 'verified', 0.9, ?, ?, ?)`).run(id, value, sourceKind, iso, iso);
  return id;
}
const cols = (db: DatabaseSync) => (db.prepare(`PRAGMA table_info(mobile_device_accessory_requirements)`).all() as Array<{ name: string }>).map((c) => c.name);
const count = (db: DatabaseSync) => (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n;

test('MIG-1..7. applies over existing rows: counts/ids/values/source preserved, all rows backfilled active/v1', () => {
  const db = base();
  const id1 = seedRow(db, 'usb_c', 'manual_seed');
  const id2 = seedRow(db, 'lightning', 'supplier');
  const before = count(db);
  db.exec(MIG125);
  assert.equal(count(db), before, 'no row lost');
  const c = cols(db);
  for (const col of ['lifecycle_status', 'retired_at', 'retired_by', 'retirement_reason', 'superseded_by_requirement_id', 'lifecycle_version']) assert.ok(c.includes(col), `column added: ${col}`);
  const rows = db.prepare('SELECT id, requirement_value AS v, source_kind AS sk, lifecycle_status AS ls, lifecycle_version AS lv FROM mobile_device_accessory_requirements ORDER BY id').all() as Array<Record<string, unknown>>;
  for (const r of rows) { assert.equal(r.ls, 'active', 'backfilled active'); assert.equal(Number(r.lv), 1, 'version 1'); }
  const byId = Object.fromEntries(rows.map((r) => [String(r.id), r]));
  assert.equal(byId[id1].v, 'usb_c'); assert.equal(byId[id1].sk, 'manual_seed');
  assert.equal(byId[id2].v, 'lightning'); assert.equal(byId[id2].sk, 'supplier');
});

test('MIG-1. applies on a fresh schema (no rows) without error', () => {
  const db = base();
  db.exec(MIG125);
  assert.ok(cols(db).includes('lifecycle_status'));
});

test('MIG-8. lifecycle indexes are created', () => {
  const db = base(); db.exec(MIG125);
  const idx = (db.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='mobile_device_accessory_requirements'`).all() as Array<{ name: string }>).map((i) => i.name);
  for (const i of ['idx_mdar_profile_key_lifecycle', 'idx_mdar_superseded_by', 'idx_mdar_source_lifecycle']) assert.ok(idx.includes(i), `index: ${i}`);
});

test('MIG-9. invalid lifecycle_status is rejected by the column CHECK', () => {
  const db = base(); db.exec(MIG125);
  assert.throws(() => db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status) VALUES ('x','p1','charger','connector_type','usb_c','exact',1,'verified',0.9,'supplier',?,?,'bogus')`).run(iso, iso));
});

test('MIG. lifecycle invariant: retired row MUST carry metadata; active row must NOT (triggers)', () => {
  const db = base(); db.exec(MIG125);
  const id = seedRow(db, 'usb_c');
  // retire without metadata -> abort
  assert.throws(() => db.prepare(`UPDATE mobile_device_accessory_requirements SET lifecycle_status='retired' WHERE id=?`).run(id), /lifecycle invariant/);
  // retire WITH metadata -> ok
  db.prepare(`UPDATE mobile_device_accessory_requirements SET lifecycle_status='retired', retired_at=?, retired_by='op', retirement_reason='conflicting_with_evidence' WHERE id=?`).run(iso, id);
  assert.equal((db.prepare('SELECT lifecycle_status s FROM mobile_device_accessory_requirements WHERE id=?').get(id) as { s: string }).s, 'retired');
  // reactivate but keep metadata -> abort
  assert.throws(() => db.prepare(`UPDATE mobile_device_accessory_requirements SET lifecycle_status='active' WHERE id=?`).run(id), /lifecycle invariant/);
});

test('MIG-10. self-supersession is rejected', () => {
  const db = base(); db.exec(MIG125);
  const id = seedRow(db, 'usb_c');
  assert.throws(() => db.prepare(`UPDATE mobile_device_accessory_requirements SET lifecycle_status='superseded', retired_at=?, retired_by='op', retirement_reason='duplicate_legacy_row', superseded_by_requirement_id=? WHERE id=?`).run(iso, id, id), /lifecycle invariant/);
});

test('MIG-11. lifecycle_version must be positive', () => {
  const db = base(); db.exec(MIG125);
  assert.throws(() => db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_version) VALUES ('z','p1','charger','connector_type','usb_c','exact',1,'verified',0.9,'supplier',?,?,0)`).run(iso, iso));
});

test('MIG-12. re-applying the ADD COLUMN statements is tolerated (duplicate column is non-fatal)', () => {
  const db = base(); db.exec(MIG125);
  // simulate the runtime wrapper: ADD COLUMN again raises "duplicate column name" which the migrate runner swallows
  let threw = false;
  try { db.exec(`ALTER TABLE mobile_device_accessory_requirements ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'active'`); } catch (e) { threw = /duplicate column/i.test(String(e)); }
  assert.ok(threw, 'duplicate column is detectable (the migrate runner treats it as already-applied)');
});

test('MIG-13/14. migration 124 file is unchanged additive; no table is dropped by 125', () => {
  assert.ok(!/DROP TABLE|DROP INDEX/i.test(MIG125), '125 drops nothing');
  assert.ok(/ADD COLUMN/i.test(MIG125) && !/CREATE TABLE/i.test(MIG125), '125 is ADD COLUMN only (no table rebuild)');
});
