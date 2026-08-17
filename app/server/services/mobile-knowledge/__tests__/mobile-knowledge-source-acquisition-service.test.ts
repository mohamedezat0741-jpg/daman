import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeSourceAcquisitionService } from '../mobile-knowledge-source-acquisition.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG_122 = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const FIX = (p: string) => readFileSync(resolve(ROOT, 'docs/mobile-knowledge/source-acquisition-fixtures/', p), 'utf8');

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE device_brands (id TEXT PRIMARY KEY, normalized_name TEXT);');
  db.exec('CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, normalized_name TEXT);');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);');
  db.exec(MIG_122);
  db.exec(`INSERT INTO device_brands (id, normalized_name) VALUES ('b1', 'samsung');`);
  db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('m1', 'b1', 'galaxy a15');`);
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1', 'm1');`);
  return db;
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const ALL6 = ['mobile_device_source_facts', 'mobile_device_box_contents', 'mobile_device_accessory_requirements', 'mobile_device_fitment_dimensions', 'mobile_device_compatibility_facts', 'mobile_device_accessory_fact_history'];

test('1. analyze CSV -> preview, writes nothing, flags out-of-scope + unknown columns, resolves profile', () => {
  const db = freshDb();
  const before = ALL6.map((t) => count(db, t));
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const r = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'supplier-accessories-basic.csv', rawText: FIX('supplier-accessories-basic.csv') });
  assert.equal(r.preview.detectedType, 'csv');
  assert.ok(r.preview.outOfScopeColumns.includes('retail_price') && r.preview.outOfScopeColumns.includes('stock'), 'price/stock flagged out-of-scope');
  assert.ok(r.preview.unknownColumns.includes('mystery_column'), 'unknown column surfaced');
  assert.ok(r.preview.accessoryRequirementCandidates.some((c) => c.accessoryType === 'cable' && c.requirementKey === 'connector_type' && c.requirementValue === 'usb_c' && c.mobileDeviceProfileId === 'mp1'), 'usb_c cable requirement resolved to mp1');
  assert.ok(r.preview.accessoryRequirementCandidates.some((c) => c.requirementKey === 'min_wattage' && c.numericValue === 25), 'wattage mapped numeric');
  assert.ok(r.preview.compatibilityFactCandidates.some((c) => c.compatibilityScope === 'candidate_only' && c.knowledgeStatus === 'needs_review'), 'fit note -> candidate_only needs_review');
  assert.ok(r.preview.proposedRoutes.includes('accessory_facts'));
  // supplier_sku never becomes a product id
  assert.ok(!JSON.stringify(r.preview).includes('"productId"'), 'no productId produced');
  assert.deepEqual(ALL6.map((t) => count(db, t)), before, 'analyze writes nothing');
});

test('2. analyze JSON -> preview, writes nothing', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const r = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.json', rawText: FIX('supplier-accessories-basic.json') });
  assert.equal(r.preview.detectedType, 'json');
  assert.ok(r.preview.accessoryRequirementCandidates.length >= 4);
  assert.equal(count(db, 'mobile_device_accessory_requirements'), 0);
});

test('3. analyze saved HTML -> table parsed text-only, defaults needs_review', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const r = svc.analyzeSource({ sourceKind: 'saved_html_extracted', fileName: 'saved-html-sample.html', rawText: FIX('saved-html-sample.html') });
  assert.equal(r.preview.detectedType, 'saved_html');
  assert.ok(r.preview.accessoryRequirementCandidates.every((c) => c.knowledgeStatus === 'needs_review'), 'saved html facts are needs_review');
});

test('4. analyze TXT technician notes -> notes recognized', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const r = svc.analyzeSource({ sourceKind: 'technician_verified', fileName: 'technician-notes.txt', rawText: FIX('technician-notes.txt') });
  assert.equal(r.preview.detectedType, 'txt');
  assert.ok(r.preview.detectedColumns.includes('screen_family'));
});

test('5. rejects oversized text and unsupported type', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  assert.throws(() => svc.analyzeSource({ rawText: 'x'.repeat(2_000_001) }), /max text size/);
  assert.throws(() => svc.analyzeSource({ rawText: '   ' }), /unsupported source type/);
});

test('6. approve requires approve===true and actorId', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const a = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.csv', rawText: FIX('supplier-accessories-basic.csv') });
  assert.throws(() => svc.approveSourceAcquisitionRoute({ sessionId: a.sessionId, route: 'accessory_facts', actorId: 'u1', approve: false }), /approve===true/);
  assert.throws(() => svc.approveSourceAcquisitionRoute({ sessionId: a.sessionId, route: 'accessory_facts', actorId: '', approve: true }), /actorId/);
});

test('7. approve accessory_facts persists ONLY the 6 tables via MKI-9D; products untouched', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const a = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.csv', rawText: FIX('supplier-accessories-basic.csv') });
  const res = svc.approveSourceAcquisitionRoute({ sessionId: a.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  assert.equal(res.persisted, true);
  assert.ok(count(db, 'mobile_device_accessory_requirements') >= 4, 'requirements written');
  assert.ok(count(db, 'mobile_device_compatibility_facts') >= 1, 'compat candidate written');
  assert.ok(count(db, 'mobile_device_accessory_fact_history') >= 5, 'history written');
  assert.equal(count(db, 'products'), 0, 'products table untouched');
});

test('8. accessory_facts route is idempotent (second import inserts 0)', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const a1 = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.csv', rawText: FIX('supplier-accessories-basic.csv') });
  const r1 = svc.approveSourceAcquisitionRoute({ sessionId: a1.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  const afterFirst = count(db, 'mobile_device_accessory_requirements');
  const a2 = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.csv', rawText: FIX('supplier-accessories-basic.csv') });
  const r2 = svc.approveSourceAcquisitionRoute({ sessionId: a2.sessionId, route: 'accessory_facts', actorId: 'user-admin', approve: true });
  assert.equal((r2.result.approve as any).inserted, 0, 'second import inserts 0');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), afterFirst, 'no duplicate rows');
  assert.ok((r1.result.approve as any).inserted > 0);
});

test('9. compatibility_studio_review produces a review payload only, writes nothing', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const a = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.csv', rawText: FIX('supplier-accessories-basic.csv') });
  const res = svc.approveSourceAcquisitionRoute({ sessionId: a.sessionId, route: 'compatibility_studio_review', actorId: 'user-admin', approve: true });
  assert.equal(res.persisted, false);
  assert.ok((res.result.count as number) >= 1);
  assert.equal(count(db, 'mobile_device_compatibility_facts'), 0, 'no governed/candidate rows written on review route');
});

test('10. reject deletes the session', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const a = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'x.csv', rawText: FIX('supplier-accessories-basic.csv') });
  assert.equal(svc.rejectSourceAcquisitionSession({ sessionId: a.sessionId }).rejected, true);
  assert.equal(svc.getSourceAcquisitionSession(a.sessionId).exists, false);
});

test('11. analyze XLSX (base64 via exceljs, in-memory) parses first sheet', async () => {
  const db = freshDb();
  const ExcelJS = (await import('exceljs')).default as typeof import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(['accessory_type', 'compatible_brand', 'compatible_model', 'connector', 'retail_price']);
  ws.addRow(['cable', 'Samsung', 'Galaxy A15', 'usb_c', 45]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer() as ArrayBuffer);
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const r = await svc.analyzeSourceAsync({ sourceKind: 'supplier_verified', fileName: 'x.xlsx', base64: buf.toString('base64') });
  assert.equal(r.preview.detectedType, 'xlsx');
  assert.ok(r.preview.outOfScopeColumns.includes('retail_price'), 'xlsx price flagged out-of-scope');
  assert.ok(r.preview.accessoryRequirementCandidates.some((c) => c.requirementValue === 'usb_c' && c.mobileDeviceProfileId === 'mp1'));
});

test('12. MKI-15: rowDiagnostics carry normalized producedRequirements (key=value) for the review table', () => {
  const db = freshDb();
  const svc = new MobileKnowledgeSourceAcquisitionService({ db: db as any });
  const CSV = [
    'accessory_type,compatible_brand,compatible_model,connector,wattage',
    'cable,Samsung,Galaxy A15,usb_c,',
    'charger,Samsung,Galaxy A15,usb_c,25',
  ].join('\n');
  const r = svc.analyzeSource({ sourceKind: 'supplier_verified', fileName: 'pr.csv', rawText: CSV });
  const rows = r.preview.rowDiagnostics as Array<{ rowIndex: number; producedRequirements: Array<{ requirementKey: string; requirementValue: string }>; producedRequirementKeys: string[] }>;
  assert.equal(rows.length, 2);
  const r1 = rows.find((x) => x.rowIndex === 1)!;
  const r2 = rows.find((x) => x.rowIndex === 2)!;
  assert.deepEqual(r1.producedRequirements, [{ requirementKey: 'connector_type', requirementValue: 'usb_c' }]);
  assert.ok(r2.producedRequirements.some((f) => f.requirementKey === 'min_wattage' && f.requirementValue === '25'));
  // keys stay consistent with the pre-existing producedRequirementKeys field (backward compatible).
  for (const row of rows) assert.deepEqual(row.producedRequirements.map((f) => f.requirementKey), row.producedRequirementKeys);
});
