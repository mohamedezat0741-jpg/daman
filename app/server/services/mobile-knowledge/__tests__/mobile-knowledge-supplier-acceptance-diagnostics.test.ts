import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeSupplierOnboardingService } from '../mobile-knowledge-supplier-onboarding.service.js';
import { MobileKnowledgeSupplierAcceptanceService } from '../mobile-knowledge-supplier-acceptance.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIG122 = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');
const MIG123 = readFileSync(resolve(ROOT, 'app/server/db/migrations/123_mobile_knowledge_source_acquisition_suppliers.sql'), 'utf8');
const MIG125 = readFileSync(resolve(ROOT, 'app/server/db/migrations/125_mobile_accessory_fact_lifecycle.sql'), 'utf8');
const MAP = { Type: 'accessory_type', Brand: 'brand', Model: 'model', Connector: 'connector', Wattage: 'wattage', Price: 'out_of_scope', SKU: 'supplier_sku_external', Notes: 'notes' };

function freshDb(extraModels: Array<[string, string, string]> = []): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE device_brands (id TEXT PRIMARY KEY, normalized_name TEXT);');
  db.exec('CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, normalized_name TEXT);');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT);');
  db.exec(MIG122); db.exec(MIG123); db.exec(MIG125);
  db.exec(`INSERT INTO device_brands (id, normalized_name) VALUES ('b1','samsung');`);
  db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('m1','b1','galaxy a15');`);
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1','m1');`);
  for (const [id, brand, norm] of extraModels) db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('${id}','${brand}','${norm}');`);
  return db;
}
function make(db: DatabaseSync) {
  const on = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const sup = on.createSupplierProfile({ supplierName: 'Diag', sourceKind: 'supplier' });
  const tpl = on.createMappingTemplate({ supplierId: sup.id, templateName: 'Diag T', sourceType: 'csv', routeType: 'accessory_facts', mapping: MAP });
  return { on, tpl, svc: new MobileKnowledgeSupplierAcceptanceService({ db: db as any, onboarding: on }) };
}
const D = (p: any) => p.diagnostics as any;

test('1. rejection diagnostics: unknown brand, unknown model, unsupported type, missing type, invalid wattage — deterministic row numbers', async () => {
  const db = freshDb();
  const { tpl, svc } = make(db);
  const CSV = [
    'Type,Brand,Model,Connector,Wattage,Price,SKU',
    'cable,Samsung,Galaxy A15,usb_c,,199,S1',   // row1 ok
    'cable,Nokia,Lumia,usb_c,,150,S2',          // row2 brand_not_found
    'cable,Samsung,Galaxy Z99,usb_c,,150,S3',   // row3 model_not_found
    'gizmo,Samsung,Galaxy A15,,,150,S4',        // row4 unsupported_accessory_type
    ',Samsung,Galaxy A15,,,150,S5',             // row5 invalid_required_field (missing accessory type)
    'charger,Samsung,Galaxy A15,,abc,150,S6',   // row6 invalid_required_field (invalid wattage, no connector)
  ].join('\n');
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'r.csv' });
  const byRow = Object.fromEntries(D(p).rejectionDiagnostics.map((r: any) => [r.rowIndex, r.rejectionCode]));
  assert.equal(byRow[2], 'brand_not_found');
  assert.equal(byRow[3], 'model_not_found');
  assert.equal(byRow[4], 'unsupported_accessory_type');
  assert.equal(byRow[5], 'invalid_required_field');
  assert.equal(byRow[6], 'invalid_required_field');
  assert.equal(byRow[1], undefined, 'row1 is accepted, not rejected');
  // Arabic reason present + row provenance
  const r2 = D(p).rejectionDiagnostics.find((r: any) => r.rowIndex === 2);
  assert.ok(r2.reasonAr && r2.brand === 'Nokia' && r2.supplierSku === 'S2');
});

test('2. ambiguous_model detected when a brand has >1 model with the same normalized name', async () => {
  const db = freshDb([['m2', 'b1', 'galaxy dup'], ['m3', 'b1', 'galaxy dup']]);
  const { tpl, svc } = make(db);
  const CSV = ['Type,Brand,Model,Connector,Wattage,Price,SKU', 'cable,Samsung,Galaxy Dup,usb_c,,199,A1'].join('\n');
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'a.csv' });
  assert.equal(D(p).rejectionDiagnostics[0].rejectionCode, 'ambiguous_model');
});

test('3. duplicate diagnostics: source row + supplier sku + normalized fact; missing SKU not flagged', async () => {
  const db = freshDb();
  const { tpl, svc } = make(db);
  const CSV = [
    'Type,Brand,Model,Connector,Wattage,Price,SKU',
    'cable,Samsung,Galaxy A15,usb_c,,199,DUP',    // row1
    'cable,Samsung,Galaxy A15,usb_c,,199,DUP',    // row2 identical -> source_row + sku + normalized_fact
    'charger,Samsung,Galaxy A15,usb_c,25,199,DUP',// row3 same SKU -> supplier_sku dup
    'earphones,Samsung,Galaxy A15,usb_c,,199,',   // row4 no SKU -> not a sku duplicate
  ].join('\n');
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'd.csv' });
  const types = D(p).duplicateDiagnostics.map((d: any) => d.type);
  assert.ok(types.includes('duplicate_source_row'));
  assert.ok(types.includes('duplicate_supplier_sku'));
  assert.ok(types.includes('duplicate_normalized_fact'));
  const srcDup = D(p).duplicateDiagnostics.find((d: any) => d.type === 'duplicate_source_row');
  assert.equal(srcDup.currentRowNumber, 2);
  assert.equal(srcDup.matchingRowOrRef, 'row 1');
  assert.equal(srcDup.willBeSkipped, true);
  // row4 has empty SKU -> no duplicate_supplier_sku referencing it
  assert.ok(!D(p).duplicateDiagnostics.some((d: any) => d.type === 'duplicate_supplier_sku' && d.currentRowNumber === 4));
});

test('4. existing_fact_in_database detected after a prior approve (proves MKI-9D id replication)', async () => {
  const db = freshDb();
  const { tpl, svc } = make(db);
  const CSV = ['Type,Brand,Model,Connector,Wattage,Price,SKU', 'cable,Samsung,Galaxy A15,usb_c,,199,E1', 'charger,Samsung,Galaxy A15,usb_c,25,199,E2'].join('\n');
  const p1 = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'e.csv' });
  assert.equal(D(p1).existingInDatabaseCount, 0);
  assert.ok(p1.expectedWriteCount > 0);
  svc.approveAcceptance({ previewId: p1.previewId, approve: true, actorId: 'user-admin' });
  const p2 = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'e.csv' });
  assert.ok(D(p2).existingInDatabaseCount >= 2, 'previously-approved facts detected as existing');
  assert.equal(p2.expectedWriteCount, 0, 'nothing new to write on re-preview');
  assert.ok(D(p2).duplicateDiagnostics.some((d: any) => d.type === 'existing_fact_in_database'));
});

test('5. reconciliation holds: accepted + skipped + rejected == analyzed candidate rows', async () => {
  const db = freshDb();
  const { tpl, svc } = make(db);
  const CSV = [
    'Type,Brand,Model,Connector,Wattage,Price,SKU',
    'cable,Samsung,Galaxy A15,usb_c,,199,R1',
    'cable,Samsung,Galaxy A15,usb_c,,199,R1',    // dup
    'charger,Samsung,Galaxy A15,usb_c,25,199,R2',
    'cable,Nokia,Lumia,usb_c,,150,R3',           // rejected
  ].join('\n');
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'rec.csv' });
  const rec = D(p).reconciliation;
  assert.equal(rec.holds, true);
  assert.equal(rec.acceptedDistinctFacts + rec.skippedDuplicates + rec.rejectedRows, rec.analyzedCandidateRows);
});
