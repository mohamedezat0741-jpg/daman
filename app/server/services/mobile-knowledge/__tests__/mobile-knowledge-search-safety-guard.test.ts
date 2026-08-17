import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-5A guard: read-only search safety. NON-EXECUTING, source-text only. Proves the search repository +
// service are SELECT-only (no INSERT/UPDATE/DELETE, no exec/transaction), touch no products/stock/price, reach
// no network, do no scraping, download no images, and are not wired to IPC/preload/UI/scheduler.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-search-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const REPO = 'app/server/services/mobile-knowledge/mobile-knowledge-search.repository.ts';
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-search.service.ts';
const repoSrc = stripComments(read(REPO));
const svcSrc = stripComments(read(SERVICE));

test('A. search repository + service perform NO write (SELECT-only, no transaction)', () => {
  for (const [name, src] of [['repository', repoSrc], ['service', svcSrc]] as const) {
    for (const write of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', '.run(', '.exec(', 'runInTransaction', 'BEGIN', 'COMMIT']) {
      assert.ok(!src.includes(write), `search ${name} must not write/transact: ${write}`);
    }
  }
  // The repository must actually query (SELECT present).
  assert.ok(repoSrc.includes('SELECT'), 'search repository must issue SELECT queries');
});

test('B. no product / stock / price / cashbox / sales access', () => {
  const combined = `${repoSrc}\n${svcSrc}`;
  for (const forbidden of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'inventory_movements', 'cashbox', 'INSERT INTO sales', 'customer_ledgers']) {
    assert.ok(!combined.includes(forbidden), `search must not access ${forbidden}`);
  }
  assert.doesNotMatch(combined, /\b(price|cost|retail|wholesale|qty_on_hand|adjustStock|updatePrice)\b/i, 'search must not reference price/stock');
  // It may only COUNT linked products (read-only), never select their price/stock.
  assert.ok(!/SELECT[^;]*\bprice\b/i.test(combined), 'search must not SELECT product price');
});

test('C. no network, no scraping, no image download', () => {
  const combined = `${repoSrc}\n${svcSrc}`;
  assert.doesNotMatch(combined, /\bfetch\s*\(|\baxios\b|https?:\/\/[^\s'"`]*\/|XMLHttpRequest|\.request\s*\(/i, 'search must not reach the network');
  assert.doesNotMatch(combined, /mobizil|gsmarena|scrape|MOBILE_KNOWLEDGE_ONLINE_LOOKUP|onlineLookup/i, 'search must not scrape / online-lookup');
  for (const dl of ['download', 'writeFile', 'createWriteStream', 'createObjectURL']) assert.ok(!combined.includes(dl), `search must not download/copy: ${dl}`);
});

test('D. search layer itself references no IPC/preload/UI/scheduler; only the dedicated handler bridges it', () => {
  const combined = `${repoSrc}\n${svcSrc}`;
  for (const bad of ['ipcMain', 'ipcRenderer', 'preload', 'window.daman', 'setInterval(', 'setTimeout(', 'CronCreate', 'processQueue']) {
    assert.ok(!combined.includes(bad), `search repository/service must not reference ${bad}`);
  }
  // MKI-5B: the search service is bridged from EXACTLY ONE dedicated IPC handler; no other handler may wire it.
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeSearch'), `only register-mobile-knowledge.ts may bridge search, found in: ${h}`);
  }
});

test('E. image handling is reference-only in the search layer', () => {
  // imagesFor selects image_url/source references; never a local file read/write.
  assert.match(repoSrc, /image_url as imageUrl/, 'images are selected as URL references');
  assert.ok(!repoSrc.includes('readFileSync') && !repoSrc.includes('createReadStream'), 'search must not read image files');
});

test('F. search files exist', () => {
  assert.ok(existsSync(resolve(ROOT, REPO)) && existsSync(resolve(ROOT, SERVICE)), 'search repository + service must exist');
});
