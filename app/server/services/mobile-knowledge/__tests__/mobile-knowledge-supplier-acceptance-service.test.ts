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
const ALPHA = readFileSync(resolve(ROOT, 'docs/mobile-knowledge/source-acquisition-fixtures/real-supplier-pilot/supplier-alpha-accessories.csv'), 'utf8');
const ALPHA_MAP = { SKU: 'supplier_sku_external', Brand: 'brand', Model: 'model', Type: 'accessory_type', Connector: 'connector', Wattage: 'wattage', 'Retail Price': 'out_of_scope', 'Stock Qty': 'out_of_scope', Notes: 'notes' };

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE device_brands (id TEXT PRIMARY KEY, normalized_name TEXT);');
  db.exec('CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT, normalized_name TEXT);');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT);');
  db.exec('CREATE TABLE products (id TEXT PRIMARY KEY, name TEXT, price REAL, stock INTEGER);');
  db.exec(MIG122); db.exec(MIG123); db.exec(MIG125);
  db.exec(`INSERT INTO device_brands (id, normalized_name) VALUES ('b1','samsung');`);
  db.exec(`INSERT INTO device_models (id, brand_id, normalized_name) VALUES ('m1','b1','galaxy a15');`);
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id) VALUES ('mp1','m1');`);
  db.exec(`INSERT INTO products (id, name, price, stock) VALUES ('p1','Existing product', 99.0, 5);`);
  return db;
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const productsFingerprint = (db: DatabaseSync): string => JSON.stringify(db.prepare(`SELECT id,name,price,stock FROM products ORDER BY id`).all());

function seed(db: DatabaseSync) {
  const on = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const sup = on.createSupplierProfile({ supplierName: 'Alpha', sourceKind: 'supplier' });
  const tpl = on.createMappingTemplate({ supplierId: sup.id, templateName: 'Alpha T', sourceType: 'csv', routeType: 'accessory_facts', mapping: ALPHA_MAP });
  const svc = new MobileKnowledgeSupplierAcceptanceService({ db: db as any, onboarding: on });
  return { on, sup, tpl, svc };
}

test('1. previewAcceptance is read-only and returns provenance + idempotency=new', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const before = count(db, 'mobile_device_accessory_requirements');
  const p = await svc.previewAcceptance({ templateId: tpl.id, fileName: 'alpha.csv', fileSize: ALPHA.length, rawText: ALPHA });
  assert.match(p.provenance.fileSha256 as string, /^[0-9a-f]{64}$/);
  assert.match(p.provenance.templateVersion as string, /^[0-9a-f]{64}$/);
  assert.equal(p.expectedWriteCount, 3, 'alpha resolves 3 accessory requirements');
  assert.equal(p.idempotency.priorStatus, 'new');
  assert.equal((p.classification.ignoredOutOfScopeColumns as string[]).length, 2, 'price+stock ignored');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), before, 'preview writes no facts');
  assert.equal(count(db, 'mobile_knowledge_source_template_audit'), 1, 'only the createMappingTemplate created audit; preview writes none');
});

test('2. approve requires approve===true and actorId', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  assert.throws(() => svc.approveAcceptance({ previewId: p.previewId, approve: false, actorId: 'u1' }), /approve===true/);
  assert.throws(() => svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: '' }), /actorId/);
});

test('3. approve success -> accepted; facts via MKI-9D; lifecycle audit written; products untouched', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const fp = productsFingerprint(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  const r = svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'user-admin', fileSha256: p.provenance.fileSha256 as string, templateVersion: p.provenance.templateVersion as string, acceptedRowCount: p.expectedWriteCount });
  assert.equal(r.status, 'accepted');
  assert.ok(count(db, 'mobile_device_accessory_requirements') >= 3, 'facts written');
  const events = (db.prepare(`SELECT details_json AS d FROM mobile_knowledge_source_template_audit WHERE action='used'`).all() as Array<{ d: string }>)
    .map((x) => { try { return JSON.parse(x.d).event; } catch { return null; } }).filter(Boolean);
  for (const e of ['approval_started', 'facts_committed', 'approval_completed']) assert.ok(events.includes(e), `lifecycle event ${e} written`);
  assert.equal(productsFingerprint(db), fp, 'products fingerprint unchanged');
});

test('4. file-level idempotency: re-accept same file -> already_accepted, no new facts', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const p1 = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  svc.approveAcceptance({ previewId: p1.previewId, approve: true, actorId: 'user-admin' });
  const afterFirst = count(db, 'mobile_device_accessory_requirements');
  const p2 = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  assert.equal(p2.idempotency.priorStatus, 'already_accepted');
  const r2 = svc.approveAcceptance({ previewId: p2.previewId, approve: true, actorId: 'user-admin' });
  assert.equal(r2.status, 'already_accepted');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), afterFirst, 'no duplicate facts');
});

test('5. server-side re-verification rejects hash / count / template drift', async () => {
  const db = freshDb();
  const { on, tpl, svc } = seed(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  assert.equal(svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'u1', fileSha256: 'deadbeef' }).status, 'rejected');
  assert.equal(svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'u1', acceptedRowCount: 999 }).status, 'rejected');
  // change template after preview -> templateVersion drift -> rejected
  const p2 = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  on.updateMappingTemplate({ id: tpl.id, templateName: 'Alpha T v2' });
  assert.equal(svc.approveAcceptance({ previewId: p2.previewId, approve: true, actorId: 'u1' }).status, 'rejected');
});

test('6. duplicate_acceptance_blocked on replay of a consumed preview', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  assert.equal(svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'user-admin' }).status, 'accepted');
  assert.equal(svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'user-admin' }).status, 'duplicate_acceptance_blocked');
});

test('7. reconcileAcceptance (read-only) reports completed after acceptance', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'user-admin' });
  const rec = svc.reconcileAcceptance({ supplierId: p.provenance.supplierId as string, fileSha256: p.provenance.fileSha256 as string, templateId: tpl.id, templateVersion: p.provenance.templateVersion as string });
  assert.equal(rec.status, 'completed');
  assert.equal(rec.evidence.completed, true);
});

test('9. distinct non-overlapping classification: mapped/outOfScope/reviewRequired/unmapped + duplicate/rejected', async () => {
  const db = freshDb();
  const on = new MobileKnowledgeSupplierOnboardingService({ db: db as any });
  const sup = on.createSupplierProfile({ supplierName: 'Cls', sourceKind: 'supplier' });
  const tpl = on.createMappingTemplate({ supplierId: sup.id, templateName: 'Cls T', sourceType: 'csv', routeType: 'accessory_facts', mapping: { Type: 'accessory_type', Brand: 'brand', Model: 'model', Conn: 'connector', Price: 'out_of_scope', Claim: 'needs_review' } });
  const svc = new MobileKnowledgeSupplierAcceptanceService({ db: db as any, onboarding: on });
  const CSV = [
    'Type,Brand,Model,Conn,Price,Claim,Color',
    'cable,Samsung,Galaxy A15,usb_c,199,compatible,black',
    'cable,Samsung,Galaxy A15,usb_c,199,compatible,black',
    'cable,Samsung,Unknown ZZ,usb_c,150,unknown,blue',
  ].join('\n');
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: CSV, fileName: 'c.csv' });
  const c = p.classification as any;
  assert.deepEqual([...c.mappedColumns].sort(), ['Brand', 'Conn', 'Model', 'Type']);
  assert.deepEqual(c.outOfScopeColumns, ['Price']);
  assert.deepEqual(c.reviewRequiredColumns, ['Claim']);
  assert.deepEqual(c.unmappedColumns, ['Color']);
  // disjoint and cover all detected columns
  const union = [...c.mappedColumns, ...c.outOfScopeColumns, ...c.reviewRequiredColumns, ...c.unmappedColumns].sort();
  assert.deepEqual(union, ['Brand', 'Claim', 'Color', 'Conn', 'Model', 'Price', 'Type']);
  assert.equal(c.duplicateRows, 1, 'one duplicate resolved row');
  assert.equal(c.rejectedRows, 1, 'one unresolved (rejected) row');
  assert.deepEqual(c.unresolvedDevices, ['Samsung Unknown ZZ']);
  assert.equal(p.expectedWriteCount, 1, 'distinct resolved requirement count');
  assert.equal(count(db, 'mobile_device_accessory_requirements'), 0, 'preview writes nothing');
});

test('8. reject deletes preview', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, rawText: ALPHA, fileName: 'a.csv' });
  assert.equal(svc.rejectAcceptance({ previewId: p.previewId }).rejected, true);
  assert.throws(() => svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'u1' }), /unknown_or_expired_preview/);
});

test('MKI-15R: listAcceptanceAuditEvents is read-only, parses lifecycle events, filters and caps', async () => {
  const db = freshDb();
  const { tpl, svc } = seed(db);
  const p = await svc.previewAcceptance({ templateId: tpl.id, fileName: 'log.csv', fileSize: ALPHA.length, rawText: ALPHA });
  svc.approveAcceptance({ previewId: p.previewId, approve: true, actorId: 'user-log' });
  const before = count(db, 'mobile_knowledge_source_template_audit');
  const r = svc.listAcceptanceAuditEvents({ limit: 50 });
  assert.ok(r.ok);
  const events = r.events.map((e) => e.event);
  for (const ev of ['approval_started', 'facts_committed', 'approval_completed']) assert.ok(events.includes(ev), `lifecycle event listed: ${ev}`);
  const completed = r.events.find((e) => e.event === 'approval_completed')!;
  assert.equal(completed.actorId, 'user-log');
  assert.equal(completed.fileName, 'log.csv');
  assert.ok(completed.fileSha256 && completed.acceptanceKey, 'provenance fields parsed');
  // event filter works
  const only = svc.listAcceptanceAuditEvents({ event: 'approval_completed' });
  assert.ok(only.events.length >= 1 && only.events.every((e) => e.event === 'approval_completed'));
  // actor filter works
  assert.equal(svc.listAcceptanceAuditEvents({ actorId: 'nobody' }).events.length, 0);
  // READ-ONLY: listing writes nothing
  assert.equal(count(db, 'mobile_knowledge_source_template_audit'), before, 'listing writes nothing');
  // cap respected
  assert.ok(svc.listAcceptanceAuditEvents({ limit: 1 }).events.length <= 1);
});
