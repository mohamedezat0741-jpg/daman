import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeCompatibilityBridgeService } from '../mobile-knowledge-compatibility-bridge.service.js';

// Phase MKI-8F6: the controlled compatibility seed pack is proven to drive the MKI-8F3 read-only bridge —
// hermetically, against an in-memory DB (NEVER the real dev DB, no network). It seeds only governed Compatibility
// Studio tables and asserts the bridge groups/summaries the sample correctly.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SEED = 'docs/mobile-knowledge/mobile-knowledge-compatibility-seed.json';
const rawText = readFileSync(resolve(ROOT, SEED), 'utf8');
const seed = JSON.parse(rawText) as {
  source: string;
  devices: Array<{ deviceModelId: string; mobileProfileId: string; brand: string; model: string }>;
  products: Array<{ productId: string; name: string; brand: string; categoryId: string }>;
  compatibilityProfiles: Array<Record<string, unknown>>;
  deviceProfileLinks: Array<Record<string, unknown>>;
  productProfileLinks: Array<Record<string, unknown>>;
  graphEdges: Array<Record<string, unknown>>;
};

// Build a minimal in-memory Compatibility Studio schema and load the seed into it (test-local, no real DB).
function seededDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE device_models (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL);
    CREATE TABLE products (id TEXT PRIMARY KEY, sku TEXT, name TEXT NOT NULL, category_id TEXT NULL);
    CREATE TABLE compatibility_profiles (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, type TEXT NOT NULL, fit_precision TEXT NOT NULL, confidence_score REAL DEFAULT 0.5, notes TEXT NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_profile_links (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, device_variant_id TEXT NULL, compatibility_profile_id TEXT NOT NULL, compatibility_type TEXT NOT NULL, confidence_score REAL DEFAULT 0.5, source TEXT NULL);
    CREATE TABLE product_profile_links (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, compatibility_profile_id TEXT NOT NULL, relation_type TEXT NOT NULL, confidence_score REAL DEFAULT 0.5, notes TEXT NULL);
    CREATE TABLE product_graph_edges (id TEXT PRIMARY KEY, source_product_id TEXT NOT NULL, target_product_id TEXT NOT NULL, edge_type TEXT NOT NULL, confidence REAL DEFAULT 0.5, weight REAL DEFAULT 1, source_kind TEXT NOT NULL DEFAULT 'rule', source_id TEXT NOT NULL DEFAULT 'seed', approval_state TEXT NOT NULL DEFAULT 'approved', expires_at TEXT NULL, status TEXT NOT NULL DEFAULT 'active');
  `);
  let n = 0;
  const id = () => `seed-id-${n++}`;
  type Val = string | number | null;
  const ins = (sql: string, ...params: Val[]): void => { (db.prepare(sql) as unknown as { run: (...p: Val[]) => void }).run(...params); };
  for (const d of seed.devices) {
    ins('INSERT INTO device_models (id, name) VALUES (?, ?)', d.deviceModelId, `${d.brand} ${d.model}`);
    ins('INSERT INTO mobile_device_profiles (id, device_model_id) VALUES (?, ?)', d.mobileProfileId, d.deviceModelId);
  }
  for (const p of seed.products) ins('INSERT INTO products (id, sku, name, category_id) VALUES (?, ?, ?, ?)', p.productId, p.productId, p.name, p.categoryId);
  for (const c of seed.compatibilityProfiles) ins('INSERT INTO compatibility_profiles (id, code, name, type, fit_precision, confidence_score, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', String(c.compatibilityProfileId), String(c.code), String(c.name), String(c.type), String(c.fitPrecision), Number(c.confidenceScore), String(c.notes ?? ''), String(c.status));
  for (const l of seed.deviceProfileLinks) ins('INSERT INTO device_profile_links (id, device_model_id, device_variant_id, compatibility_profile_id, compatibility_type, confidence_score, source) VALUES (?, ?, ?, ?, ?, ?, ?)', id(), String(l.deviceModelId), (l.deviceVariantId as string | null) ?? null, String(l.compatibilityProfileId), String(l.compatibilityType), Number(l.confidenceScore), String(l.source ?? ''));
  for (const l of seed.productProfileLinks) ins('INSERT INTO product_profile_links (id, product_id, compatibility_profile_id, relation_type, confidence_score, notes) VALUES (?, ?, ?, ?, ?, ?)', id(), String(l.productId), String(l.compatibilityProfileId), String(l.relationType), Number(l.confidenceScore), String(l.notes ?? ''));
  for (const e of seed.graphEdges) ins('INSERT INTO product_graph_edges (id, source_product_id, target_product_id, edge_type, confidence, weight, source_kind, approval_state, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id(), String(e.sourceProductId), String(e.targetProductId), String(e.edgeType), Number(e.confidence), Number(e.weight), String(e.sourceKind), String(e.approvalState), String(e.status));
  return db;
}
function svc(db: DatabaseSync): MobileKnowledgeCompatibilityBridgeService {
  return new MobileKnowledgeCompatibilityBridgeService(db as unknown as SqliteHandle);
}

test('A. seed pack has 3 sample devices and a small governed set of accessories/parts', () => {
  assert.equal(seed.source, 'controlled_seed');
  assert.equal(seed.devices.length, 3);
  assert.ok(seed.products.length >= 6 && seed.products.length <= 20);
  assert.ok(seed.compatibilityProfiles.length >= 6);
});

test('B. Galaxy A15 default query exposes exact-fit + recommended, excludes repair parts and graph', () => {
  const s = svc(seededDb());
  const r = s.getCompatibleAccessoriesForMobileProfile({ mobileProfileId: 'seed-mp-a15' });
  assert.equal(r.deviceModelId, 'seed-dm-a15');
  assert.deepEqual(r.groups.exactFit.map((i) => i.productId), ['seed-prod-a15-glass']);
  assert.deepEqual(r.groups.recommended.map((i) => i.productId), ['seed-prod-a15-case']);
  assert.equal(r.groups.repairParts.length, 0, 'repair excluded by default');
  assert.ok(!r.items.some((i) => i.productId === 'seed-prod-a15-popsocket'), 'graph excluded by default');
  assert.equal(r.summary.total, 2);
});

test('C. includeRepairParts surfaces the Galaxy A15 charging port part', () => {
  const s = svc(seededDb());
  const r = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'seed-dm-a15', includeRepairParts: true });
  assert.deepEqual(r.groups.repairParts.map((i) => i.productId), ['seed-prod-a15-port']);
  assert.equal(r.summary.repairPartsCount, 1);
});

test('D. includeGraphEdges adds the approved accessory_for edge and excludes the pending one', () => {
  const s = svc(seededDb());
  const on = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'seed-dm-a15', includeGraphEdges: true });
  assert.ok(on.items.some((i) => i.productId === 'seed-prod-a15-popsocket'), 'approved accessory_for edge added');
  assert.ok(!on.items.some((i) => i.productId === 'seed-prod-a15-pending-grip'), 'pending edge excluded');
});

test('E. Galaxy A15 5G shows a variant-specific shared-fit case', () => {
  const s = svc(seededDb());
  const r = s.getCompatibleAccessoriesForMobileProfile({ mobileProfileId: 'seed-mp-a15-5g' });
  assert.deepEqual(r.groups.sharedFit.map((i) => i.productId), ['seed-prod-a155g-case']);
  assert.equal(r.items[0].isVariantSpecific, true);
  assert.equal(r.items[0].deviceVariantId, 'seed-var-a155g-128');
});

test('F. iPhone 13 groups exact/recommended/risky/repair and excludes the incompatible sample', () => {
  const s = svc(seededDb());
  const r = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'seed-dm-ip13', includeRepairParts: true });
  assert.deepEqual(r.groups.exactFit.map((i) => i.productId), ['seed-prod-ip13-glass']);
  assert.deepEqual(r.groups.recommended.map((i) => i.productId), ['seed-prod-ip13-case']);
  assert.deepEqual(r.groups.repairParts.map((i) => i.productId), ['seed-prod-ip13-display']);
  const risky = r.groups.riskyVerify.map((i) => i.productId).sort();
  assert.deepEqual(risky, ['seed-prod-ip13-cable', 'seed-prod-ip13-charger'], 'soft + risky fits land in risky/verify');
  assert.ok(!r.items.some((i) => i.productId === 'seed-prod-ip13-badcase'), 'incompatible relation excluded');
  assert.equal(r.summary.riskyVerifyCount, 2);
});

test('G. summary returns correct counts for a seeded profile', () => {
  const s = svc(seededDb());
  const sum = s.getCompatibilitySummaryForMobileProfile({ mobileProfileId: 'seed-mp-ip13', includeRepairParts: true });
  assert.equal(sum.summary.exactFitCount, 1);
  assert.equal(sum.summary.repairPartsCount, 1);
  assert.equal(sum.summary.riskyVerifyCount, 2);
  assert.equal((sum as unknown as { items?: unknown }).items, undefined, 'summary carries no item rows');
});

test('H. all four fit-precision tiers are represented across the pack', () => {
  const tiers = new Set(seed.compatibilityProfiles.map((c) => String(c.fitPrecision)));
  for (const t of ['exact_fit', 'verified_shared_fit', 'soft_fit', 'risky_fit']) assert.ok(tiers.has(t), `pack should include ${t}`);
});
