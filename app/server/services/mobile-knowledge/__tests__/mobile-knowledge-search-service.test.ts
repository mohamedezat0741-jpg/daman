import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { MobileKnowledgeSearchRepository } from '../mobile-knowledge-search.repository.js';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeSearchService } from '../mobile-knowledge-search.service.js';
import { normalizeName } from '../mobile-knowledge-normalize.js';

// Phase MKI-5A functional tests. Hermetic: fresh in-memory node:sqlite DB seeded with a compact device registry
// + migration 121, then a few known phones. No real DB, no network, no writes during search.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIGRATION_121 = readFileSync(resolve(ROOT, 'app/server/db/migrations/121_mobile_knowledge_foundation.sql'), 'utf8');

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

function seedDevice(db: DatabaseSync, d: { brand: string; model: string; aliases: string[]; year: number; chipset: string; imageUrl?: string }) {
  let brand = db.prepare(`SELECT id FROM device_brands WHERE normalized_name = ?`).get(normalizeName(d.brand)) as { id: string } | undefined;
  if (!brand) { const id = randomUUID(); db.prepare(`INSERT INTO device_brands (id, name, normalized_name) VALUES (?, ?, ?)`).run(id, d.brand, normalizeName(d.brand)); brand = { id }; }
  const modelId = randomUUID();
  db.prepare(`INSERT INTO device_models (id, brand_id, name, normalized_name, release_year) VALUES (?, ?, ?, ?, ?)`).run(modelId, brand.id, d.model, normalizeName(d.model), d.year);
  for (const a of d.aliases) db.prepare(`INSERT INTO device_aliases (id, device_model_id, alias, normalized_alias) VALUES (?, ?, ?, ?)`).run(randomUUID(), modelId, a, normalizeName(a));
  const profileId = randomUUID();
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, os, chipset, display_size, battery_capacity, charging_watts, rear_camera_summary, network_summary, confidence_score) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(profileId, modelId, 'Android 14', d.chipset, '6.5"', '5000mAh', '25W', '50MP', '4G', 0.8);
  if (d.imageUrl) db.prepare(`INSERT INTO mobile_device_images (id, mobile_device_profile_id, image_url, image_type, license_status) VALUES (?, ?, ?, 'source', 'unknown')`).run(randomUUID(), profileId, d.imageUrl);
  db.prepare(`INSERT INTO mobile_device_sources (id, mobile_device_profile_id, source_name, source_type, confidence_score) VALUES (?, ?, 'unit', 'manual', 0.6)`).run(randomUUID(), profileId);
  return { modelId, profileId };
}

function seededDb(): DatabaseSync {
  const db = freshDb();
  seedDevice(db, { brand: 'Apple', model: 'iPhone 13', aliases: ['ايفون 13', 'iphone 13'], year: 2021, chipset: 'A15', imageUrl: 'https://example.test/iphone13.jpg' });
  seedDevice(db, { brand: 'Samsung', model: 'Galaxy A15', aliases: ['A15', 'سامسونج A15'], year: 2023, chipset: 'Helio G99' });
  seedDevice(db, { brand: 'Xiaomi', model: 'Redmi Note 13', aliases: ['ريدمي نوت 13', 'Redmi Note 13'], year: 2024, chipset: 'Snapdragon 685' });
  return db;
}
function svc(db: DatabaseSync): MobileKnowledgeSearchService {
  return new MobileKnowledgeSearchService(new MobileKnowledgeSearchRepository(db as unknown as SqliteHandle));
}
const total = (db: DatabaseSync) => ({
  models: (db.prepare(`SELECT COUNT(*) c FROM device_models`).get() as { c: number }).c,
  aliases: (db.prepare(`SELECT COUNT(*) c FROM device_aliases`).get() as { c: number }).c,
  profiles: (db.prepare(`SELECT COUNT(*) c FROM mobile_device_profiles`).get() as { c: number }).c,
});

test('exact English search finds the device', () => {
  const db = seededDb();
  const r = svc(db).searchDevices({ query: 'iPhone 13' });
  assert.ok(r.results.length >= 1);
  assert.equal(r.results[0].model, 'iPhone 13');
  assert.equal(r.results[0].matchType, 'exact');
});

test('Arabic alias search finds the device', () => {
  const db = seededDb();
  const r = svc(db).searchDevices({ query: 'ايفون 13' });
  assert.equal(r.results[0]?.model, 'iPhone 13');
  assert.equal(r.results[0]?.matchType, 'alias');
  assert.ok(r.results[0]?.explanation.length > 0);
});

test('partial / short-alias search finds the device', () => {
  const db = seededDb();
  const a15 = svc(db).searchDevices({ query: 'A15' });
  assert.ok(a15.results.some((x) => x.model === 'Galaxy A15'));
  const note = svc(db).searchDevices({ query: 'note 13' });
  assert.ok(note.results.some((x) => x.model === 'Redmi Note 13'));
});

test('Arabic brand+model search matches (سامسونج A15 / ريدمي نوت 13)', () => {
  const db = seededDb();
  assert.ok(svc(db).searchDevices({ query: 'سامسونج A15' }).results.some((x) => x.model === 'Galaxy A15'));
  assert.ok(svc(db).searchDevices({ query: 'ريدمي نوت 13' }).results.some((x) => x.model === 'Redmi Note 13'));
});

test('getDeviceProfile returns specs, images, sources (references only)', () => {
  const db = seededDb();
  const s = svc(db);
  const hit = s.searchDevices({ query: 'iphone 13', includeImages: true }).results[0];
  const profile = s.getDeviceProfile({ deviceModelId: hit.deviceModelId });
  assert.ok(profile);
  assert.equal(profile!.model, 'iPhone 13');
  assert.equal((profile!.specs as { chipset: string }).chipset, 'A15');
  assert.equal(profile!.imageReferences[0].imageUrl, 'https://example.test/iphone13.jpg');
  assert.ok(profile!.sourceReferences.length >= 1);
  assert.equal(profile!.linkedProductsCount, 0);
});

test('search returns image URLs as references only', () => {
  const db = seededDb();
  const r = svc(db).searchDevices({ query: 'iphone 13', includeImages: true });
  const img = r.results[0].imageReferences?.[0];
  assert.ok(img && img.imageUrl?.startsWith('http'));
  assert.equal(img!.licenseStatus, 'unknown');
});

test('search performs NO DB writes', () => {
  const db = seededDb();
  const before = total(db);
  const s = svc(db);
  s.searchDevices({ query: 'iphone' });
  s.searchDevices({ query: 'ايفون 13' });
  s.getDeviceProfile({ query: undefined as never, deviceModelId: s.searchDevices({ query: 'A15' }).results[0].deviceModelId } as never);
  s.suggestSimilarDevices({ deviceModelId: s.searchDevices({ query: 'iphone 13' }).results[0].deviceModelId });
  assert.deepEqual(total(db), before, 'row counts must be unchanged after searches');
});

test('empty / whitespace query returns empty safely; limit is enforced', () => {
  const db = seededDb();
  assert.deepEqual(svc(db).searchDevices({ query: '' }).results, []);
  assert.deepEqual(svc(db).searchDevices({ query: '   ' }).results, []);
  const limited = svc(db).searchDevices({ query: '1', limit: 1 });
  assert.ok(limited.results.length <= 1);
});

test('suggestSimilarDevices returns same-brand/chipset devices, read-only', () => {
  const db = seededDb();
  seedDevice(db, { brand: 'Samsung', model: 'Galaxy A25', aliases: ['A25'], year: 2024, chipset: 'Exynos 1280' });
  const s = svc(db);
  const a15 = s.searchDevices({ query: 'Galaxy A15' }).results[0];
  const sim = s.suggestSimilarDevices({ deviceModelId: a15.deviceModelId });
  assert.ok(sim.results.some((x) => x.model === 'Galaxy A25' && x.reason === 'same brand'));
});
