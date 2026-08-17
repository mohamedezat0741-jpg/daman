import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAccessoryFactImporterService } from '../mobile-knowledge-accessory-fact-importer.service.js';
import { MobileKnowledgeAccessoryMatchingService } from '../mobile-knowledge-accessory-matching.service.js';

// Phase MKI-9H: hermetic proof that the controlled accessory-intelligence seed pack imports through the MKI-9D
// importer and reads back through the MKI-9E matching service — entirely in-memory (migration 122 + stub
// mobile_device_profiles + minimal Compatibility Studio tables). NO real dev DB (:memory: only), no network, no
// products seeded into any real catalog. The pack itself carries no product ids; matching-candidate proof adds a
// throwaway in-memory product row inside the test only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIGRATION = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIGRATION_125 = readFileSync(resolve(ROOT, 'app/server/db/migrations/125_mobile_accessory_fact_lifecycle.sql'), 'utf8');
const PACK = JSON.parse(readFileSync(resolve(ROOT, 'docs/mobile-knowledge/mobile-knowledge-accessory-intelligence-seed.json'), 'utf8')) as SeedPack;

interface SeedProfile {
  deviceKey: string; brand: string; model: string;
  sourceFacts: unknown[]; boxContents: unknown[]; accessoryRequirements: unknown[]; fitmentDimensions: unknown[]; compatibilityFacts: unknown[];
}
interface SeedPack { packId: string; version: number; sourceKind: string; sourceRef: string; sourceTitle: string; notes: string; profiles: SeedProfile[] }

// deviceKey -> deterministic in-memory profile/model ids (mapped hermetically; the pack never hard-codes db ids).
const ID_BY_KEY: Record<string, { profileId: string; modelId: string }> = {
  'samsung-galaxy-a15': { profileId: 'mp_a15', modelId: 'dm_a15' },
  'samsung-galaxy-a15-5g': { profileId: 'mp_a155g', modelId: 'dm_a155g' },
  'apple-iphone-13': { profileId: 'mp_ip13', modelId: 'dm_ip13' },
};
const FACT_TABLES = [
  'mobile_device_source_facts', 'mobile_device_box_contents', 'mobile_device_accessory_requirements',
  'mobile_device_fitment_dimensions', 'mobile_device_compatibility_facts',
];

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec(MIGRATION);
  db.exec(MIGRATION_125);   // MKI-16D lifecycle columns
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT, category_id TEXT, is_active INTEGER NOT NULL DEFAULT 1);');
  db.exec("CREATE TABLE compatibility_profiles (id TEXT PRIMARY KEY, type TEXT, fit_precision TEXT, name TEXT, status TEXT NOT NULL DEFAULT 'active');");
  db.exec('CREATE TABLE device_profile_links (id TEXT PRIMARY KEY, device_model_id TEXT, compatibility_profile_id TEXT, source TEXT);');
  db.exec('CREATE TABLE product_profile_links (id TEXT PRIMARY KEY, product_id TEXT, compatibility_profile_id TEXT, relation_type TEXT, confidence_score REAL);');
  for (const p of PACK.profiles) {
    const ids = ID_BY_KEY[p.deviceKey];
    db.prepare('INSERT INTO mobile_device_profiles (id, device_model_id) VALUES (?, ?)').run(ids.profileId, ids.modelId);
  }
  return db;
}
const importer = (db: DatabaseSync) => new MobileKnowledgeAccessoryFactImporterService(db as unknown as SqliteHandle);
const matcher = (db: DatabaseSync) => new MobileKnowledgeAccessoryMatchingService(db as unknown as SqliteHandle);
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;

// Build the MKI-9D analyze input from the pack, mapping deviceKey -> in-memory mobileDeviceProfileId.
function analyzeInput() {
  return {
    sourceKind: PACK.sourceKind, sourceRef: PACK.sourceRef, sourceTitle: PACK.sourceTitle, actorId: 'seed-admin',
    profiles: PACK.profiles.map((p) => ({
      mobileDeviceProfileId: ID_BY_KEY[p.deviceKey].profileId,
      sourceFacts: p.sourceFacts, boxContents: p.boxContents, accessoryRequirements: p.accessoryRequirements,
      fitmentDimensions: p.fitmentDimensions, compatibilityFacts: p.compatibilityFacts,
    })),
  };
}
const expectedRows = PACK.profiles.reduce((s, p) => s + p.sourceFacts.length + p.boxContents.length + p.accessoryRequirements.length + p.fitmentDimensions.length + p.compatibilityFacts.length, 0);

function importPack(db: DatabaseSync): void {
  const s = importer(db);
  const a = s.analyzeAccessoryFactImportSession(analyzeInput());
  assert.equal(a.errors.length, 0, `analyze errors: ${a.errors.join(' | ')}`);
  s.approveAccessoryFactImportSession({ sessionId: a.sessionId, actorId: 'seed-admin', approve: true });
}

test('1. pack is small, controlled, and covers the three seed devices', () => {
  assert.ok(PACK.profiles.length <= 5 && PACK.profiles.length === 3, 'pack must be small (<=5) and cover the 3 devices');
  assert.deepEqual(PACK.profiles.map((p) => p.deviceKey), ['samsung-galaxy-a15', 'samsung-galaxy-a15-5g', 'apple-iphone-13']);
  assert.equal(PACK.sourceKind, 'manual_seed');
  assert.equal(PACK.sourceRef, 'controlled-accessory-intelligence-seed');
});

test('2. analyze previews the pack and writes NOTHING', () => {
  const db = freshDb(); const s = importer(db);
  const a = s.analyzeAccessoryFactImportSession(analyzeInput());
  assert.equal(a.errors.length, 0, `analyze errors: ${a.errors.join(' | ')}`);
  assert.equal(a.proposedWrites, expectedRows, 'every pack fact becomes exactly one proposed write');
  for (const t of [...FACT_TABLES, 'mobile_device_accessory_fact_history']) assert.equal(count(db, t), 0, `${t} must be empty after analyze`);
});

test('3. approve persists into the six MKI-9C tables + history', () => {
  const db = freshDb(); const s = importer(db);
  const a = s.analyzeAccessoryFactImportSession(analyzeInput());
  const r = s.approveAccessoryFactImportSession({ sessionId: a.sessionId, actorId: 'seed-admin', approve: true });
  assert.equal(r.inserted, expectedRows);
  let total = 0;
  for (const t of FACT_TABLES) total += count(db, t);
  assert.equal(total, expectedRows, 'all fact rows persisted across the five fact tables');
  assert.equal(count(db, 'mobile_device_accessory_fact_history'), expectedRows, 'one history row per inserted fact');
});

test('4. re-approving the same pack is idempotent (inserted 0, skipped > 0)', () => {
  const db = freshDb(); const s = importer(db);
  importPack(db);
  const again = s.analyzeAccessoryFactImportSession(analyzeInput());
  const r = s.approveAccessoryFactImportSession({ sessionId: again.sessionId, actorId: 'seed-admin', approve: true });
  assert.equal(r.inserted, 0, 'no new rows on re-import');
  assert.ok(r.skipped > 0, 'duplicates are skipped, not re-inserted');
  assert.equal(count(db, 'mobile_device_accessory_fact_history'), expectedRows, 'no extra history for skipped rows');
});

test('5. matching: universal candidate + missing required appear; unknown only when requested; no governed without Studio rows', () => {
  const db = freshDb(); importPack(db);
  const m = matcher(db);
  const off = m.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp_a15', includeCandidates: true, includeUniversalCandidates: true, includeMissingRequirements: true });
  // Universal candidate from the source-backed charger standard requirement.
  assert.ok(off.groups.universalCandidates.some((i) => i.accessoryType === 'charger' && i.matchStatus === 'universal_candidate'), 'charger universal candidate');
  // Missing required accessories (cable + screen protector) have no governed/candidate product.
  const missingTypes = off.groups.missingRequiredAccessories.map((i) => i.accessoryType);
  assert.ok(missingTypes.includes('cable') && missingTypes.includes('screen_protector'), 'cable + screen_protector are missing');
  // No governed compatibility without Compatibility Studio rows.
  assert.equal(off.groups.governedCompatibleProducts.length, 0, 'no governed products without Studio rows');
  // Unknown hidden by default.
  assert.equal(off.groups.unknownRequirements.length, 0, 'unknown hidden unless includeUnknown');
  const on = m.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp_a15', includeUnknown: true });
  assert.ok(on.groups.unknownRequirements.length >= 2, 'needs_review case + unknown wireless source fact appear when requested');
});

test('6. matching: a catalog product yields candidate/needs_review ONLY — never governed', () => {
  const db = freshDb(); importPack(db);
  db.prepare('INSERT INTO products (id, name, category_id, is_active) VALUES (?, ?, NULL, 1)').run('tmp_cable', 'Generic USB-C Cable 1m');
  const m = matcher(db);
  const r = m.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp_a15', includeCandidates: true });
  assert.ok(r.groups.candidateCatalogProducts.some((i) => i.productId === 'tmp_cable' && i.matchStatus === 'candidate'), 'catalog product is a candidate');
  assert.equal(r.items.filter((i) => i.matchStatus === 'governed_compatible').length, 0, 'a name-matched product is NEVER governed');
});

test('7. matching: conflict facts surface in the conflicts group', () => {
  const db = freshDb(); importPack(db);
  const r = matcher(db).getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp_a155g' });
  assert.ok(r.groups.conflicts.some((i) => i.matchStatus === 'conflict'), 'the A15 5G conflict fact surfaces');
});

test('8. matching: governed products appear ONLY from Compatibility Studio rows; derived seed facts never become governed', () => {
  const db = freshDb(); importPack(db);
  // Add a governed cable_fit product in Compatibility Studio for the A15 device model.
  db.prepare("INSERT INTO compatibility_profiles (id, type, fit_precision, name, status) VALUES ('cp_cable','cable_fit','exact_fit','A15 Cable Fit','active')").run();
  db.prepare("INSERT INTO device_profile_links (id, device_model_id, compatibility_profile_id, source) VALUES ('dpl1','dm_a15','cp_cable','studio')").run();
  db.prepare("INSERT INTO products (id, name, category_id, is_active) VALUES ('gov_cable','Samsung USB-C Cable',NULL,1)").run();
  db.prepare("INSERT INTO product_profile_links (id, product_id, compatibility_profile_id, relation_type, confidence_score) VALUES ('ppl1','gov_cable','cp_cable','compatible',0.9)").run();
  const r = matcher(db).getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp_a15', includeCandidates: true, includeUniversalCandidates: true, includeUnknown: true });
  assert.ok(r.groups.governedCompatibleProducts.some((i) => i.productId === 'gov_cable' && i.matchStatus === 'governed_compatible'), 'governed cable product surfaces from Studio');
  // Every governed item is backed by a real productId (from a product_profile_link) — no derived seed fact leaks in.
  for (const g of r.groups.governedCompatibleProducts) assert.ok(g.productId, 'governed items must be real catalog products');
  // The derived candidate seed fact is never promoted to governed anywhere in the result.
  assert.equal(r.items.filter((i) => i.matchStatus === 'governed_compatible' && i.productId == null).length, 0, 'no governed item without a real product');
});
