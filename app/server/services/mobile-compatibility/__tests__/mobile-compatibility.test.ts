// Focused backend tests for the Mobile Compatibility Center read model + status/warning engine.
// Hermetic: builds an in-memory read model (same schema as build_read_model.py) — no runtime DB, no Dev DB.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MobileCompatibilityRepository, normalizeQuery } from '../mobile-compatibility.repository.js';
import { MobileCompatibilityService } from '../mobile-compatibility.service.js';
import { deriveStatus, evaluateWarnings, hasCriticalWarning } from '../compatibility-status.js';
import type { ReadModelHandle } from '../mobile-compatibility.read-model.js';
import { MobileCompatibilityWorkspace, type WorkspaceHandle } from '../mobile-compatibility.workspace.js';

function fixture(): ReadModelHandle {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE devices(catalog_row_id TEXT PRIMARY KEY, brand TEXT, commercial_model TEXT, family TEXT,
      generation TEXT, variant TEXT, region TEXT, network_variant TEXT, model_codes TEXT, product_claim_count INTEGER,
      search_blob TEXT);
    CREATE TABLE parts(part_id TEXT PRIMARY KEY, source_org TEXT, part_category TEXT, compatibility_type TEXT,
      product_url TEXT, supplier_sku TEXT, source_product_id TEXT, source_variant_id TEXT, display_title TEXT,
      device_count INTEGER, search_blob TEXT);
    CREATE TABLE edges(part_id TEXT, target_device_id TEXT, compatibility_type TEXT, compatibility_level TEXT,
      verification_status TEXT, strongest_evidence_tier TEXT, source_org TEXT, part_category TEXT);
    CREATE TABLE unresolved(model TEXT, blocked_claims INTEGER, supplier_count INTEGER, category_value INTEGER,
      egyptian_market_relevance INTEGER, recent_device_relevance INTEGER, suppliers TEXT, unresolved_reason TEXT);
  `);
  const dev = (id: string, model: string, net: string, blob: string, codes: string, claims: number) =>
    db.prepare('INSERT INTO devices VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
      id, 'Samsung', model, 'Galaxy', '14', 'base', 'global', net, codes, claims, blob);
  dev('dev-a14', 'Galaxy A14', '', 'galaxy a14 samsung سامسونج sm-a145f', '["SM-A145F"]', 2);
  dev('dev-a14-5g', 'Galaxy A14 5G', '5G', 'galaxy a14 5g samsung سامسونج sm-a146b', '["SM-A146B"]', 1);
  db.prepare('INSERT INTO devices VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
    'dev-ip13pro', 'Apple', 'iPhone 13 Pro', 'iPhone', '13', 'pro', 'global', '', '[]', 1, 'iphone 13 pro apple ايفون');
  db.prepare('INSERT INTO devices VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
    'dev-ip13promax', 'Apple', 'iPhone 13 Pro Max', 'iPhone', '13', 'pro max', 'global', '', '[]', 1,
    'iphone 13 pro max apple ايفون');

  const part = (id: string, cat: string, ctype: string, title: string, sku: string, blob: string, dc: number) =>
    db.prepare('INSERT INTO parts VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
      id, 'Jiutu', cat, ctype, `https://x/products/${id}`, sku, 'p' + id, 'v' + id, title, dc, blob);
  part('part-disp-a14', 'display_module_supplier', 'DISPLAY_MODULE_FIT', 'Galaxy A14 LCD', 'LCD-A14',
    'galaxy a14 lcd شاشة', 1);
  part('part-case-a14-5g', 'case_accessory_supplier', 'CASE_FIT', 'Galaxy A14 5G Case', 'CASE-A145G',
    'galaxy a14 5g case جراب', 1);
  part('part-prot-a14', 'screen_protector_supplier', 'SCREEN_PROTECTOR_FIT', 'Galaxy A14 Hydrogel', 'HG-A14',
    'galaxy a14 hydrogel واقي', 1);

  const edge = (pid: string, did: string, ctype: string, cat: string, level = 'UNKNOWN_MISSING_DATA', ver = 'UNVERIFIED') =>
    db.prepare('INSERT INTO edges VALUES(?,?,?,?,?,?,?,?)').run(
      pid, did, ctype, level, ver, 'TIER_3_SUPPLIER_FITMENT_CLAIM', 'Jiutu', cat);
  edge('part-disp-a14', 'dev-a14', 'DISPLAY_MODULE_FIT', 'display_module_supplier');
  edge('part-case-a14-5g', 'dev-a14-5g', 'CASE_FIT', 'case_accessory_supplier');
  edge('part-prot-a14', 'dev-a14', 'SCREEN_PROTECTOR_FIT', 'screen_protector_supplier');

  db.prepare('INSERT INTO unresolved VALUES(?,?,?,?,?,?,?,?)').run('Galaxy Z Fold 8', 40, 3, 2, 1, 1, 'A; B', 'no_canonical_match');
  db.prepare('INSERT INTO meta VALUES(?,?)').run('edges', '3');
  return db as unknown as ReadModelHandle;
}

function svc(): MobileCompatibilityService {
  return new MobileCompatibilityService(new MobileCompatibilityRepository(fixture()));
}

test('search resolves Arabic, English, and model-code queries', () => {
  const s = svc();
  assert.ok(s.search('سامسونج a14').devices.length >= 2, 'Arabic brand + model matches');
  assert.ok(s.search('galaxy a14').devices.some((d) => d.commercialModel === 'Galaxy A14'), 'English matches');
  assert.equal(s.search('SM-A146B').devices[0]?.commercialModel, 'Galaxy A14 5G', 'model code resolves exact variant');
});

test('4G/5G variants are never merged', () => {
  const hits = svc().search('galaxy a14').devices;
  const models = hits.map((d) => d.commercialModel);
  assert.ok(models.includes('Galaxy A14') && models.includes('Galaxy A14 5G'), 'both variants present as distinct rows');
  const a14 = hits.find((d) => d.commercialModel === 'Galaxy A14');
  const a145g = hits.find((d) => d.commercialModel === 'Galaxy A14 5G');
  assert.notEqual(a14?.catalogRowId, a145g?.catalogRowId);
  assert.equal(a145g?.networkVariant, '5G');
});

test('Pro / Pro Max are never merged', () => {
  const models = svc().search('iphone 13 pro').devices.map((d) => d.commercialModel);
  assert.ok(models.includes('iPhone 13 Pro') && models.includes('iPhone 13 Pro Max'));
});

test('Tier-3 supplier claim is never shown as verified', () => {
  const products = svc().deviceProducts('dev-a14').products;
  assert.ok(products.length > 0);
  for (const p of products) {
    assert.equal(p.status.verified, false);
    assert.equal(p.status.level, 'SUPPLIER_CLAIM_UNVERIFIED');
    assert.equal(p.status.labelAr, 'غير مؤكد — ادعاء مورد');
  }
  // even an upstream 'VERIFIED' string on a Tier-3 edge is clamped away from verified
  const clamped = deriveStatus({ compatibility_level: 'VERIFIED_COMPATIBLE', verification_status: 'VERIFIED', strongest_evidence_tier: 'TIER_3_SUPPLIER_FITMENT_CLAIM' });
  assert.equal(clamped.verified, false);
});

test('device→products and product→devices queries work', () => {
  const s = svc();
  const prof = s.deviceProfile('dev-a14');
  assert.equal(prof.device?.commercialModel, 'Galaxy A14');
  assert.ok(prof.categories.length >= 2, 'grouped categories');
  const pd = s.productDevices('part-disp-a14');
  assert.equal(pd.devices[0]?.model, 'Galaxy A14');
});

test('warnings: network mismatch, missing connector, supplier caveat', () => {
  const net = evaluateWarnings({ deviceModel: 'Galaxy A14 5G', deviceNetworkVariant: '5G', productTitle: 'Galaxy A14 4G LCD', strongestTier: 'TIER_3_SUPPLIER_FITMENT_CLAIM' });
  assert.ok(net.some((w) => w.code === 'NETWORK_VARIANT_MISMATCH' && w.severity === 'critical'));
  const disp = evaluateWarnings({ deviceModel: 'Galaxy A14', productTitle: 'Galaxy A14 LCD', compatibilityType: 'DISPLAY_MODULE_FIT', strongestTier: 'TIER_3_SUPPLIER_FITMENT_CLAIM', hasConnectorData: false });
  assert.ok(disp.some((w) => w.code === 'MISSING_CONNECTOR_DATA'));
  assert.ok(disp.some((w) => w.code === 'SUPPLIER_TITLE_CLAIM_ONLY'));
  assert.ok(hasCriticalWarning(disp));
});

test('pagination is bounded and deterministic', () => {
  const s = svc();
  const page = s.deviceProducts('dev-a14', { limit: 1, offset: 0 });
  assert.equal(page.limit, 1);
  assert.equal(page.products.length, 1);
  assert.ok(page.total >= 2);
  // limit is clamped to the max
  assert.equal(s.deviceProducts('dev-a14', { limit: 99999 }).limit, 100);
  // deterministic: same query twice -> identical ordering
  const a = s.deviceProducts('dev-a14', { limit: 50 }).products.map((p) => p.partId);
  const b = s.deviceProducts('dev-a14', { limit: 50 }).products.map((p) => p.partId);
  assert.deepEqual(a, b);
});

test('unavailable read model degrades gracefully (no throw)', () => {
  const s = new MobileCompatibilityService(new MobileCompatibilityRepository(null));
  assert.equal(s.available, false);
  assert.equal(s.search('galaxy a14').available, false);
  assert.deepEqual(s.deviceProducts('dev-a14').products, []);
});

test('normalizeQuery strips diacritics/tatweel and unifies alef/ya/ta', () => {
  assert.equal(normalizeQuery('  Galaxy   A14  '), 'galaxy a14');
  assert.equal(normalizeQuery('سامسونـج'), 'سامسونج');
});

test('unresolved models are exposed for review (never silently dropped)', () => {
  const u = svc().unresolved(10, 0);
  assert.equal(u.available, true);
  assert.equal(u.rows[0]?.model, 'Galaxy Z Fold 8');
});

function workspaceSvc(): MobileCompatibilityService {
  const ws = new MobileCompatibilityWorkspace(new DatabaseSync(':memory:') as unknown as WorkspaceHandle);
  return new MobileCompatibilityService(new MobileCompatibilityRepository(fixture()), ws);
}

test('workshop verification writes an auditable record; FAILED flags review', () => {
  const s = workspaceSvc();
  const ok = s.createWorkshopVerification({ catalogRowId: 'dev-a14', partId: 'part-disp-a14', overallResult: 'SUCCESS' }, 'user-1');
  assert.ok(ok.id);
  assert.equal(ok.needsReview, false);
  const failed = s.createWorkshopVerification({ catalogRowId: 'dev-a14', overallResult: 'FAILED' }, 'user-1');
  assert.equal(failed.needsReview, true);
  const hist = s.workshopHistory({ catalogRowId: 'dev-a14' });
  assert.equal(hist.rows.length, 2);                       // audit trail preserved
  assert.equal((hist.rows[0] as { operator_user_id: string }).operator_user_id, 'user-1');
});

test('workshop verification rejects an invalid result and missing device', () => {
  const s = workspaceSvc();
  assert.throws(() => s.createWorkshopVerification({ catalogRowId: 'dev-a14', overallResult: 'BOGUS' }, 'u'));
  assert.throws(() => s.createWorkshopVerification({ catalogRowId: '', overallResult: 'SUCCESS' }, 'u'));
  assert.throws(() => s.createWorkshopVerification({ catalogRowId: 'dev-a14', overallResult: 'SUCCESS' }, ''));
});

test('product↔device linking is explicit, audited, and never mutates the read model', () => {
  const s = workspaceSvc();
  const link = s.linkProductToDevice({ productId: 'PROD-123', catalogRowId: 'dev-a14', deviceModel: 'Galaxy A14', relationType: 'compatible' }, 'sup-1');
  assert.ok(link.id);
  const links = s.productLinks({ productId: 'PROD-123' });
  assert.equal(links.rows.length, 1);
  assert.equal((links.rows[0] as { catalog_row_id: string }).catalog_row_id, 'dev-a14');
  // read model unchanged: still supplier-claim, never verified
  assert.equal(s.deviceProducts('dev-a14').products[0]?.status.verified, false);
});

test('compatibilityWarnings for a device+product yields supplier caveat + display connector warning', () => {
  const w = workspaceSvc().compatibilityWarnings('dev-a14', 'part-disp-a14');
  assert.equal(w.available, true);
  assert.ok(w.warnings.some((x) => x.code === 'SUPPLIER_TITLE_CLAIM_ONLY'));
  assert.ok(w.warnings.some((x) => x.code === 'MISSING_CONNECTOR_DATA'));
});

test('POS check: unknown until linked, then reflects the link relation (non-blocking)', () => {
  const s = workspaceSvc();
  // no link yet -> unknown + a "no confirmed link" warning (never a hard block)
  const before = s.checkProductForDevice('PROD-9', 'dev-a14');
  assert.equal(before.status, 'unknown');
  assert.ok(before.warnings.some((w) => w.code === 'NO_CONFIRMED_LINK'));
  // link as compatible -> compatible, no warnings
  s.linkProductToDevice({ productId: 'PROD-9', catalogRowId: 'dev-a14', relationType: 'compatible' }, 'sup-1');
  assert.equal(s.checkProductForDevice('PROD-9', 'dev-a14').status, 'compatible');
  // an incompatible link -> critical warning
  s.linkProductToDevice({ productId: 'PROD-X', catalogRowId: 'dev-a14', relationType: 'incompatible' }, 'sup-1');
  const inc = s.checkProductForDevice('PROD-X', 'dev-a14');
  assert.equal(inc.status, 'incompatible');
  assert.ok(inc.warnings.some((w) => w.severity === 'critical'));
});
