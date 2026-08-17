import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { MobileKnowledgeProductLinkRepository } from '../mobile-knowledge-product-link.repository.js';
import { MobileKnowledgeProductLinkService } from '../mobile-knowledge-product-link.service.js';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';

// Phase MKI-6B functional tests. Hermetic in-memory node:sqlite with products + device registry +
// mobile_device_profiles + migration 121's product_mobile_profile_links. No real DB, no network. Proves linking
// writes ONLY the link table and never mutates product price/cost/stock.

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
    CREATE TABLE products (id TEXT PRIMARY KEY, sku TEXT NOT NULL, name TEXT NOT NULL, category_id TEXT NULL, brand_name TEXT NULL, price_retail REAL NOT NULL DEFAULT 0, cost_price REAL NOT NULL DEFAULT 0, min_stock REAL NOT NULL DEFAULT 0);
    CREATE TABLE device_brands (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_families (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, family_id TEXT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, release_year INTEGER NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_aliases (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, alias TEXT NOT NULL, normalized_alias TEXT NOT NULL, alias_type TEXT DEFAULT 'market');
    CREATE TABLE device_variants (id TEXT PRIMARY KEY, model_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, specs_json TEXT DEFAULT '{}', status TEXT DEFAULT 'active');
  `);
  db.exec(MIGRATION_121);
  return db;
}

function seed(db: DatabaseSync) {
  const productId = randomUUID();
  db.prepare(`INSERT INTO products (id, sku, name, category_id, brand_name, price_retail, cost_price, min_stock) VALUES (?, 'SKU-1', 'iPhone 13 128GB', 'cat-phones', 'Apple', 25000, 22000, 3)`).run(productId);
  const brandId = randomUUID(), modelId = randomUUID(), profileId = randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name) VALUES (?, 'Apple', 'apple')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, name, normalized_name, release_year) VALUES (?, ?, 'iPhone 13', 'iphone 13', 2021)`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, chipset) VALUES (?, ?, 'A15')`).run(profileId, modelId);
  return { productId, profileId };
}
function svc(db: DatabaseSync): MobileKnowledgeProductLinkService {
  return new MobileKnowledgeProductLinkService(new MobileKnowledgeProductLinkRepository(db as unknown as SqliteHandle));
}
const linkCount = (db: DatabaseSync) => (db.prepare(`SELECT COUNT(*) c FROM product_mobile_profile_links`).get() as { c: number }).c;
const productSnapshot = (db: DatabaseSync, id: string) => db.prepare(`SELECT price_retail, cost_price, min_stock, name FROM products WHERE id = ?`).get(id);

test('preview validates product/profile and returns canCreate; no write', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  const p = svc(db).previewProductProfileLink({ productId, mobileProfileId: profileId, variantStorage: '128' });
  assert.equal(p.canCreate, true);
  assert.equal(p.product?.sku, 'SKU-1');
  assert.equal(p.profile?.model, 'iPhone 13');
  assert.equal(linkCount(db), 0, 'preview must not write');
});

test('preview reports missing product / profile', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  assert.equal(svc(db).previewProductProfileLink({ productId: 'nope', mobileProfileId: profileId }).reason, 'product_not_found');
  assert.equal(svc(db).previewProductProfileLink({ productId, mobileProfileId: 'nope' }).reason, 'profile_not_found');
});

test('create requires confirm=true', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  assert.throws(() => svc(db).createProductProfileLink({ productId, mobileProfileId: profileId, confirm: false }), /confirm=true/);
  assert.equal(linkCount(db), 0);
});

test('create inserts exactly one link and leaves product price/cost/stock untouched', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  const before = productSnapshot(db, productId);
  const link = svc(db).createProductProfileLink({ productId, mobileProfileId: profileId, variantRam: '4', variantStorage: '128', color: 'Blue', conditionType: 'new', imeiRequired: true, warrantyType: 'store', warrantyMonths: 12, confirm: true });
  assert.equal(link.productId, productId);
  assert.equal(link.imeiRequired, 1);
  assert.equal(linkCount(db), 1);
  assert.deepEqual(productSnapshot(db, productId), before, 'product price/cost/stock must be unchanged');
});

test('duplicate create is rejected (same product/profile/variant/color)', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  const s = svc(db);
  s.createProductProfileLink({ productId, mobileProfileId: profileId, variantStorage: '128', confirm: true });
  assert.throws(() => s.createProductProfileLink({ productId, mobileProfileId: profileId, variantStorage: '128', confirm: true }), /link_already_exists/);
  assert.equal(linkCount(db), 1);
  // preview also detects the duplicate without writing.
  const p = s.previewProductProfileLink({ productId, mobileProfileId: profileId, variantStorage: '128' });
  assert.equal(p.canCreate, false); assert.ok(p.duplicate);
});

test('remove requires confirm=true and deletes only the link', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  const s = svc(db);
  const link = s.createProductProfileLink({ productId, mobileProfileId: profileId, confirm: true });
  assert.throws(() => s.removeProductProfileLink({ linkId: link.id, confirm: false }), /confirm=true/);
  const r = s.removeProductProfileLink({ linkId: link.id, confirm: true });
  assert.equal(r.removed, 1);
  assert.equal(linkCount(db), 0);
  // product and profile still exist.
  assert.ok(db.prepare(`SELECT 1 FROM products WHERE id = ?`).get(productId));
  assert.ok(db.prepare(`SELECT 1 FROM mobile_device_profiles WHERE id = ?`).get(profileId));
});

test('list by product and by profile return safe fields only', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  const s = svc(db);
  s.createProductProfileLink({ productId, mobileProfileId: profileId, variantStorage: '128', confirm: true });
  const byProduct = s.listProductProfileLinks({ productId });
  assert.equal(byProduct.links.length, 1);
  assert.equal(byProduct.links[0].model, 'iPhone 13');
  const byProfile = s.listProfileLinkedProducts({ mobileProfileId: profileId });
  assert.equal(byProfile.products.length, 1);
  assert.equal(byProfile.products[0].product.sku, 'SKU-1');
  // no price/cost/stock leaked into the profile-linked-products payload.
  assert.ok(!JSON.stringify(byProfile).match(/price|cost|min_stock|stock/i), 'linked-products listing must not expose price/stock');
});

test('no product row is created or updated by linking', () => {
  const db = freshDb(); const { productId, profileId } = seed(db);
  const productsBefore = (db.prepare(`SELECT COUNT(*) c FROM products`).get() as { c: number }).c;
  svc(db).createProductProfileLink({ productId, mobileProfileId: profileId, confirm: true });
  assert.equal((db.prepare(`SELECT COUNT(*) c FROM products`).get() as { c: number }).c, productsBefore, 'no product created');
});
