import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-4B guard: importer service + repository safety. NON-EXECUTING, source-text only. Proves preview is
// read-only, approve is the ONLY DB writer (transactional), the DB layer reuses the device registry and never
// touches products/stock/price/cashbox, images are reference-only, and nothing is wired to IPC/UI/online lookup.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-import-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

const REPO = 'app/server/services/mobile-knowledge/mobile-knowledge.repository.ts';
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-import.service.ts';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const repoSrc = read(REPO);
const svcSrc = read(SERVICE);
const repoNoComments = stripComments(repoSrc);

// Extract a method body `name(...): T { ... }` — skips the parameter list (whose inline object types may
// contain their own braces) by counting PARENS first, then extracts the balanced body braces.
function methodBody(src: string, signature: RegExp): string {
  const m = src.match(signature);
  assert.ok(m && m.index !== undefined, `method not found: ${signature}`);
  const paramOpen = src.indexOf('(', m!.index!);
  let paren = 0, i = paramOpen;
  for (; i < src.length; i += 1) {
    if (src[i] === '(') paren += 1;
    else if (src[i] === ')') { paren -= 1; if (paren === 0) { i += 1; break; } }
  }
  const open = src.indexOf('{', i); // first brace after the param list = method body
  let depth = 0;
  for (let j = open; j < src.length; j += 1) {
    if (src[j] === '{') depth += 1;
    else if (src[j] === '}') { depth -= 1; if (depth === 0) return src.slice(open, j + 1); }
  }
  throw new Error('unbalanced');
}

// ---- A. Preview is read-only -------------------------------------------------------------------------

test('A. analyzeImportSession performs NO DB write and no transaction', () => {
  const body = methodBody(svcSrc, /analyzeImportSession\s*\(/);
  for (const write of ['runInTransaction', 'persistDevice', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', '.exec(']) {
    assert.ok(!body.includes(write), `analyze must not write/transact: ${write}`);
  }
  // It may only READ for dedup.
  assert.ok(/findBrandIdByNormalized|findModelIdByBrandNormalized|findProfileIdByModel/.test(body), 'analyze should dedup via read-only lookups');
});

// ---- B. Approve is the only writer, transactional, explicit ------------------------------------------

test('B. approveImportSession is explicit, transactional, and the only persistence path', () => {
  const body = methodBody(svcSrc, /approveImportSession\s*\(/);
  assert.ok(/approve\s*!==\s*true/.test(body), 'approve must require an explicit approve=true');
  assert.ok(body.includes('runInTransaction'), 'approve must persist inside a transaction');
  assert.ok(body.includes('persistDevice'), 'approve must persist via the repository');
  assert.ok(/unknown_or_expired_session|session_consumed/.test(body), 'approve must reject unknown/expired/consumed sessions');
  // persistDevice must be reachable only from approve (not analyze/reject).
  const analyze = methodBody(svcSrc, /analyzeImportSession\s*\(/);
  const reject = methodBody(svcSrc, /rejectImportSession\s*\(/);
  assert.ok(!analyze.includes('persistDevice') && !reject.includes('persistDevice'), 'only approve may persist');
});

// ---- C. The DB layer never touches products / stock / price / cashbox --------------------------------

test('C. repository writes device registry + mobile knowledge only — never products/stock/price/cashbox', () => {
  const writes = repoSrc.match(/INSERT INTO\s+([a-z_]+)|UPDATE\s+([a-z_]+)\s+SET|DELETE FROM\s+([a-z_]+)/gi) ?? [];
  const allowed = new Set([
    'device_brands', 'device_families', 'device_models', 'device_aliases', 'device_variants',
    'mobile_device_profiles', 'mobile_device_images', 'mobile_device_sources',
  ]);
  for (const w of writes) {
    const table = w.replace(/^(INSERT INTO|UPDATE|DELETE FROM)\s+/i, '').replace(/\s+SET$/i, '').trim();
    assert.ok(allowed.has(table.toLowerCase()), `repository performs a non-allowlisted write to: ${table}`);
  }
  // No product/inventory/price/cashbox/sales writes at all.
  for (const forbidden of ['products', 'inventory_balances', 'inventory_movements', 'cashbox', 'sales', 'sale_items', 'customer_ledgers', 'product_mobile_profile_links']) {
    assert.ok(!new RegExp(`INSERT INTO\\s+${forbidden}\\b|UPDATE\\s+${forbidden}\\b`, 'i').test(repoSrc), `repository must not write ${forbidden} in this phase`);
  }
  assert.doesNotMatch(repoSrc, /\b(price|cost|retail|wholesale|qty_on_hand|stock)\b/i, 'repository must not reference price/stock columns');
});

// ---- D. Reuse the existing registry (no parallel identity tables) ------------------------------------

test('D. repository REUSES device registry identity and does not create tables', () => {
  assert.ok(repoSrc.includes('findOrCreateBrand') && repoSrc.includes('findOrCreateModel'), 'must find-or-create registry identity');
  assert.ok(repoSrc.includes('INSERT INTO device_models') && repoSrc.includes('INSERT INTO device_brands'), 'must write the existing device registry');
  assert.ok(/INSERT INTO mobile_device_profiles/.test(repoSrc), 'must write the rich profile layer');
  assert.ok(!/CREATE TABLE/i.test(repoSrc) && !/CREATE TABLE/i.test(svcSrc), 'the service/repository must not create tables (schema is migration-owned)');
});

// ---- E. Images are reference-only (no download/copy) -------------------------------------------------

test('E. images are stored as references (local_path NULL, no download/copy)', () => {
  const body = methodBody(repoSrc, /insertImages\s*\(/);
  assert.match(body, /INSERT INTO mobile_device_images[\s\S]*local_path/, 'images insert must set local_path');
  assert.match(body, /VALUES\s*\([^)]*NULL[^)]*\)/, 'local_path must be inserted as NULL (no copy)');
  for (const dl of ['fetch(', 'download', 'writeFile', 'createWriteStream', 'http']) {
    assert.ok(!repoNoComments.includes(dl), `repository must not download/copy images: ${dl}`);
  }
});

// ---- F. No network / filesystem write in the DB layer ------------------------------------------------

test('F. repository + service reach no network and write no filesystem', () => {
  for (const src of [repoSrc, svcSrc]) {
    assert.doesNotMatch(src, /\bfetch\s*\(|\baxios\b|https?:\/\/[^\s'"`]*\/|api\.telegram|XMLHttpRequest/i, 'no network in the DB layer');
    assert.doesNotMatch(src, /writeFileSync|writeFile\(|createWriteStream|unlinkSync|rmSync|mkdirSync/, 'no filesystem writes in the DB layer');
  }
});

// ---- G. Not wired into IPC / preload / service-registry; offline only --------------------------------

test('G. importer stays out of the service-registry and uses the offline adapter only', () => {
  // The importer is deliberately NOT part of the background service registry (no startup/scheduler footprint).
  // Its IPC exposure (MKI-4C) lives in a dedicated handler and is covered by mobile-knowledge-ipc-safety-guard.
  const registry = read('app/server/services/service-registry.ts');
  assert.ok(!registry.includes('MobileKnowledgeImport') && !registry.includes('mobile-knowledge'), 'importer must not be wired into the service registry');
  // Service uses the OFFLINE manual adapter; no online adapter is imported.
  assert.ok(svcSrc.includes('ManualMobileSourceAdapter'), 'service must use the offline manual adapter');
  assert.doesNotMatch(svcSrc, /OnlineAdapter|onlineLookup|MOBILE_KNOWLEDGE_ONLINE_LOOKUP/, 'service must not perform online lookup');
});
