import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeCompatibilityBridgeService } from '../mobile-knowledge-compatibility-bridge.service.js';

// Phase MKI-8F3: read-only compatibility bridge. Proven hermetically against an in-memory DB seeded with the
// legacy Compatibility Studio schema (compatibility_profiles / device_profile_links / product_profile_links /
// product_graph_edges) + products + mobile_device_profiles. SELECT-only; no real DB, no network.

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE device_models (id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL);
    CREATE TABLE products (id TEXT PRIMARY KEY, sku TEXT, name TEXT NOT NULL, category_id TEXT NULL);
    CREATE TABLE compatibility_profiles (id TEXT PRIMARY KEY, code TEXT, name TEXT NOT NULL, type TEXT NOT NULL, fit_precision TEXT NOT NULL, confidence_score REAL DEFAULT 0.5, notes TEXT NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_profile_links (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, device_variant_id TEXT NULL, compatibility_profile_id TEXT NOT NULL, compatibility_type TEXT NOT NULL, confidence_score REAL DEFAULT 0.5, source TEXT NULL);
    CREATE TABLE product_profile_links (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, compatibility_profile_id TEXT NOT NULL, relation_type TEXT NOT NULL, confidence_score REAL DEFAULT 0.5, notes TEXT NULL);
    CREATE TABLE product_graph_edges (id TEXT PRIMARY KEY, source_product_id TEXT NOT NULL, target_product_id TEXT NOT NULL, edge_type TEXT NOT NULL, confidence REAL DEFAULT 0.5, weight REAL DEFAULT 1, source_kind TEXT NOT NULL DEFAULT 'rule', source_id TEXT NOT NULL DEFAULT 'x', approval_state TEXT NOT NULL DEFAULT 'approved', expires_at TEXT NULL, status TEXT NOT NULL DEFAULT 'active');
  `);
  return db;
}

// Seeds: model DM1 (+ profile MP1). Four fitment profiles (exact case, shared screen, risky charger, repair
// battery). Products P_case/P_glass/P_charger/P_battery linked; graph edge P_case -> P_extra (approved) and
// P_case -> P_pending (pending, must be excluded).
function seed(db: DatabaseSync): void {
  db.exec(`
    INSERT INTO device_models (id, name) VALUES ('DM1','Galaxy A15'),('DM_EMPTY','No Compat Phone');
    INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('MP1','DM1'),('MP_EMPTY','DM_EMPTY');
    INSERT INTO products (id, sku, name, category_id) VALUES
      ('P_case','SKU1','Clear Case A15','cat_case'),
      ('P_glass','SKU2','Tempered Glass A15','cat_glass'),
      ('P_charger','SKU3','25W Charger','cat_charger'),
      ('P_battery','SKU4','Battery A15','cat_part'),
      ('P_extra','SKU5','MagSafe Ring','cat_acc'),
      ('P_pending','SKU6','Unverified Grip','cat_acc');
    INSERT INTO compatibility_profiles (id, code, name, type, fit_precision, status) VALUES
      ('CP_case','c1','A15 Case Fit','case_fit','exact_fit','active'),
      ('CP_glass','c2','A15 Screen Fit','screen_fit','verified_shared_fit','active'),
      ('CP_charger','c3','A15 Charger Fit','charger_fit','risky_fit','active'),
      ('CP_batt','c4','A15 Battery Part','repair_fit','exact_fit','active'),
      ('CP_inactive','c5','Archived Fit','case_fit','exact_fit','archived');
    INSERT INTO device_profile_links (id, device_model_id, device_variant_id, compatibility_profile_id, compatibility_type) VALUES
      ('dpl1','DM1',NULL,'CP_case','case_fit'),
      ('dpl2','DM1','VAR1','CP_glass','screen_fit'),
      ('dpl3','DM1',NULL,'CP_charger','charger_fit'),
      ('dpl4','DM1',NULL,'CP_batt','repair_fit'),
      ('dpl5','DM1',NULL,'CP_inactive','case_fit');
    INSERT INTO product_profile_links (id, product_id, compatibility_profile_id, relation_type, notes) VALUES
      ('ppl1','P_case','CP_case','compatible','snug fit'),
      ('ppl2','P_glass','CP_glass','compatible',NULL),
      ('ppl3','P_charger','CP_charger','recommended',NULL),
      ('ppl4','P_battery','CP_batt','required',NULL),
      ('ppl5','P_case','CP_inactive','compatible',NULL);
    INSERT INTO product_graph_edges (id, source_product_id, target_product_id, edge_type, approval_state, status) VALUES
      ('e1','P_case','P_extra','accessory_for','approved','active'),
      ('e2','P_case','P_pending','recommended_with','pending','active');
  `);
}

function svc(db: DatabaseSync): MobileKnowledgeCompatibilityBridgeService {
  return new MobileKnowledgeCompatibilityBridgeService(db as unknown as SqliteHandle);
}

test('A. mobile profile resolves to a device model; missing profile is empty+warning; blank id throws', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const res = s.getCompatibleAccessoriesForMobileProfile({ mobileProfileId: 'MP1' });
  assert.equal(res.ok, true);
  assert.equal(res.deviceModelId, 'DM1');
  assert.ok(res.items.length >= 3, 'MP1 should resolve compatible accessories');

  const missing = s.getCompatibleAccessoriesForMobileProfile({ mobileProfileId: 'NOPE' });
  assert.equal(missing.items.length, 0);
  assert.ok(missing.warnings.some((w) => w.includes('no device model')), 'missing profile must warn');

  assert.throws(() => s.getCompatibleAccessoriesForMobileProfile({ mobileProfileId: '   ' }), /required/);
});

test('B1. empty device model returns safely; archived profile is excluded', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const empty = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM_EMPTY' });
  assert.equal(empty.items.length, 0);
  assert.equal(empty.summary.total, 0);
  assert.ok(empty.warnings.some((w) => w.includes('no governed compatibility')));
  // The archived (inactive) profile CP_inactive must never surface for DM1.
  const dm1 = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', includeRepairParts: true });
  assert.ok(!dm1.items.some((i) => i.compatibilityProfileId === 'CP_inactive'), 'archived profile excluded');
});

test('B2. default query groups exact/shared/risky and excludes repair parts', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const r = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1' });
  const ids = r.items.map((i) => i.productId).sort();
  assert.deepEqual(ids, ['P_case', 'P_charger', 'P_glass'], 'repair part P_battery excluded by default');
  assert.deepEqual(r.groups.exactFit.map((i) => i.productId), ['P_case']);
  assert.deepEqual(r.groups.sharedFit.map((i) => i.productId), ['P_glass']);
  // P_charger is relation 'recommended' -> lands in the recommended bucket (checked before risk tier).
  assert.deepEqual(r.groups.recommended.map((i) => i.productId), ['P_charger']);
  assert.equal(r.groups.repairParts.length, 0);
  // Variant-specific flag from device_profile_links.device_variant_id.
  assert.equal(r.items.find((i) => i.productId === 'P_glass')!.isVariantSpecific, true);
  assert.equal(r.items.find((i) => i.productId === 'P_case')!.isVariantSpecific, false);
  assert.equal(r.items.find((i) => i.productId === 'P_case')!.riskLabel, 'exact');
});

test('B3. includeRepairParts toggles repair/part/board fit rows', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const without = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', includeRepairParts: false });
  assert.ok(!without.items.some((i) => i.productId === 'P_battery'));
  const withRepair = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', includeRepairParts: true });
  assert.ok(withRepair.items.some((i) => i.productId === 'P_battery'));
  assert.deepEqual(withRepair.groups.repairParts.map((i) => i.productId), ['P_battery']);
  assert.equal(withRepair.summary.repairPartsCount, 1);
});

test('B4. graph edges are ignored unless requested, and only approved+active edges are added', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const off = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', includeGraphEdges: false });
  assert.ok(!off.items.some((i) => i.productId === 'P_extra'), 'graph off => no P_extra');

  const on = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', includeGraphEdges: true });
  assert.ok(on.items.some((i) => i.productId === 'P_extra'), 'approved edge P_case->P_extra added');
  assert.ok(!on.items.some((i) => i.productId === 'P_pending'), 'pending edge P_case->P_pending excluded');
  const extra = on.items.find((i) => i.productId === 'P_extra')!;
  assert.equal(extra.compatibilityType, 'graph');
  assert.equal(extra.approvalState, 'approved');
});

test('C. summary returns counts only and handles empty/missing model', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const sum = s.getCompatibilitySummaryForMobileProfile({ mobileProfileId: 'MP1', includeRepairParts: true });
  assert.equal(sum.summary.total, 4);
  assert.equal(sum.summary.exactFitCount, 1);
  assert.equal(sum.summary.sharedFitCount, 1);
  assert.equal(sum.summary.repairPartsCount, 1);
  assert.equal(sum.summary.riskyVerifyCount, 0); // charger is 'recommended' bucket, not risky
  assert.equal((sum as unknown as { items?: unknown }).items, undefined, 'summary must not carry item rows');

  const missing = s.getCompatibilitySummaryForMobileProfile({ mobileProfileId: 'GONE' });
  assert.equal(missing.summary.total, 0);
  assert.ok(missing.warnings.length >= 1);
});

test('D. limit is bounded and never negative/huge', () => {
  const db = freshDb(); seed(db); const s = svc(db);
  const one = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', includeRepairParts: true, limit: 1 });
  assert.equal(one.items.length, 1);
  assert.ok(one.warnings.some((w) => w.includes('truncated')));
  const clamped = s.getCompatibleAccessoriesForDeviceModel({ deviceModelId: 'DM1', limit: -5 });
  assert.ok(clamped.items.length >= 1, 'invalid limit falls back to a safe minimum of 1+');
});
