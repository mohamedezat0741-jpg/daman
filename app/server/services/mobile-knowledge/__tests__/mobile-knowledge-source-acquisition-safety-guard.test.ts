import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-10B_FULL guard: the Source Acquisition analyzer is read-only-until-approve and routes persistence ONLY
// through the MKI-9D accessory fact importer. NON-EXECUTING source scan. Proves no network/scrape/image download,
// no filesystem, no direct DB writes, no product/stock/price/POS/messaging, no governed-compatibility writes,
// approve===true + actorId requirement, and no formula/macro execution.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-source-acquisition.service.ts';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);
// The OUT_OF_SCOPE_COLUMN regex legitimately NAMES the money/stock/POS/messaging tokens it FLAGS (never persists);
// exclude that one definition line from the forbidden-word scans so it is not a false positive.
const scan = code.split('\n').filter((l) => !l.includes('OUT_OF_SCOPE_COLUMN =')).join('\n');

test('service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'source acquisition service must exist');
});

test('A. no network / scraping / image download / browser automation', () => {
  assert.doesNotMatch(scan, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i, 'no network/scrape');
  for (const bad of ['download', 'createWriteStream', 'writeFile', 'readFile', 'createObjectURL']) assert.ok(!scan.includes(bad), `no filesystem/image download: ${bad}`);
});

test('B. no product / stock / price / POS / business writes', () => {
  for (const bad of [
    'INSERT INTO products', 'UPDATE products', 'inventory_balances', 'inventory_movements', 'price_retail',
    'cost_price', 'qty_on_hand', 'INSERT INTO sales', 'sale_items', 'purchase_orders', 'cashbox_transactions',
    'customer_ledgers', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'addToInvoice',
    'whatsapp', 'campaign', 'telegram',
  ]) {
    assert.ok(!scan.includes(bad), `analyzer must not touch: ${bad}`);
  }
});

test('C. no direct DB write SQL and no governed Compatibility Studio tables', () => {
  for (const bad of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'this.db.run', 'this.db.prepare', 'db.exec(']) {
    assert.ok(!scan.includes(bad), `analyzer must not run direct write SQL: ${bad}`);
  }
  for (const t of ['compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges', 'mobile_accessory_compatibility', 'product_mobile_profile_links']) {
    assert.ok(!scan.includes(t), `analyzer must not reference governed/link table ${t}`);
  }
});

test('D. approve route requires approve===true and actorId, delegates to MKI-9D importer', () => {
  assert.match(code, /approve\s*!==\s*true/, 'approve must require approve===true');
  assert.match(code, /actorId[\s\S]{0,80}throw/i, 'approve must require actorId');
  assert.ok(code.includes('MobileKnowledgeAccessoryFactImporterService'), 'must import the MKI-9D importer');
  assert.ok(code.includes('approveAccessoryFactImportSession'), 'persistence must delegate to the MKI-9D approve path');
});

test('E. no formula / macro / code execution', () => {
  assert.doesNotMatch(scan, /\beval\s*\(|new Function\s*\(|child_process|execSync|\.exec\s*\(/, 'no dynamic code / process execution');
});

test('F. out-of-scope column guard exists (price/stock/POS/messaging flagged, not persisted)', () => {
  assert.match(code, /OUT_OF_SCOPE_COLUMN\s*=\s*\//, 'an out-of-scope column regex must exist');
  assert.ok(raw.includes('outOfScopeColumns'), 'preview must expose outOfScopeColumns');
});

test('G. governed compatibility is never auto-approved (review route writes nothing)', () => {
  assert.ok(raw.includes('no governed compatibility written') || raw.includes('compatibility_studio_review'), 'compatibility route must be review-only');
});
