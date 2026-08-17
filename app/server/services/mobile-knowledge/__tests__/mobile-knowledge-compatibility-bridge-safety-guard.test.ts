import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-8F3 guard: the compatibility bridge is READ-ONLY. NON-EXECUTING source-text scan. Proves the service
// runs SELECT only, touches no write verbs, calls no compatibility manage/approve/import paths, and never
// references product/stock/price/POS/sales/cashbox/ledger/WhatsApp/campaign/Telegram mutation surfaces.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-compatibility-bridge-safety-guard');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-compatibility-bridge.service.ts';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);

test('service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'compatibility bridge service must exist');
});

test('A. SELECT-only — no write/DDL verbs anywhere', () => {
  for (const kw of ['INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'UPSERT', 'CREATE', 'DROP', 'ALTER', 'TRUNCATE']) {
    assert.ok(!new RegExp(`\\b${kw}\\b`, 'i').test(code), `bridge service must not contain ${kw}`);
  }
  assert.ok(!/writable_schema/i.test(code), 'no PRAGMA writable_schema');
  assert.ok(/\bSELECT\b/i.test(code), 'service must use SELECT');
});

test('B. no product/stock/price mutation and no price/stock columns read', () => {
  for (const bad of [
    'price_retail', 'price_wholesale', 'cost_price', 'min_stock', 'qty_on_hand', 'inventory_balances',
    'inventory_movements', 'updatePrice', 'adjustStock', 'updateStock', 'createProduct(', 'updateProduct(',
  ]) {
    assert.ok(!code.includes(bad), `bridge service must not reference ${bad}`);
  }
});

test('C. no POS / sales / purchase / cashbox / ledger surface', () => {
  for (const bad of ['INSERT INTO sales', 'sale_items', 'purchase_orders', 'cashbox_transactions', 'customer_ledgers', 'checkout', 'createSale', 'createReturn']) {
    assert.ok(!code.includes(bad), `bridge service must not touch ${bad}`);
  }
});

test('D. no WhatsApp / campaign / Telegram', () => {
  assert.doesNotMatch(code, /whatsapp|campaign|telegram/i, 'no messaging/marketing surface');
});

test('E. no compatibility manage/approve/import mutation methods are called', () => {
  for (const bad of ['createCompatibility', 'updateCompatibility', 'approveCompatibility', 'resolveCompatibilityConflict', 'importCompatibility', 'compatibility.manage', 'compatibility.approve']) {
    assert.ok(!code.includes(bad), `bridge service must not call ${bad}`);
  }
});

test('F. no network / filesystem / scraping', () => {
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|https?:\/\//i, 'no network');
  assert.doesNotMatch(code, /readFile|writeFile|createWriteStream|scrape/i, 'no filesystem/scrape');
});

test('G. only reads the expected governed compatibility tables', () => {
  const expected = ['device_profile_links', 'compatibility_profiles', 'product_profile_links', 'products', 'product_graph_edges', 'mobile_device_profiles'];
  for (const t of expected) assert.ok(code.includes(t), `service should read ${t}`);
  // It must NOT build the accessory feature on the redundant mobile_accessory_compatibility table, nor extend
  // product_mobile_profile_links.
  assert.ok(!code.includes('mobile_accessory_compatibility'), 'must not use the redundant accessory table');
  assert.ok(!code.includes('product_mobile_profile_links'), 'must not reuse phone-link table for accessories');
});
