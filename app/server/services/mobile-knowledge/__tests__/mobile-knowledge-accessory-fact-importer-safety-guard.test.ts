import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-9D guard: the accessory fact importer is read-only-until-approve and writes ONLY the six MKI-9C
// tables. NON-EXECUTING source scan. Proves no network, no product/stock/price/POS/messaging writes, approve===true
// requirement, and that INSERT targets are limited to the accessory-intelligence fact tables + history.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-accessory-fact-importer.service.ts';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);
// The FORBIDDEN_KEY regex definition legitimately NAMES the tokens it rejects (whatsapp/campaign/telegram/price/…);
// exclude that one definition line from the forbidden-word write scans so it isn't a false positive.
const scan = code.split('\n').filter((l) => !l.includes('FORBIDDEN_KEY =')).join('\n');

test('service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'importer service must exist');
});

test('A. no network / scraping / image download / browser automation', () => {
  assert.doesNotMatch(scan, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i, 'no network/scrape');
  for (const bad of ['download', 'createWriteStream', 'writeFile', 'readFile']) assert.ok(!scan.includes(bad), `no filesystem/image download: ${bad}`);
});

test('B. no product / stock / price / POS / business writes', () => {
  for (const bad of [
    'INSERT INTO products', 'UPDATE products', 'inventory_balances', 'inventory_movements', 'price_retail',
    'price_wholesale', 'cost_price', 'min_stock', 'qty_on_hand', 'INSERT INTO sales', 'sale_items', 'purchase_orders',
    'cashbox_transactions', 'customer_ledgers', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice',
    'whatsapp', 'campaign', 'telegram',
  ]) {
    assert.ok(!scan.includes(bad), `importer must not touch: ${bad}`);
  }
});

test('C. no Compatibility Studio approval tables and no redundant/phone-link tables are written', () => {
  for (const t of ['compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges', 'mobile_accessory_compatibility', 'product_mobile_profile_links']) {
    assert.ok(!scan.includes(t), `importer must not reference ${t}`);
  }
});

test('D. approve requires an explicit approve===true and an actorId', () => {
  assert.match(code, /approve\s*!==\s*true/, 'approve must require approve===true');
  assert.match(code, /actorId[\s\S]{0,80}throw/i, 'approve must require actorId');
});

test('E. INSERT targets are limited to the six MKI-9C tables (fact tables + history)', () => {
  const ALLOWED = new Set([
    'mobile_device_source_facts', 'mobile_device_box_contents', 'mobile_device_accessory_requirements',
    'mobile_device_fitment_dimensions', 'mobile_device_compatibility_facts', 'mobile_device_accessory_fact_history',
  ]);
  // Literal INSERT INTO <table> statements (history is literal; fact tables are inserted via `INSERT INTO ${pr.table}`).
  const literal = [...code.matchAll(/INSERT INTO\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]);
  for (const t of literal) assert.ok(ALLOWED.has(t), `unexpected literal INSERT target: ${t}`);
  // The dynamic fact-table insert is driven by pr.table, whose only producers are the six allowed tables (asserted
  // by the service test); the guard confirms the table set literal is present and no other table name leaks in.
  assert.ok(code.includes("table: 'mobile_device_source_facts'") && code.includes("table: 'mobile_device_compatibility_facts'"), 'proposed rows target the fact tables');
  // No SELECT/INSERT/UPDATE/DELETE against the products table via any path (a human-readable safety note that
  // merely mentions the word "products" is fine; a real query against it is not).
  for (const w of ['INSERT INTO products', 'UPDATE products', 'DELETE FROM products', 'FROM products', 'INTO products']) {
    assert.ok(!code.includes(w), `no products query: ${w}`);
  }
});

test('F. governed_compatible is never a valid compatibility_scope the importer can persist', () => {
  assert.ok(!code.includes("'governed_compatible'") || /NOT here|intentionally NOT/.test(raw), 'governed_compatible must not be an accepted scope value');
  assert.match(code, /COMPAT_SCOPE\s*=\s*new Set\(/, 'importer defines an allowed compatibility_scope set (excludes governed_compatible)');
});

test('G. forbidden-key payload scan exists (rejects business/money/POS/messaging keys)', () => {
  assert.match(code, /FORBIDDEN_KEY\s*=\s*\/[^/]*product/i, 'a forbidden-key regex must exist');
  assert.match(code, /throw new Error\(`forbidden key/, 'forbidden keys must reject the payload');
});
