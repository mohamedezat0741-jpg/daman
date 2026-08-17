import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAccessoryMatchingService } from '../mobile-knowledge-accessory-matching.service.js';

// Phase MKI-9E: accessory MATCHING service. Hermetic — migration 122 applied over a stub mobile_device_profiles,
// plus minimal Compatibility Studio governed tables (compatibility_profiles / device_profile_links /
// product_profile_links / products) for read-only governed proof. The service is SELECT-only; these tests insert
// fixtures directly in setup and assert the service NEVER writes.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIGRATION = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIGRATION_125 = readFileSync(resolve(ROOT, 'app/server/db/migrations/125_mobile_accessory_fact_lifecycle.sql'), 'utf8');

const ALL_TABLES = [
  'mobile_device_profiles', 'products', 'compatibility_profiles', 'device_profile_links', 'product_profile_links',
  'mobile_device_source_facts', 'mobile_device_box_contents', 'mobile_device_accessory_requirements',
  'mobile_device_fitment_dimensions', 'mobile_device_compatibility_facts', 'mobile_device_accessory_fact_history',
];

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec(MIGRATION);
  db.exec(MIGRATION_125);   // MKI-16D: lifecycle columns (the matching reader filters lifecycle_status='active')
  // Minimal governed Compatibility Studio tables (only the columns the matching service reads).
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT, category_id TEXT, is_active INTEGER NOT NULL DEFAULT 1);');
  db.exec("CREATE TABLE compatibility_profiles (id TEXT PRIMARY KEY, type TEXT, fit_precision TEXT, name TEXT, status TEXT NOT NULL DEFAULT 'active');");
  db.exec('CREATE TABLE device_profile_links (id TEXT PRIMARY KEY, device_model_id TEXT, compatibility_profile_id TEXT, source TEXT);');
  db.exec("CREATE TABLE product_profile_links (id TEXT PRIMARY KEY, product_id TEXT, compatibility_profile_id TEXT, relation_type TEXT, confidence_score REAL);");
  db.exec("INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1','dm1'), ('mp2','dm2');");
  return db;
}
function svc(db: DatabaseSync): MobileKnowledgeAccessoryMatchingService {
  return new MobileKnowledgeAccessoryMatchingService(db as unknown as SqliteHandle);
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;

// ---- fixture helpers -------------------------------------------------------
function addGovernedProduct(db: DatabaseSync, opts: { deviceModelId: string; profileType: string; productId: string; productName: string; relation?: string; conf?: number }): void {
  const cpId = `cp_${opts.profileType}_${opts.productId}`;
  db.prepare("INSERT INTO compatibility_profiles (id, type, fit_precision, name, status) VALUES (?, ?, 'exact_fit', ?, 'active')").run(cpId, opts.profileType, `${opts.profileType} profile`);
  db.prepare('INSERT INTO device_profile_links (id, device_model_id, compatibility_profile_id, source) VALUES (?, ?, ?, ?)').run(`dpl_${cpId}`, opts.deviceModelId, cpId, 'studio');
  db.prepare('INSERT OR IGNORE INTO products (id, name, category_id, is_active) VALUES (?, ?, NULL, 1)').run(opts.productId, opts.productName);
  db.prepare('INSERT INTO product_profile_links (id, product_id, compatibility_profile_id, relation_type, confidence_score) VALUES (?, ?, ?, ?, ?)').run(`ppl_${cpId}_${opts.productId}`, opts.productId, cpId, opts.relation ?? 'compatible', opts.conf ?? 0.9);
}
function addProduct(db: DatabaseSync, id: string, name: string): void {
  db.prepare('INSERT INTO products (id, name, category_id, is_active) VALUES (?, ?, NULL, 1)').run(id, name);
}
let reqSeq = 0;
function addRequirement(db: DatabaseSync, profileId: string, opts: { accessoryType: string; requirementKey: string; requirementValue: string; matchRule?: string; isRequired?: number; knowledgeStatus?: string; conf?: number }): string {
  const id = `req_${profileId}_${reqSeq++}`;
  db.prepare(`INSERT INTO mobile_device_accessory_requirements
    (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual_seed', 'seed-ref')`)
    .run(id, profileId, opts.accessoryType, opts.requirementKey, opts.requirementValue, opts.matchRule ?? 'exact', opts.isRequired ?? 1, opts.knowledgeStatus ?? 'verified', opts.conf ?? 0.9);
  return id;
}
let factSeq = 0;
function addCompatFact(db: DatabaseSync, profileId: string, opts: { factType?: string; scope: string; knowledgeStatus: string; conf?: number }): string {
  const id = `cf_${profileId}_${factSeq++}`;
  db.prepare(`INSERT INTO mobile_device_compatibility_facts
    (id, mobile_device_profile_id, fact_type, fact_key, fact_value, compatibility_scope, knowledge_status, confidence_score, source_kind, source_ref)
    VALUES (?, ?, ?, 'k', 'v', ?, ?, ?, 'manual_seed', 'seed-ref')`)
    .run(id, profileId, opts.factType ?? 'connector', opts.scope, opts.knowledgeStatus, opts.conf ?? 0.5);
  return id;
}

// ---- tests -----------------------------------------------------------------
test('1. returns governed compatible products from Compatibility Studio', () => {
  const db = freshDb(); const s = svc(db);
  addGovernedProduct(db, { deviceModelId: 'dm1', profileType: 'cable_fit', productId: 'prod1', productName: 'USB-C Cable' });
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp1' });
  assert.equal(r.groups.governedCompatibleProducts.length, 1);
  const item = r.groups.governedCompatibleProducts[0];
  assert.equal(item.productId, 'prod1');
  assert.equal(item.matchStatus, 'governed_compatible');
  assert.equal(item.nextSafeAction, 'open_product');
});

test('2. governed compatible is the ONLY source of governed_compatible', () => {
  const db = freshDb(); const s = svc(db);
  addGovernedProduct(db, { deviceModelId: 'dm1', profileType: 'cable_fit', productId: 'prod1', productName: 'USB-C Cable' });
  addRequirement(db, 'mp1', { accessoryType: 'charger', requirementKey: 'connector_type', requirementValue: 'usb_c' });
  addProduct(db, 'p_charger', 'Fast Charger USB-C 25W');
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp1', includeCandidates: true });
  const governed = r.items.filter((i) => i.matchStatus === 'governed_compatible');
  assert.ok(governed.length >= 1);
  assert.ok(governed.every((i) => i.group === 'governedCompatibleProducts'), 'governed_compatible only in governed group');
  assert.ok(r.groups.candidateCatalogProducts.some((i) => i.matchStatus === 'candidate'), 'charger candidate present but not governed');
});

test('3. derived candidate facts produce candidate / needs_review, not governed', () => {
  const db = freshDb(); const s = svc(db);
  addRequirement(db, 'mp2', { accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c', knowledgeStatus: 'derived' });
  addProduct(db, 'p_cable', 'Generic USB-C Cable 1m');
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2', includeCandidates: true });
  assert.equal(r.groups.candidateCatalogProducts.length, 1);
  assert.equal(r.groups.candidateCatalogProducts[0].matchStatus, 'candidate');
  assert.equal(r.items.filter((i) => i.matchStatus === 'governed_compatible').length, 0);
});

test('4. missing required accessory appears when no product covers requirement', () => {
  const db = freshDb(); const s = svc(db);
  addRequirement(db, 'mp2', { accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c', isRequired: 1 });
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2' });
  assert.equal(r.groups.missingRequiredAccessories.length, 1);
  assert.equal(r.groups.missingRequiredAccessories[0].matchStatus, 'missing_requirement');
  assert.equal(r.groups.missingRequiredAccessories[0].nextSafeAction, 'copy_requirement');
});

test('5. unknown facts appear only when includeUnknown true', () => {
  const db = freshDb(); const s = svc(db);
  addRequirement(db, 'mp2', { accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c', knowledgeStatus: 'unknown' });
  const off = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2' });
  assert.equal(off.groups.unknownRequirements.length, 0);
  const on = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2', includeUnknown: true });
  assert.equal(on.groups.unknownRequirements.length, 1);
  assert.equal(on.groups.unknownRequirements[0].matchStatus, 'unknown');
});

test('6. conflict facts appear in conflicts', () => {
  const db = freshDb(); const s = svc(db);
  addCompatFact(db, 'mp2', { scope: 'candidate_only', knowledgeStatus: 'conflict' });
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2' });
  assert.ok(r.groups.conflicts.some((i) => i.matchStatus === 'conflict'));
});

test('7. Compatibility Studio incompatible wins over candidate', () => {
  const db = freshDb(); const s = svc(db);
  addGovernedProduct(db, { deviceModelId: 'dm1', profileType: 'cable_fit', productId: 'prod_bad', productName: 'Wrong Cable', relation: 'incompatible' });
  addRequirement(db, 'mp1', { accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c' });
  addProduct(db, 'p_cable', 'Nice USB-C Cable');
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp1', includeCandidates: true });
  assert.ok(r.groups.conflicts.some((i) => i.matchStatus === 'governed_incompatible'), 'governed incompatible product surfaced');
  assert.ok(r.groups.conflicts.some((i) => i.matchStatus === 'conflict' && i.requirementId !== null && i.accessoryType === 'cable'), 'requirement downgraded to conflict');
  assert.equal(r.groups.candidateCatalogProducts.length, 0, 'no candidate for a Studio-incompatible type');
});

test('8. includeRepairParts false hides repair-part requirements/candidates', () => {
  const db = freshDb(); const s = svc(db);
  addRequirement(db, 'mp2', { accessoryType: 'display', requirementKey: 'repair_part_family', requirementValue: 'a15-display', isRequired: 1 });
  const hidden = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2' });
  assert.equal(hidden.groups.missingRequiredAccessories.length, 0);
  const shown = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp2', includeRepairParts: true });
  assert.equal(shown.groups.missingRequiredAccessories.length, 1);
  assert.equal(shown.groups.missingRequiredAccessories[0].accessoryType, 'display');
});

test('9. summary counts match detailed groups', () => {
  const db = freshDb(); const s = svc(db);
  addGovernedProduct(db, { deviceModelId: 'dm1', profileType: 'screen_fit', productId: 'prod_glass', productName: 'Tempered Glass' });
  addRequirement(db, 'mp1', { accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c', isRequired: 1 });
  addRequirement(db, 'mp1', { accessoryType: 'charger', requirementKey: 'charging_standard', requirementValue: 'pd', matchRule: 'standard_compatible' });
  addCompatFact(db, 'mp1', { scope: 'candidate_only', knowledgeStatus: 'conflict' });
  addRequirement(db, 'mp1', { accessoryType: 'case', requirementKey: 'case_fit_family', requirementValue: 'a15', knowledgeStatus: 'unknown' });
  const summary = s.getAccessoryMatchingSummaryForMobileProfile({ mobileDeviceProfileId: 'mp1' });
  const detail = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp1', includeCandidates: true, includeUniversalCandidates: true, includeMissingRequirements: true, includeUnknown: true });
  assert.equal(summary.governedCompatibleCount, detail.groups.governedCompatibleProducts.length);
  assert.equal(summary.candidateCount, detail.groups.candidateCatalogProducts.length);
  assert.equal(summary.universalCandidateCount, detail.groups.universalCandidates.length);
  assert.equal(summary.missingRequiredCount, detail.groups.missingRequiredAccessories.length);
  assert.equal(summary.conflictCount, detail.groups.conflicts.length);
  assert.equal(summary.unknownCount, detail.groups.unknownRequirements.length);
  assert.equal(summary.hasCatalogCoverage, true);
  assert.equal(summary.hasUnsafeUnknowns, true);
});

test('10. explainAccessoryMatch explains governed vs candidate correctly', () => {
  const db = freshDb(); const s = svc(db);
  addGovernedProduct(db, { deviceModelId: 'dm1', profileType: 'cable_fit', productId: 'prod1', productName: 'USB-C Cable' });
  const reqId = addRequirement(db, 'mp1', { accessoryType: 'charger', requirementKey: 'connector_type', requirementValue: 'usb_c', isRequired: 1 });
  const gov = s.explainAccessoryMatch({ mobileDeviceProfileId: 'mp1', productId: 'prod1' });
  assert.equal(gov.matchStatus, 'governed_compatible');
  assert.equal(gov.governedByCompatibilityStudio, true);
  assert.equal(gov.requiresReview, false);
  const miss = s.explainAccessoryMatch({ mobileDeviceProfileId: 'mp1', requirementId: reqId });
  assert.equal(miss.matchStatus, 'missing_requirement');
  assert.equal(miss.governedByCompatibilityStudio, false);
  assert.equal(miss.requiresReview, true);
});

test('11. service performs no DB writes during matching', () => {
  const db = freshDb(); const s = svc(db);
  addGovernedProduct(db, { deviceModelId: 'dm1', profileType: 'cable_fit', productId: 'prod1', productName: 'USB-C Cable' });
  addRequirement(db, 'mp1', { accessoryType: 'charger', requirementKey: 'connector_type', requirementValue: 'usb_c' });
  addProduct(db, 'p_charger', 'Charger USB-C');
  addCompatFact(db, 'mp1', { scope: 'candidate_only', knowledgeStatus: 'conflict' });
  const before = Object.fromEntries(ALL_TABLES.map((t) => [t, count(db, t)]));
  s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'mp1', includeCandidates: true, includeUniversalCandidates: true, includeUnknown: true, includeRepairParts: true });
  s.getAccessoryMatchingSummaryForMobileProfile({ mobileDeviceProfileId: 'mp1' });
  s.explainAccessoryMatch({ mobileDeviceProfileId: 'mp1', productId: 'prod1' });
  const after = Object.fromEntries(ALL_TABLES.map((t) => [t, count(db, t)]));
  assert.deepEqual(after, before, 'no row counts changed after matching');
});

test('12. unknown profile id returns a safe result (no throw)', () => {
  const db = freshDb(); const s = svc(db);
  const r = s.getAccessoryMatchesForMobileProfile({ mobileDeviceProfileId: 'ghost' });
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 0);
  assert.ok(r.warnings.some((w) => w.includes('unknown mobile device profile')));
  const sum = s.getAccessoryMatchingSummaryForMobileProfile({ mobileDeviceProfileId: 'ghost' });
  assert.equal(sum.governedCompatibleCount, 0);
  const ex = s.explainAccessoryMatch({ mobileDeviceProfileId: 'ghost', productId: 'x' });
  assert.equal(ex.matchStatus, 'unknown');
});
