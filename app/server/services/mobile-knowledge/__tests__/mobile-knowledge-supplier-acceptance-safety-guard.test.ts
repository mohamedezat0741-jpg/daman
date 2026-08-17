import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-14A guard: the acceptance service writes ONLY acceptance lifecycle rows into the existing
// mobile_knowledge_source_template_audit table (migration 123); facts persist ONLY via the approve-gated MKI-9D
// path (delegated). No products/stock/price/POS/governed/messaging writes, no network/scrape/image, approve===true.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-supplier-acceptance.service.ts';
function stripComments(s: string): string { return s.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n'); }
const raw = readFileSync(resolve(ROOT, SERVICE), 'utf8');
const code = stripComments(raw);

test('service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE))); });

test('A. the ONLY write table is mobile_knowledge_source_template_audit', () => {
  assert.match(code, /const AUDIT_TABLE = 'mobile_knowledge_source_template_audit'/, 'audit table constant present');
  // Every INSERT/UPDATE literal target (if any) must be the audit table; the only dynamic write uses ${AUDIT_TABLE}.
  const literals = [...code.matchAll(/(?:INSERT INTO|UPDATE)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]);
  for (const t of literals) assert.equal(t, 'mobile_knowledge_source_template_audit', `unexpected write target: ${t}`);
  // No direct writes to fact / business tables.
  for (const t of ['mobile_device_source_facts', 'mobile_device_accessory_requirements', 'mobile_device_compatibility_facts', 'products', 'compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges', 'mobile_accessory_compatibility']) {
    assert.ok(!code.includes(`INSERT INTO ${t}`) && !code.includes(`UPDATE ${t}`), `no direct write to ${t}`);
  }
});

test('B. facts persist ONLY via the delegated MKI-9D path', () => {
  assert.ok(code.includes('approveWithTemplateRoute'), 'delegates persistence to onboarding->MKI-9D');
  assert.ok(!code.includes('approveAccessoryFactImportSession'), 'must not call MKI-9D importer directly');
  assert.ok(!code.includes('runInTransaction') && !code.includes("db.exec('BEGIN')"), 'must not open its own fact transaction / touch MKI-9D tx');
});

test('C. approve requires approve===true + actorId; server-side re-verification present', () => {
  assert.match(code, /approve\s*!==\s*true/);
  assert.match(code, /actorId[\s\S]{0,80}throw/i);
  for (const check of ['file hash changed', 'template changed since preview', 'accepted row count changed']) {
    assert.ok(raw.includes(check), `re-verification message present: ${check}`);
  }
});

test('D. file-level idempotency + reconciliation states exist', () => {
  for (const s of ['already_accepted', 'duplicate_acceptance_blocked', 'accepted_with_audit_reconciliation_required']) {
    assert.ok(code.includes(s), `status ${s} supported`);
  }
  assert.ok(code.includes('acceptanceKey') && code.includes('sha256'), 'idempotency key derived from a hash');
});

test('E. no network / scraping / filesystem / image download', () => {
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|\bgot\b|https?:\/\/|XMLHttpRequest|\.request\s*\(|playwright|puppeteer|scrape/i);
  for (const bad of ['download', 'writeFile', 'readFile', 'createWriteStream', 'createObjectURL']) assert.ok(!code.includes(bad), `no fs/net: ${bad}`);
});

test('F. no product / stock / price / POS / governed / messaging surface', () => {
  for (const bad of ['createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'INSERT INTO sales', 'cashbox', 'ledger', 'approveCompatibility', 'whatsapp', 'campaign', 'telegram']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
});

test('G. no dynamic code execution', () => {
  assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(|child_process|execSync/);
});
