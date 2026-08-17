import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-6B guard: product↔profile link safety. NON-EXECUTING, source-text only. Proves the link
// repository/service write ONLY product_mobile_profile_links, never touch products/stock/price/inventory/POS/
// sales/cashbox/ledger, require confirm===true for create/remove, and are not wired to importer/UI/IPC/network.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-product-link-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const REPO = 'app/server/services/mobile-knowledge/mobile-knowledge-product-link.repository.ts';
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-product-link.service.ts';
const repoSrc = stripComments(read(REPO));
const svcSrc = stripComments(read(SERVICE));

test('A. the only INSERT/UPDATE/DELETE writes target product_mobile_profile_links', () => {
  const writes = repoSrc.match(/\b(?:INSERT INTO|DELETE FROM)\s+([a-z_][a-z0-9_]*)/gi) ?? [];
  for (const w of writes) {
    const table = w.replace(/^(?:INSERT INTO|DELETE FROM)\s+/i, '').trim();
    assert.equal(table.toLowerCase(), 'product_mobile_profile_links', `link repo may only write product_mobile_profile_links, found: ${table}`);
  }
  // No UPDATE statement at all, and no write to any other table.
  assert.ok(!/\bUPDATE\s+[a-z_]+\s+SET\b/i.test(repoSrc), 'link repo must run no UPDATE');
  assert.ok(!/\bINSERT INTO\s+products\b|\bUPDATE\s+products\b|\bDELETE FROM\s+products\b/i.test(repoSrc), 'link repo must never write products');
});

test('B. no product / stock / price / inventory / POS / sales / cashbox / ledger mutation', () => {
  const combined = `${repoSrc}\n${svcSrc}`;
  // Precise product-mutation tokens only — never the bare substring "createProduct" (which appears inside this
  // module's own createProductProfileLink method). These target real product create/update/delete paths.
  for (const forbidden of [
    'inventory_balances', 'inventory_movements', 'cashbox_transactions', 'INSERT INTO sales', 'sale_items', 'customer_ledgers', 'purchase_orders',
    'createProduct(', 'updateProduct(', 'masterDataService.createProduct', 'masterDataService.updateProduct',
    'products:create', 'products:update', 'INSERT INTO products', 'UPDATE products', 'DELETE FROM products',
  ]) {
    assert.ok(!combined.includes(forbidden), `link layer must not touch ${forbidden}`);
  }
  // It may READ product safe fields, but must never write price/cost/stock columns.
  assert.ok(!/UPDATE\s+products[\s\S]*(price|cost|min_stock)/i.test(combined), 'must not update product price/cost/stock');
  assert.ok(!/(price_retail|price_wholesale|cost_price|qty_on_hand)\s*=/i.test(combined), 'must not assign price/stock columns');
});

test('C. create and remove require an explicit confirm===true', () => {
  assert.match(svcSrc, /createProductProfileLink[\s\S]*?confirm\s*!==\s*true/, 'create must require confirm===true');
  assert.match(svcSrc, /removeProductProfileLink[\s\S]*?confirm\s*!==\s*true/, 'remove must require confirm===true');
});

test('D. create/remove run inside a transaction', () => {
  assert.ok(svcSrc.includes('runInTransaction'), 'service must use runInTransaction for writes');
  assert.match(repoSrc, /runInTransaction[\s\S]*BEGIN[\s\S]*COMMIT/, 'repository transaction wrapper must BEGIN/COMMIT');
});

test('E. no network / scraping / image download / online lookup', () => {
  const combined = `${repoSrc}\n${svcSrc}`;
  assert.doesNotMatch(combined, /\bfetch\s*\(|\baxios\b|https?:\/\/[^\s'"`]*\/|XMLHttpRequest/i, 'no network in the link layer');
  assert.doesNotMatch(combined, /mobizil|gsmarena|scrape|MOBILE_KNOWLEDGE_ONLINE_LOOKUP|onlineLookup/i, 'no scrape/online-lookup');
  for (const dl of ['download', 'writeFile', 'createWriteStream', 'createObjectURL']) assert.ok(!combined.includes(dl), `no image download/copy: ${dl}`);
});

test('F. link layer references no IPC/UI itself; only the dedicated handler bridges it; no importer auto-link', () => {
  const combined = `${repoSrc}\n${svcSrc}`;
  for (const bad of ['ipcMain', 'ipcRenderer', 'preload', 'window.daman', 'setInterval(', 'setTimeout(', 'processQueue']) {
    assert.ok(!combined.includes(bad), `link layer must not reference ${bad}`);
  }
  // The importer service must not auto-create links.
  const importer = read('app/server/services/mobile-knowledge/mobile-knowledge-import.service.ts');
  assert.ok(!importer.includes('ProductProfileLink') && !importer.includes('product-link'), 'importer must not auto-link products');
  // MKI-6C: the link service is bridged from EXACTLY ONE dedicated IPC handler; no other handler may wire it.
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('ProductLink'), `only register-mobile-knowledge.ts may bridge the link service, found in: ${h}`);
  }
});

test('G. link files exist', () => {
  assert.ok(existsSync(resolve(ROOT, REPO)) && existsSync(resolve(ROOT, SERVICE)), 'link repository + service must exist');
});
