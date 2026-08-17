import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeSupplierOnboardingService } from '../mobile-knowledge-supplier-onboarding.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG122 = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIG123 = readFileSync(resolve(ROOT, 'app/server/db/migrations/123_mobile_knowledge_source_acquisition_suppliers.sql'), 'utf8');

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE device_brands (id TEXT PRIMARY KEY, normalized_name TEXT);');
  db.exec('CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, normalized_name TEXT);');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);');
  db.exec(MIG122);
  db.exec(MIG123);
  db.exec(`INSERT INTO device_brands (id, normalized_name) VALUES ('b1','samsung');`);
  db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('m1','b1','galaxy a15');`);
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1','m1');`);
  return db;
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const CSV = [
  'Item Kind,Maker,Device,Plug,Watt,Retail Price,Stock Qty,SKU,Remark',
  'cable,Samsung,Galaxy A15,usb_c,,199,10,SKU-A,Fast cable',
  'charger,Samsung,Galaxy A15,usb_c,25,299,5,SKU-B,25W charger fits A15 and A15 5G',
].join('\n');
const MAPPING = { 'Item Kind': 'accessory_type', Maker: 'brand', Device: 'model', Plug: 'connector', Watt: 'wattage', 'Retail Price': 'out_of_scope', 'Stock Qty': 'out_of_scope', SKU: 'supplier_sku_external', Remark: 'notes' };

test('1. supplier CRUD works', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const { id } = svc.createSupplierProfile({ supplierName: 'Acme', supplierCode: 'ACME', sourceKind: 'supplier' });
  assert.ok(id);
  assert.equal(svc.listSupplierProfiles().suppliers.length, 1);
  assert.equal(svc.updateSupplierProfile({ id, notes: 'preferred' }).updated, true);
  assert.equal((svc.getSupplierProfile(id).supplier as any).notes, 'preferred');
  assert.throws(() => svc.createSupplierProfile({ supplierName: 'X', sourceKind: 'nope' }), /invalid sourceKind/);
});

test('2. template create rejects forbidden mapping targets; allows out_of_scope', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const sup = svc.createSupplierProfile({ supplierName: 'Acme', sourceKind: 'supplier' });
  assert.throws(() => svc.createMappingTemplate({ supplierId: sup.id, templateName: 'bad', sourceType: 'csv', routeType: 'accessory_facts', mapping: { 'Retail Price': 'price' } }), /forbidden mapping target/);
  assert.throws(() => svc.createMappingTemplate({ supplierId: sup.id, templateName: 'bad2', sourceType: 'csv', routeType: 'accessory_facts', mapping: { SKU: 'product_id' } }), /forbidden mapping target/);
  assert.throws(() => svc.createMappingTemplate({ supplierId: sup.id, templateName: 'bad3', sourceType: 'csv', routeType: 'accessory_facts', mapping: { Col: 'wat' } }), /unknown mapping target/);
  const t = svc.createMappingTemplate({ supplierId: sup.id, templateName: 'ok', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAPPING });
  assert.ok(t.id);
});

test('3. template list/get/deactivate + audit', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const t = svc.createMappingTemplate({ templateName: 'ok', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAPPING, actorId: 'u1' });
  assert.equal(svc.listMappingTemplates().templates.length, 1);
  assert.ok(svc.getMappingTemplate(t.id).template);
  assert.equal(svc.deactivateMappingTemplate({ id: t.id, actorId: 'u1' }).deactivated, true);
  assert.equal(svc.listMappingTemplates().templates.length, 0);
  assert.ok(count(db, 'mobile_knowledge_source_template_audit') >= 2, 'created + deactivated audit rows');
});

test('4. analyzeWithTemplate maps custom headers, flags out-of-scope, writes nothing', async () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const t = svc.createMappingTemplate({ templateName: 'ok', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAPPING });
  const before = count(db, 'mobile_device_accessory_requirements');
  const r = await svc.analyzeWithTemplate({ templateId: t.id, fileName: 'x.csv', rawText: CSV });
  const preview = r.preview as any;
  assert.equal(preview.detectedType, 'csv');
  assert.ok(preview.outOfScopeColumns.includes('Retail Price') && preview.outOfScopeColumns.includes('Stock Qty'), 'price/stock out-of-scope via mapping');
  assert.ok(preview.accessoryRequirementCandidates.some((c: any) => c.requirementKey === 'connector_type' && c.requirementValue === 'usb_c' && c.mobileDeviceProfileId === 'mp1'), 'custom header Plug mapped to connector');
  assert.ok(preview.accessoryRequirementCandidates.some((c: any) => c.requirementKey === 'min_wattage'), 'custom header Watt mapped to wattage');
  assert.ok(!JSON.stringify(preview).includes('"productId"'), 'SKU never becomes product id');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), before, 'analyze writes no facts');
});

test('5. approveWithTemplateRoute requires approve:true and actorId', async () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const t = svc.createMappingTemplate({ templateName: 'ok', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAPPING });
  const a = await svc.analyzeWithTemplate({ templateId: t.id, fileName: 'x.csv', rawText: CSV });
  assert.throws(() => svc.approveWithTemplateRoute({ templateId: t.id, sessionId: a.sessionId, route: 'accessory_facts', actorId: 'u1', approve: false }), /approve===true/);
  assert.throws(() => svc.approveWithTemplateRoute({ templateId: t.id, sessionId: a.sessionId, route: 'accessory_facts', actorId: '', approve: true }), /actorId/);
});

test('6. approve accessory_facts persists via MKI-9D (6 tables only); products untouched; audit used', async () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const t = svc.createMappingTemplate({ templateName: 'ok', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAPPING });
  const a = await svc.analyzeWithTemplate({ templateId: t.id, fileName: 'x.csv', rawText: CSV });
  const res = svc.approveWithTemplateRoute({ templateId: t.id, sessionId: a.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  assert.equal(res.persisted, true);
  assert.ok(count(db, 'mobile_device_accessory_requirements') >= 2, 'requirements written via MKI-9D');
  assert.equal(count(db, 'products'), 0, 'products untouched');
  assert.ok(count(db, 'mobile_knowledge_source_template_audit') >= 2, 'used audit written');
});

test('7. accessory route is idempotent (second run inserts 0)', async () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const t = svc.createMappingTemplate({ templateName: 'ok', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAPPING });
  const a1 = await svc.analyzeWithTemplate({ templateId: t.id, fileName: 'x.csv', rawText: CSV });
  svc.approveWithTemplateRoute({ templateId: t.id, sessionId: a1.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  const after1 = count(db, 'mobile_device_accessory_requirements');
  const a2 = await svc.analyzeWithTemplate({ templateId: t.id, fileName: 'x.csv', rawText: CSV });
  const r2 = svc.approveWithTemplateRoute({ templateId: t.id, sessionId: a2.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  assert.equal((r2.result.approve as any).inserted, 0, 'second import inserts 0');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), after1, 'no duplicate facts');
});
