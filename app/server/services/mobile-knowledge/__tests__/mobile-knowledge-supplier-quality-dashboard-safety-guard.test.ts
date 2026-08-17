import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-13A guard: the supplier quality dashboard service is READ-ONLY and ADVISORY — SELECT only, no writes,
// no approve/persist, no network/scrape/image, no product/stock/price/POS, no governed writes, no messaging.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-supplier-quality-dashboard.service.ts';
function stripComments(s: string): string { return s.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n'); }
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);

test('service file exists and exports the dashboard API', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)));
  assert.ok(code.includes('getSupplierQualityDashboard') && code.includes('computeRecommendedAction'));
});

test('A. read-only: no write SQL, no exec writes', () => {
  for (const bad of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'this.db.run', 'this.db.exec', 'db.exec(']) {
    assert.ok(!code.includes(bad), `dashboard must be read-only: ${bad}`);
  }
  assert.ok(code.includes('this.db.prepare(`SELECT'), 'reads are SELECT-only');
});

test('B. no approve/persist: dashboard never routes an approval', () => {
  for (const bad of ['approveWithTemplateRoute', 'approveSourceAcquisitionRoute', 'approveAccessoryFactImportSession', 'approve: true', 'approve:true']) {
    assert.ok(!code.includes(bad), `dashboard must not approve/persist: ${bad}`);
  }
});

test('C. no network / scraping / filesystem / image download', () => {
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i);
  for (const bad of ['download', 'writeFile', 'readFile', 'createWriteStream', 'createObjectURL']) assert.ok(!code.includes(bad), `no fs/net: ${bad}`);
});

test('D. no product / stock / price / POS / governed / messaging surface', () => {
  for (const bad of ['INSERT INTO products', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges', 'mobile_accessory_compatibility', 'whatsapp', 'campaign', 'telegram']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
});

test('E. statuses are advisory only — never auto-approve/governed/production-auto-import', () => {
  for (const bad of ['auto_approved', 'production_auto_import', 'governed_compatible']) assert.ok(!code.includes(bad), `must not grant: ${bad}`);
});
