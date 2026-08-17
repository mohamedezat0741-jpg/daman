import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeRepository, type SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeImportService } from '../mobile-knowledge-import.service.js';
import { MobileKnowledgeSearchRepository } from '../mobile-knowledge-search.repository.js';
import { MobileKnowledgeSearchService } from '../mobile-knowledge-search.service.js';

// Phase MKI-7B: starter data pack safety + importer compatibility. The JSON must be knowledge-only (no price/
// stock/product/sale fields, images as references only), and it must import cleanly through the existing
// importer and be searchable — proven hermetically against an in-memory DB (never the real DB, no network).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const STARTER = 'docs/mobile-knowledge/mobile-knowledge-starter-data.json';
const rawText = readFileSync(resolve(ROOT, STARTER), 'utf8');
const devices = JSON.parse(rawText) as Array<Record<string, unknown>>;
const MIGRATION_121 = readFileSync(resolve(ROOT, 'app/server/db/migrations/121_mobile_knowledge_foundation.sql'), 'utf8');

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE device_brands (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_families (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, family_id TEXT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, release_year INTEGER NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_aliases (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, alias TEXT NOT NULL, normalized_alias TEXT NOT NULL, alias_type TEXT DEFAULT 'market');
    CREATE TABLE device_variants (id TEXT PRIMARY KEY, model_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, specs_json TEXT DEFAULT '{}', status TEXT DEFAULT 'active');
    CREATE TABLE products (id TEXT PRIMARY KEY, sku TEXT);
  `);
  db.exec(MIGRATION_121);
  return db;
}

test('A. starter pack has a healthy count of knowledge-only devices', () => {
  assert.ok(existsSync(resolve(ROOT, STARTER)), 'starter data file missing');
  assert.ok(devices.length >= 10 && devices.length <= 20, `expected 10-20 devices, got ${devices.length}`);
  for (const d of devices) { assert.ok(d.brand && d.model, 'each device needs brand + model'); }
});

test('B. no price / cost / stock / product / supplier / sale / purchase fields anywhere', () => {
  const forbiddenKey = /^(price|cost|retail|wholesale|msrp|stock|qty|quantity|product_?id|sku|barcode|supplier_?id|sale|purchase|discount|cashbox|inventory|pos|whatsapp|campaign|telegram|coupon)/i;
  for (const d of devices) {
    for (const key of Object.keys(d)) {
      assert.ok(!forbiddenKey.test(key), `starter device carries a forbidden field: ${key}`);
    }
  }
  // Belt-and-braces on the raw text too.
  assert.doesNotMatch(rawText, /"(price|cost|retail|wholesale|stock|qty|quantity|product_?id|supplier_?id|barcode)"\s*:/i, 'no price/stock/product/supplier keys in the raw JSON');
});

test('C. images are references only (no local paths / data URIs); no scraping/network artifacts', () => {
  for (const d of devices) {
    const img = d.image_url ?? d.imageUrl ?? d.image;
    if (img != null) {
      const s = String(img);
      assert.ok(/^https?:\/\//i.test(s), `image must be a URL reference: ${s}`);
      assert.ok(!/^data:|^file:|\\|\/Users\/|C:\\/i.test(s), 'image must not be a local path / data URI');
    }
  }
  assert.doesNotMatch(rawText, /mobizil|gsmarena|data:image|localFile|download/i, 'starter data must carry no scraping/download artifacts');
});

test('D. the starter pack imports cleanly through the existing importer (in-memory)', () => {
  const db = freshDb();
  const importSvc = new MobileKnowledgeImportService(new MobileKnowledgeRepository(db as unknown as SqliteHandle));
  const analysis = importSvc.analyzeImportSession({ sourceName: 'manual-starter-pack', json: devices });
  assert.equal(analysis.summary.total, devices.length);
  assert.equal(analysis.summary.duplicates, 0, 'starter pack should have no in-batch duplicates');
  const result = importSvc.approveImportSession({ sessionId: analysis.sessionId, actorUserId: 'test', approve: true });
  assert.equal(result.created, devices.length, 'every device should create a profile');
  assert.equal((db.prepare('SELECT COUNT(*) c FROM mobile_device_profiles').get() as { c: number }).c, devices.length);
  assert.equal((db.prepare('SELECT COUNT(*) c FROM products').get() as { c: number }).c, 0, 'import must create no products');
});

test('E. after import, search returns results and exposes a mobileProfileId; linkedProductsCount is 0', () => {
  const db = freshDb();
  const importSvc = new MobileKnowledgeImportService(new MobileKnowledgeRepository(db as unknown as SqliteHandle));
  const analysis = importSvc.analyzeImportSession({ sourceName: 'manual-starter-pack', json: devices });
  importSvc.approveImportSession({ sessionId: analysis.sessionId, actorUserId: 'test', approve: true });

  const search = new MobileKnowledgeSearchService(new MobileKnowledgeSearchRepository(db as unknown as SqliteHandle));
  assert.ok(search.searchDevices({ query: 'A15' }).results.length >= 1, 'search "A15" must return results');
  assert.ok(search.searchDevices({ query: 'Samsung' }).results.length >= 3, 'search "Samsung" must return several results');
  const iphone = search.searchDevices({ query: 'iphone 13' }).results[0];
  assert.ok(iphone && iphone.mobileProfileId, 'search must expose a mobileProfileId');
  const profile = search.getDeviceProfile({ mobileProfileId: iphone.mobileProfileId! });
  assert.ok(profile);
  assert.equal(profile!.linkedProductsCount, 0, 'linkedProductsCount must be 0 until an explicit link');
  // Arabic search works too.
  assert.ok(search.searchDevices({ query: 'ايفون 13' }).results.length >= 1, 'Arabic "ايفون 13" must resolve');
});

// Phase MKI-8E: knowledge value enrichment. Every device must carry rich, shop-friendly aliases (including
// Arabic), non-empty strengths/weaknesses/use-cases, and a knowledge-only note. Arabic brand search must resolve.
test('F. enrichment: Arabic aliases + non-empty strengths/weaknesses/use-cases; Arabic brand search resolves', () => {
  const splits = (v: unknown): string[] => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const hasArabic = (s: string): boolean => /[؀-ۿ]/.test(s);
  for (const d of devices) {
    const aliases = splits(d.aliases);
    assert.ok(aliases.length >= 3, `each device needs several aliases: ${d.brand} ${d.model}`);
    assert.ok(aliases.some(hasArabic), `each device needs an Arabic alias: ${d.brand} ${d.model}`);
    assert.ok(splits(d.strengths).length >= 2, `strengths must be non-empty: ${d.brand} ${d.model}`);
    assert.ok(splits(d.weaknesses).length >= 1, `weaknesses must be non-empty: ${d.brand} ${d.model}`);
    assert.ok(splits(d.use_cases).length >= 2, `use_cases must be non-empty: ${d.brand} ${d.model}`);
    assert.ok(String(d.notes ?? '').includes('knowledge-only'), `notes must carry the knowledge-only marker: ${d.brand} ${d.model}`);
  }
  // Arabic brand-level search resolves against the imported pack (bare brand tokens are aliases now).
  const db = freshDb();
  const importSvc = new MobileKnowledgeImportService(new MobileKnowledgeRepository(db as unknown as SqliteHandle));
  const analysis = importSvc.analyzeImportSession({ sourceName: 'manual-starter-pack', json: devices });
  importSvc.approveImportSession({ sessionId: analysis.sessionId, actorUserId: 'test', approve: true });
  const search = new MobileKnowledgeSearchService(new MobileKnowledgeSearchRepository(db as unknown as SqliteHandle));
  assert.ok(search.searchDevices({ query: 'سامسونج' }).results.length >= 3, 'Arabic "سامسونج" must resolve Samsung devices');
  assert.ok(search.searchDevices({ query: 'ايفون' }).results.length >= 1, 'Arabic "ايفون" must resolve iPhone devices');
});

// Phase MKI-8E (raw_specs value pack): safe non-technical shop fields, carried verbatim into raw_specs_json by
// the existing importer (no backend/schema change). Every device must have them; none may be a forbidden key;
// and the importer must preserve them so a later UI/search phase can surface them.
test('G. shop-value textual fields exist, add no forbidden keys, and are preserved into raw_specs_json', () => {
  const KEYS = ['customer_summary', 'best_for', 'not_for', 'common_objections', 'selling_tips', 'inspection_notes', 'upgrade_path'];
  for (const d of devices) {
    for (const k of KEYS) assert.ok(String(d[k] ?? '').trim().length > 0, `${d.brand} ${d.model} must carry ${k}`);
  }
  // The new keys must not collide with any forbidden business key (note: 'selling_tips', NOT 'sales_tips').
  const forbiddenKey = /^(price|cost|retail|wholesale|msrp|stock|qty|quantity|product_?id|sku|barcode|supplier_?id|sale|purchase|discount|cashbox|inventory|pos|whatsapp|campaign|telegram|coupon)/i;
  for (const d of devices) for (const k of Object.keys(d)) assert.ok(!forbiddenKey.test(k), `forbidden key introduced: ${k}`);
  // No network / scraping tokens sneaked into the enriched text.
  assert.doesNotMatch(rawText, /\bfetch\b|\baxios\b|scrape|mobizil|gsmarena|download|data:image/i, 'no network/scrape/download artifacts');
  // The importer preserves the fields into raw_specs_json (proves value is stored without any backend change).
  const db = freshDb();
  const importSvc = new MobileKnowledgeImportService(new MobileKnowledgeRepository(db as unknown as SqliteHandle));
  const analysis = importSvc.analyzeImportSession({ sourceName: 'manual-starter-pack', json: devices });
  importSvc.approveImportSession({ sessionId: analysis.sessionId, actorUserId: 'test', approve: true });
  const rows = db.prepare('SELECT raw_specs_json FROM mobile_device_profiles').all() as Array<{ raw_specs_json: string }>;
  assert.equal(rows.length, devices.length, 'every device persisted a profile');
  for (const row of rows) {
    const raw = JSON.parse(row.raw_specs_json) as Record<string, unknown>;
    for (const k of KEYS) assert.ok(k in raw, `raw_specs_json must preserve ${k}`);
  }
});
