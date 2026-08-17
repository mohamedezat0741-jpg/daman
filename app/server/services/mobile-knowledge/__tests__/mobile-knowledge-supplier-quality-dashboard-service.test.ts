import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeSupplierOnboardingService } from '../mobile-knowledge-supplier-onboarding.service.js';
import { MobileKnowledgeSupplierQualityDashboardService, computeRecommendedAction } from '../mobile-knowledge-supplier-quality-dashboard.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG122 = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIG123 = readFileSync(resolve(ROOT, 'app/server/db/migrations/123_mobile_knowledge_source_acquisition_suppliers.sql'), 'utf8');
const PILOT = 'docs/mobile-knowledge/source-acquisition-fixtures/real-supplier-pilot';
const fix = (p: string) => readFileSync(resolve(ROOT, PILOT, p), 'utf8');
const ALPHA_MAP = { SKU: 'supplier_sku_external', Brand: 'brand', Model: 'model', Type: 'accessory_type', Connector: 'connector', Wattage: 'wattage', 'Retail Price': 'out_of_scope', 'Stock Qty': 'out_of_scope', Notes: 'notes' };
const DELTA_MAP = { Type: 'accessory_type', Brand: 'brand', Model: 'model', Connector: 'connector', Wattage: 'wattage', Notes: 'notes', SKU: 'supplier_sku_external' };
const MESSY_CSV = ['colA,colB,colC,colD,Brand,Model', 'x,y,z,w,Samsung,Galaxy A15'].join('\n');
const MESSY_MAP = { Brand: 'brand', Model: 'model' };

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE device_brands (id TEXT PRIMARY KEY, normalized_name TEXT);');
  db.exec('CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, normalized_name TEXT);');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);');
  db.exec(MIG122); db.exec(MIG123);
  db.exec(`INSERT INTO device_brands (id, normalized_name) VALUES ('b1','samsung');`);
  db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('m1','b1','galaxy a15');`);
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1','m1');`);
  return db;
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;

test('1. computeRecommendedAction thresholds', () => {
  assert.equal(computeRecommendedAction({ safetyScore: 30, mappingCoveragePercent: 90, unknownColumns: 0, conflictCount: 0 }), 'unsafe_rejected');
  assert.equal(computeRecommendedAction({ safetyScore: 100, mappingCoveragePercent: 90, unknownColumns: 0, conflictCount: 1 }), 'conflict_review_required');
  assert.equal(computeRecommendedAction({ safetyScore: 100, mappingCoveragePercent: 90, unknownColumns: 0, conflictCount: 0 }), 'ready_for_real_files_with_review');
  assert.equal(computeRecommendedAction({ safetyScore: 75, mappingCoveragePercent: 75, unknownColumns: 0, conflictCount: 0 }), 'ready_for_review');
  assert.equal(computeRecommendedAction({ safetyScore: 100, mappingCoveragePercent: 50, unknownColumns: 5, conflictCount: 0 }), 'needs_mapping_improvement');
  // never an auto-approve/governed status
  for (const s of ['auto_approved', 'governed', 'production_auto_import']) assert.notEqual(computeRecommendedAction({ safetyScore: 100, mappingCoveragePercent: 100, unknownColumns: 0, conflictCount: 0 }), s);
});

async function seedSuppliers(db: DatabaseSync) {
  const on = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const alpha = on.createSupplierProfile({ supplierName: 'Alpha', sourceKind: 'supplier' });
  const alphaT = on.createMappingTemplate({ supplierId: alpha.id, templateName: 'Alpha T', sourceType: 'csv', routeType: 'accessory_facts', mapping: ALPHA_MAP });
  const delta = on.createSupplierProfile({ supplierName: 'Delta', sourceKind: 'supplier' });
  const deltaT = on.createMappingTemplate({ supplierId: delta.id, templateName: 'Delta T', sourceType: 'json', routeType: 'accessory_facts', mapping: DELTA_MAP });
  const messy = on.createSupplierProfile({ supplierName: 'Messy', sourceKind: 'supplier' });
  const messyT = on.createMappingTemplate({ supplierId: messy.id, templateName: 'Messy T', sourceType: 'csv', routeType: 'accessory_facts', mapping: MESSY_MAP });
  const idle = on.createSupplierProfile({ supplierName: 'Idle', sourceKind: 'supplier' }); // no template
  return { on, alpha, alphaT, delta, deltaT, messy, messyT, idle };
}

test('2. dashboard summarizes library + readiness; ready/messy/inactive', async () => {
  const db = freshDb();
  const { alphaT, messyT } = await seedSuppliers(db);
  const before = ALL_WRITE_CHECK(db);
  const svc = new MobileKnowledgeSupplierQualityDashboardService({ db: db as any });
  // alpha alone (no delta sample) -> no conflict -> ready_for_real_files_with_review
  const dash = await svc.getSupplierQualityDashboard({ samples: [{ templateId: alphaT.id, rawText: fix('supplier-alpha-accessories.csv'), fileName: 'a.csv' }, { templateId: messyT.id, rawText: MESSY_CSV, fileName: 'm.csv' }] });
  const byName = Object.fromEntries(dash.suppliers.map((s) => [s.supplierName, s]));
  assert.equal(byName.Alpha.recommendedAction, 'ready_for_real_files_with_review');
  assert.ok(byName.Alpha.mappingCoveragePercent! >= 85);
  assert.equal(byName.Messy.recommendedAction, 'needs_mapping_improvement');
  assert.ok(byName.Messy.unknownColumns! >= 3);
  assert.equal(byName.Idle.recommendedAction, 'inactive');
  assert.equal(byName.Idle.activeTemplateCount, 0);
  assert.deepEqual(ALL_WRITE_CHECK(db), before, 'dashboard writes nothing');
});

test('3. conflict supplier marked conflict_review_required when conflicting samples present', async () => {
  const db = freshDb();
  const { alphaT, deltaT } = await seedSuppliers(db);
  const svc = new MobileKnowledgeSupplierQualityDashboardService({ db: db as any });
  const dash = await svc.getSupplierQualityDashboard({ samples: [{ templateId: alphaT.id, rawText: fix('supplier-alpha-accessories.csv') }, { templateId: deltaT.id, rawText: fix('supplier-delta-conflict.json') }] });
  const byName = Object.fromEntries(dash.suppliers.map((s) => [s.supplierName, s]));
  assert.equal(byName.Alpha.recommendedAction, 'conflict_review_required');
  assert.equal(byName.Delta.recommendedAction, 'conflict_review_required');
  assert.ok(dash.conflictCount >= 1);
});

test('4. getSupplierConflictSummary reports connector + wattage conflicts with severity/action', async () => {
  const db = freshDb();
  const { alphaT, deltaT } = await seedSuppliers(db);
  const svc = new MobileKnowledgeSupplierQualityDashboardService({ db: db as any });
  const r = await svc.getSupplierConflictSummary({ samples: [{ templateId: alphaT.id, supplierName: 'Alpha', rawText: fix('supplier-alpha-accessories.csv') }, { templateId: deltaT.id, supplierName: 'Delta', rawText: fix('supplier-delta-conflict.json') }] });
  assert.ok(r.conflicts.some((c) => c.requirementKey === 'connector_type' && c.severity === 'high' && c.action === 'verify_in_compatibility_studio'));
  assert.ok(r.conflicts.some((c) => c.requirementKey === 'min_wattage'));
});

test('5. getSupplierTemplateQualitySummary is read-only and advisory', async () => {
  const db = freshDb();
  const { alphaT } = await seedSuppliers(db);
  const before = count(db, 'mobile_device_accessory_requirements');
  const svc = new MobileKnowledgeSupplierQualityDashboardService({ db: db as any });
  const r = await svc.getSupplierTemplateQualitySummary({ templateId: alphaT.id, rawText: fix('supplier-alpha-accessories.csv') });
  assert.ok(r.quality.mappingCoveragePercent >= 85);
  assert.ok(['ready_for_real_files_with_review', 'ready_for_review'].includes(r.recommendedAction));
  assert.equal(count(db, 'mobile_device_accessory_requirements'), before, 'no fact writes');
});

function ALL_WRITE_CHECK(db: DatabaseSync) {
  return ['mobile_device_accessory_requirements', 'mobile_device_compatibility_facts', 'mobile_device_accessory_fact_history', 'products'].map((t) => count(db, t));
}
