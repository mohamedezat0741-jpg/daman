import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeSupplierOnboardingService } from '../mobile-knowledge-supplier-onboarding.service.js';
import { detectCrossSupplierConflicts } from '../mobile-knowledge-supplier-quality.service.js';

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

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE device_brands (id TEXT PRIMARY KEY, normalized_name TEXT);');
  db.exec('CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, normalized_name TEXT);');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);');
  for (const t of ['compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges', 'product_mobile_profile_links', 'mobile_accessory_compatibility']) db.exec(`CREATE TABLE ${t} (id TEXT PRIMARY KEY);`);
  db.exec(MIG122); db.exec(MIG123);
  db.exec(`INSERT INTO device_brands (id, normalized_name) VALUES ('b1','samsung');`);
  db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('m1','b1','galaxy a15');`);
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1','m1');`);
  return db;
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const FORBIDDEN = ['products', 'compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges', 'product_mobile_profile_links', 'mobile_accessory_compatibility'];

const SUPPLIERS: Array<{ name: string; kind: string; type: string; file: string; mapping: Record<string, string> }> = [
  { name: 'Alpha', kind: 'supplier', type: 'csv', file: 'supplier-alpha-accessories.csv', mapping: { SKU: 'supplier_sku_external', Brand: 'brand', Model: 'model', Type: 'accessory_type', Connector: 'connector', Wattage: 'wattage', 'Retail Price': 'out_of_scope', 'Stock Qty': 'out_of_scope', Notes: 'notes' } },
  { name: 'Beta', kind: 'supplier', type: 'json', file: 'supplier-beta-screens.json', mapping: { Item: 'accessory_type', Make: 'brand', 'Device Model': 'model', 'Fit Family': 'screen_family', 'Case Fit': 'case_family', 'السعر': 'out_of_scope', Qty: 'out_of_scope', Remark: 'notes' } },
  { name: 'Gamma', kind: 'supplier', type: 'csv', file: 'supplier-gamma-arabic.csv', mapping: { 'كود': 'supplier_sku_external', 'الماركة': 'brand', 'الموديل': 'model', 'النوع': 'accessory_type', 'مدخل الشحن': 'connector', 'وات': 'wattage', 'السعر': 'out_of_scope', 'الكمية': 'out_of_scope', 'ملاحظات': 'notes' } },
  { name: 'Delta', kind: 'supplier', type: 'json', file: 'supplier-delta-conflict.json', mapping: { Type: 'accessory_type', Brand: 'brand', Model: 'model', Connector: 'connector', Wattage: 'wattage', Notes: 'notes', SKU: 'supplier_sku_external' } },
  { name: 'Technician', kind: 'technician', type: 'txt', file: 'supplier-technician-notes.txt', mapping: { accessory_type: 'accessory_type', brand: 'brand', model: 'model', screen_family: 'screen_family', notes: 'notes', verified_by: 'ignored', last_verified_at: 'ignored' } },
];

async function runPilot(db: DatabaseSync) {
  const svc = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const entries: Array<{ supplier: string; preview: any; quality: any; sessionId: string; templateId: string }> = [];
  for (const s of SUPPLIERS) {
    const sup = svc.createSupplierProfile({ supplierName: s.name, sourceKind: s.kind });
    const tpl = svc.createMappingTemplate({ supplierId: sup.id, templateName: `${s.name} Template`, sourceType: s.type, routeType: 'accessory_facts', mapping: s.mapping });
    const r = await svc.analyzeWithTemplateQuality({ templateId: tpl.id, fileName: s.file, rawText: fix(s.file) });
    entries.push({ supplier: s.name, preview: r.preview, quality: r.quality, sessionId: r.sessionId, templateId: tpl.id });
  }
  return { svc, entries };
}

test('1. all pilot fixtures analyze via templates and write nothing; price/stock flagged; Arabic maps', async () => {
  const db = freshDb();
  const before = count(db, 'mobile_device_accessory_requirements');
  const { entries } = await runPilot(db);
  const byName = Object.fromEntries(entries.map((e) => [e.supplier, e]));
  // Alpha: clean, Extra Field unknown, price/stock out-of-scope
  assert.ok(byName.Alpha.preview.outOfScopeColumns.includes('Retail Price') && byName.Alpha.preview.outOfScopeColumns.includes('Stock Qty'));
  assert.ok(byName.Alpha.preview.unknownColumns.includes('Extra Field'));
  assert.ok(byName.Alpha.preview.accessoryRequirementCandidates.some((c: any) => c.requirementValue === 'usb_c' && c.mobileDeviceProfileId === 'mp1'));
  // Gamma: Arabic headers mapped via template
  assert.ok(byName.Gamma.preview.outOfScopeColumns.includes('السعر') && byName.Gamma.preview.outOfScopeColumns.includes('الكمية'), 'arabic price/qty flagged');
  assert.ok(byName.Gamma.preview.accessoryRequirementCandidates.some((c: any) => c.requirementKey === 'connector_type' && c.mobileDeviceProfileId === 'mp1'), 'arabic connector mapped');
  // Beta: screen/case family mapped
  assert.ok(byName.Beta.preview.accessoryRequirementCandidates.some((c: any) => c.requirementKey === 'screen_fit_family'));
  // no productId anywhere
  for (const e of entries) assert.ok(!JSON.stringify(e.preview).includes('"productId"'));
  assert.equal(count(db, 'mobile_device_accessory_requirements'), before, 'analyze writes nothing');
});

test('2. cross-supplier conflict detected (Alpha usb_c vs Delta lightning), not overwriting', async () => {
  const db = freshDb();
  const { entries } = await runPilot(db);
  const conflicts = detectCrossSupplierConflicts(entries.map((e) => ({ supplier: e.supplier, preview: e.preview })));
  assert.ok(conflicts.some((c) => c.accessoryType === 'cable' && c.requirementKey === 'connector_type' && c.values.length >= 2), 'connector conflict detected across suppliers');
});

test('3. approve safe supplier (Alpha) writes only allowed tables; forbidden unchanged; idempotent', async () => {
  const db = freshDb();
  const { svc, entries } = await runPilot(db);
  const forbiddenBefore = FORBIDDEN.map((t) => count(db, t));
  const alpha = entries.find((e) => e.supplier === 'Alpha')!;
  const res = svc.approveWithTemplateRoute({ templateId: alpha.templateId, sessionId: alpha.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  assert.equal(res.persisted, true);
  assert.ok(count(db, 'mobile_device_accessory_requirements') >= 2, 'alpha requirements written');
  assert.deepEqual(FORBIDDEN.map((t) => count(db, t)), forbiddenBefore, 'forbidden tables unchanged');
  // idempotency: re-analyze + re-approve same alpha fixture
  const a2 = await svc.analyzeWithTemplateQuality({ templateId: alpha.templateId, fileName: 'supplier-alpha-accessories.csv', rawText: fix('supplier-alpha-accessories.csv') });
  const after1 = count(db, 'mobile_device_accessory_requirements');
  const r2 = svc.approveWithTemplateRoute({ templateId: alpha.templateId, sessionId: a2.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  assert.equal((r2.result.approve as any).inserted, 0, 'second approve inserts 0');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), after1, 'no duplicate facts');
});

test('4. quality metrics: clean Alpha high coverage; Delta conflict decision to skip', async () => {
  const db = freshDb();
  const { entries } = await runPilot(db);
  const byName = Object.fromEntries(entries.map((e) => [e.supplier, e]));
  assert.ok(byName.Alpha.quality.mappingCoveragePercent >= 70, 'alpha coverage high');
  assert.ok(byName.Alpha.quality.candidateCount >= 2);
  // Delta single-file has no intra-file conflict, but cross-supplier conflict drives the skip decision.
  const conflicts = detectCrossSupplierConflicts(entries.map((e) => ({ supplier: e.supplier, preview: e.preview })));
  const deltaInConflict = conflicts.some((c) => c.values.some((v) => v.supplier === 'Delta'));
  assert.ok(deltaInConflict, 'delta participates in a detected conflict -> skip/needs_review');
});
