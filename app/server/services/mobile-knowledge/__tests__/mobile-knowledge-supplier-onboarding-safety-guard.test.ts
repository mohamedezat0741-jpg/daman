import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-11A guard: the supplier onboarding service writes ONLY the three MKI-11A onboarding tables, delegates
// fact persistence to the MKI-10B/MKI-9D path, and never touches business/governed data. NON-EXECUTING source scan.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-supplier-onboarding.service.ts';
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);
// The FORBIDDEN_TARGET regex legitimately NAMES the business tokens it rejects; exclude that line from word scans.
const scan = code.split('\n').filter((l) => !l.includes('FORBIDDEN_TARGET =')).join('\n');

const ALLOWED_WRITE_TABLES = new Set(['mobile_knowledge_source_suppliers', 'mobile_knowledge_source_mapping_templates', 'mobile_knowledge_source_template_audit']);

test('service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE))); });

test('A. no network / scraping / image download / filesystem', () => {
  assert.doesNotMatch(scan, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i);
  for (const bad of ['download', 'createWriteStream', 'writeFile', 'readFile', 'createObjectURL']) assert.ok(!scan.includes(bad), `no fs/image: ${bad}`);
});

test('B. every INSERT/UPDATE targets only the three onboarding tables', () => {
  const targets = [...code.matchAll(/(?:INSERT INTO|UPDATE)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]);
  assert.ok(targets.length > 0, 'service performs onboarding writes');
  for (const t of targets) assert.ok(ALLOWED_WRITE_TABLES.has(t), `unexpected write target: ${t}`);
});

test('C. no product / stock / price / POS / governed / messaging writes', () => {
  for (const bad of [
    'INSERT INTO products', 'UPDATE products', 'inventory_balances', 'price_retail', 'cost_price', 'qty_on_hand',
    'INSERT INTO sales', 'purchase_orders', 'cashbox_transactions', 'customer_ledgers', 'createProduct(', 'updateProduct(',
    'adjustStock', 'updatePrice', 'compatibility_profiles', 'device_profile_links', 'product_profile_links',
    'product_graph_edges', 'mobile_accessory_compatibility', 'whatsapp', 'campaign', 'telegram',
  ]) assert.ok(!scan.includes(bad), `must not touch: ${bad}`);
});

test('D. approve requires approve===true and actorId, delegates to MKI-10B route', () => {
  assert.match(code, /approve\s*!==\s*true/);
  assert.match(code, /actorId[\s\S]{0,80}throw/i);
  assert.ok(code.includes('approveSourceAcquisitionRoute'), 'persistence delegates to the MKI-10B approve route');
});

test('E. mapping forbids business targets (product_id/price/stock/...)', () => {
  assert.match(code, /FORBIDDEN_TARGET\s*=\s*\/[^/]*product/i, 'a forbidden-target regex must exist');
  assert.match(code, /throw new Error\(`forbidden mapping target/, 'forbidden targets must reject the template');
  assert.ok(code.includes('ALLOWED_TARGETS'), 'an allowed-target allowlist must exist');
});

test('F. no dynamic code execution', () => {
  assert.doesNotMatch(scan, /\beval\s*\(|new Function\s*\(|child_process|execSync/);
});
