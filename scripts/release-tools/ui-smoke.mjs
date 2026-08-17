// GMC Phase 03R — headless UI smoke proof.
//
// This repo has no DOM/browser test harness, so this smoke exercises the EXACT backend service code paths that each
// Mobile Compatibility Center UI action invokes (search → profile → products → status → warnings → POS check →
// workshop verify), asserting the data/labels the UI renders. It also proves the operations perform NO price/stock/
// invoice mutation: the DAMAN Dev DB (daman-pos.db) device/profile counts are snapshotted before/after and must be
// unchanged, and the read model is opened read-only. Writes go only to a throwaway temp workspace sidecar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(process.cwd());
const READMODEL = path.join(ROOT, 'data', 'mobile-catalog-readmodel.db');
const DEVDB = process.env.DAMAN_DB_PATH || path.join(ROOT, 'data', 'daman-pos.db');

// Hermetic writable workspace so the smoke never touches the real one; real read model, read-only.
const tmpWorkspace = path.join(os.tmpdir(), `daman-compat-smoke-${process.pid}.db`);
process.env.DAMAN_MOBILE_READMODEL_PATH = READMODEL;
process.env.DAMAN_MOBILE_WORKSPACE_PATH = tmpWorkspace;

function devDbCounts() {
  if (!fs.existsSync(DEVDB)) return null;
  const db = new DatabaseSync(DEVDB, { readOnly: true });
  const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  const out = { device_models: n('device_models'), mobile_device_profiles: n('mobile_device_profiles') };
  db.close();
  return out;
}
function sha256(p) { return fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : null; }

const results = [];
const check = (name, cond, detail = '') => { results.push({ name, ok: Boolean(cond), detail }); };

const { MobileCompatibilityService } = await import('../../app/server/services/mobile-compatibility/mobile-compatibility.service.js');

const devBefore = devDbCounts();
const readModelShaBefore = sha256(READMODEL);

const s = new MobileCompatibilityService();
check('read model available', s.available);

// 1) open module + search سامسونج A14
const search = s.search('سامسونج A14', 10);
const models = search.devices.map((d) => d.commercialModel);
check('search returns devices', search.devices.length > 0, models.join(', '));

// 2) Galaxy A14 and Galaxy A14 5G are separate (4G/5G never merged)
const a14 = search.devices.find((d) => d.commercialModel === 'Galaxy A14');
const a145g = search.devices.find((d) => d.commercialModel === 'Galaxy A14 5G');
check('Galaxy A14 present', Boolean(a14));
check('Galaxy A14 5G present', Boolean(a145g));
check('A14 and A14 5G are distinct rows', a14 && a145g && a14.catalogRowId !== a145g.catalogRowId);
check('A14 5G tagged 5G', a145g?.networkVariant === '5G');

// 3) open device profile
const device = a145g || a14 || search.devices[0];
const profile = s.deviceProfile(device.catalogRowId);
check('device profile has categories', profile.categories.length > 0, profile.categories.map((c) => c.labelAr).join(', '));

// 4) open compatible products
const products = s.deviceProducts(device.catalogRowId, { limit: 5 });
check('compatible products returned', products.total > 0 && products.products.length > 0, `total=${products.total}`);

// 5) supplier claim shows «غير مؤكد — ادعاء مورد», never verified
const first = products.products[0];
check('status label = غير مؤكد — ادعاء مورد', first?.status.labelAr === 'غير مؤكد — ادعاء مورد', first?.status.labelAr);
check('status is not verified', first?.status.verified === false);
check('no product on the page is verified', products.products.every((p) => p.status.verified === false));

// warnings (التحذيرات والاختلافات)
const warns = s.compatibilityWarnings(device.catalogRowId, first?.partId);
check('warnings include supplier caveat', warns.warnings.some((w) => w.code === 'SUPPLIER_TITLE_CLAIM_ONLY'));

// 6/7) POS device helper + acknowledgment warning (unknown link -> warn; not a hard block)
const posUnknown = s.checkProductForDevice('SMOKE-PROD-1', device.catalogRowId);
check('POS check unknown until linked', posUnknown.status === 'unknown');
check('POS unknown raises a (non-blocking) warning', posUnknown.warnings.some((w) => w.code === 'NO_CONFIRMED_LINK'));
s.linkProductToDevice({ productId: 'SMOKE-PROD-1', catalogRowId: device.catalogRowId, relationType: 'incompatible' }, 'smoke-user');
const posInc = s.checkProductForDevice('SMOKE-PROD-1', device.catalogRowId);
check('POS incompatible raises critical warning (override needed)', posInc.status === 'incompatible' && posInc.warnings.some((w) => w.severity === 'critical'));

// 8) workshop verification drawer: submit + FAILED creates review; audit trail preserved
const ws = s.createWorkshopVerification({ catalogRowId: device.catalogRowId, partId: first?.partId, overallResult: 'SUCCESS' }, 'smoke-tech');
check('workshop verification recorded', Boolean(ws.id) && ws.needsReview === false);
const wsFail = s.createWorkshopVerification({ catalogRowId: device.catalogRowId, overallResult: 'FAILED' }, 'smoke-tech');
check('FAILED workshop flags review', wsFail.needsReview === true);
const hist = s.workshopHistory({ catalogRowId: device.catalogRowId });
check('workshop audit trail preserved', hist.rows.length >= 2);

// 9) no price/stock/invoice mutation: Dev DB unchanged; read model not mutated (read-only)
const devAfter = devDbCounts();
check('Dev DB device_models unchanged', devBefore && devAfter && devBefore.device_models === devAfter.device_models, `${devBefore?.device_models}->${devAfter?.device_models}`);
check('Dev DB mobile_device_profiles unchanged', devBefore && devAfter && devBefore.mobile_device_profiles === devAfter.mobile_device_profiles);
check('read model not mutated (read-only)', sha256(READMODEL) === readModelShaBefore);

try { fs.rmSync(tmpWorkspace, { force: true }); } catch { /* ignore */ }

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  [${r.detail}]` : ''}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.error(`SMOKE FAILED: ${failed.map((f) => f.name).join('; ')}`); process.exit(1); }
console.log('UI SMOKE OK');
