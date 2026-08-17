import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-9E guard: the accessory MATCHING service is READ-ONLY. NON-EXECUTING source-text scan. Proves the
// service runs SELECT only, has no write/DDL verbs, no transactions, no importer approve/analyze/import calls, no
// network/scraping, no product/stock/price/POS/messaging mutation, and — critically — that governed_compatible is
// assigned ONLY inside the governed Compatibility Studio region (candidate facts are never labelled governed).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-accessory-matching.service.ts';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);

test('service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'accessory matching service must exist');
});

test('A. SELECT-only — no write/DDL verbs anywhere', () => {
  for (const kw of ['INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'UPSERT', 'CREATE', 'DROP', 'ALTER', 'TRUNCATE']) {
    assert.ok(!new RegExp(`\\b${kw}\\b`, 'i').test(code), `matching service must not contain ${kw}`);
  }
  assert.ok(!/writable_schema/i.test(code), 'no PRAGMA writable_schema');
  assert.ok(/\bSELECT\b/i.test(code), 'service must use SELECT');
});

test('B. no transactions and no write execution paths (.run/.exec/runInTransaction)', () => {
  assert.ok(!code.includes('runInTransaction'), 'no runInTransaction');
  assert.ok(!/\.run\s*\(/.test(code), 'no prepared-statement .run() writes');
  assert.ok(!/\.exec\s*\(/.test(code), 'no db.exec()');
  assert.ok(!/\bBEGIN\b|\bCOMMIT\b|\bROLLBACK\b/i.test(code), 'no transaction control');
});

test('C. no importer approve/analyze/import session calls', () => {
  for (const bad of ['approveAccessoryFactImportSession', 'analyzeAccessoryFactImportSession', 'rejectAccessoryFactImportSession', 'importCompatibility', 'approveCompatibility', 'createCompatibility', 'updateCompatibility']) {
    assert.ok(!code.includes(bad), `matching service must not call ${bad}`);
  }
});

test('D. no network / scraping / image download / browser automation', () => {
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i, 'no network/scrape');
  for (const bad of ['download', 'createWriteStream', 'writeFile', 'readFile']) assert.ok(!code.includes(bad), `no filesystem/image download: ${bad}`);
});

test('E. no product/stock/price/POS/sales/cashbox/ledger mutation or price/stock column reads', () => {
  for (const bad of [
    'price_retail', 'price_wholesale', 'cost_price', 'min_stock', 'qty_on_hand', 'inventory_balances',
    'inventory_movements', 'sale_items', 'purchase_orders', 'cashbox_transactions', 'customer_ledgers',
    'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'createSale', 'createReturn', 'checkout',
  ]) {
    assert.ok(!code.includes(bad), `matching service must not touch: ${bad}`);
  }
});

test('F. no WhatsApp / campaign / Telegram surface', () => {
  assert.doesNotMatch(code, /whatsapp|campaign|telegram|send_message/i, 'no messaging/marketing surface');
});

test('G. Compatibility Studio governed path is implemented (governed reads present)', () => {
  for (const t of ['device_profile_links', 'compatibility_profiles', 'product_profile_links']) {
    assert.ok(code.includes(t), `governed path must read ${t}`);
  }
  assert.ok(/#region governed-compatibility/.test(raw) && /#endregion governed-compatibility/.test(raw), 'governed region markers must exist');
});

test('H. governed_compatible is assigned ONLY inside a governed region (candidate facts never governed)', () => {
  // Region markers are `//` comments, so scan the RAW source (comment-stripped `code` drops them). The
  // `matchStatus: 'governed_compatible'` assignment is real code and appears in both. Governed verdicts are
  // fenced by `#region governed-…` / `#endregion governed-…` pairs; every governed_compatible assignment must
  // fall inside one, and no candidate/universal/missing literal may appear inside any governed region.
  const starts = [...raw.matchAll(/#region governed-[a-z]+/g)].map((m) => m.index ?? -1);
  const ends = [...raw.matchAll(/#endregion governed-[a-z]+/g)].map((m) => m.index ?? -1);
  assert.ok(starts.length >= 1 && starts.length === ends.length, 'balanced governed region markers');
  const regions = starts.map((s, i) => [s, ends[i]] as [number, number]);
  for (const [s, e] of regions) assert.ok(e > s, 'each governed region is well-formed');
  const inAnyRegion = (idx: number): boolean => regions.some(([s, e]) => idx > s && idx < e);

  const assigns = [...raw.matchAll(/matchStatus:\s*'governed_compatible'/g)];
  assert.ok(assigns.length >= 1, 'governed builder assigns governed_compatible');
  for (const m of assigns) assert.ok(inAnyRegion(m.index ?? -1), 'governed_compatible assigned outside every governed region');

  for (const [s, e] of regions) {
    const region = raw.slice(s, e);
    for (const bad of ["matchStatus: 'candidate'", "matchStatus: 'universal_candidate'", "matchStatus: 'missing_requirement'"]) {
      assert.ok(!region.includes(bad), `governed region must not emit ${bad}`);
    }
  }
});

test('I. no UI / IPC / preload references (backend service only)', () => {
  for (const bad of ['preload', '/ui/', 'ipcMain', 'ipcRenderer', 'register-mobile-knowledge']) {
    assert.ok(!code.includes(bad), `matching service must not reference ${bad}`);
  }
});
