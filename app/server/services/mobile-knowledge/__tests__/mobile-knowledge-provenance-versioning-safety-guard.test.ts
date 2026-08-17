import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16H guard: the provenance-versioning service (read models + integrity + simulator) is READ-ONLY.
// NON-EXECUTING, source-text only. Proves SELECT-only (no INSERT/UPDATE/DELETE/exec/run/BEGIN/COMMIT), never
// flips is_current, never assigns fact_version / superseded_by, never publishes/creates provenance/claim, the
// simulator writes nothing, closed decision vocabulary, view-only IPC, no migration 127.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-provenance-versioning.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. SELECT-only, no write, no transaction', () => {
  for (const w of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'CREATE TABLE', 'ALTER ', 'DROP ', '.run(', '.exec(', 'BEGIN', 'COMMIT']) {
    assert.ok(!svcSrc.includes(w), `must not write/transact: ${w}`);
  }
  assert.ok(svcSrc.includes('SELECT') && (svcSrc.includes('.all(') || svcSrc.includes('.get(')), 'reads via SELECT');
});

test('B. never flips is_current / assigns version / superseded_by; never publishes/creates provenance-claim', () => {
  for (const w of ['SET is_current', 'SET fact_version', 'SET superseded_by', 'INSERT INTO mk_fact_provenance',
    'UPDATE mk_fact_provenance', 'INSERT INTO mk_extracted_claims', 'UPDATE mk_extracted_claims', 'publishReviewedClaim',
    'MobileKnowledgeAuditTrail', 'UPDATE mobile_device_accessory_requirements', 'insertProvenance']) {
    assert.ok(!svcSrc.includes(w), `must not: ${w}`);
  }
});

test('C. the simulator writes nothing and only projects', () => {
  assert.match(svcRaw, /writesPerformed: false/, 'declares no write performed');
  assert.match(svcRaw, /previewOnly: true/, 'preview-only');
  assert.match(svcRaw, /SUPERSESSION_DECISIONS = Object\.freeze\(\['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim'\]/, 'closed decisions');
});

test('D. no network / Ollama / embeddings; no products/inventory/POS', () => {
  assert.doesNotMatch(svcSrc, /ollama|fetch\s*\(|axios|scrape|mk_embeddings|https?:\/\//i, 'no network/Ollama');
  for (const w of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'cashbox', 'adjustStock']) assert.ok(!svcSrc.includes(w), `no ${w}`);
});

test('E. all five channels are view-only, bridged from ONE handler', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeProvenanceVersioning'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['getFactVersionChain', 'getFactSupersessionGraph', 'getFactVersionComparison', 'getProvenanceIntegritySummary', 'simulateFactSupersession']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'"), `${ch} view-only`);
  }
});

test('F. no migration 127; 126 remains highest', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('G. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
