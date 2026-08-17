import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-12A guard: the supplier quality scoring service is PURE and READ-ONLY — no DB, no network, no writes,
// no business/governed/messaging. NON-EXECUTING source scan.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-supplier-quality.service.ts';
function stripComments(s: string): string { return s.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n'); }
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);

test('service file exists and exports the scoring API', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)));
  assert.ok(code.includes('export function scoreSupplierPreview') && code.includes('export function detectCrossSupplierConflicts'));
});

test('A. pure: no DB handle, no SQL, no database import', () => {
  for (const bad of ['this.db', 'db.prepare', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', "from '../../db/database", 'DatabaseSync', 'singletonDb']) {
    assert.ok(!code.includes(bad), `quality service must be pure: ${bad}`);
  }
});

test('B. no network / scraping / filesystem / image download', () => {
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i);
  for (const bad of ['download', 'writeFile', 'readFile', 'createWriteStream']) assert.ok(!code.includes(bad), `no fs/net: ${bad}`);
});

test('C. no product / stock / price / POS / governed / messaging surface', () => {
  for (const bad of ['createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'compatibility_profiles', 'device_profile_links', 'product_profile_links', 'whatsapp', 'campaign', 'telegram']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
});

test('D. scoring is advisory: recommendedStatus never yields product/POS capability', () => {
  assert.doesNotMatch(code, /approve|persist|createSale|addToInvoice/i, 'quality scoring must not persist or approve anything');
});
