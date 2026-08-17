import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16F-R2 guard: the semantic classification service is a READ-ONLY derived read model. NON-EXECUTING, source
// text only. Proves it is SELECT-only (no INSERT/UPDATE/DELETE/exec/run/BEGIN/COMMIT), picks no numeric winner
// (no Math.abs/max/min, no average/reduce-sum), never rewrites requirement_key, writes no provenance/claim/audit,
// keeps note hints ADVISORY (accessory_type is authoritative), is bridged from ONE handler view-only, no migration 126.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-numeric-semantic-classification.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. SELECT-only, no write, no transaction', () => {
  for (const w of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'CREATE TABLE', 'ALTER ', 'DROP ', '.run(', '.exec(', 'BEGIN', 'COMMIT']) {
    assert.ok(!svcSrc.includes(w), `must not write/transact: ${w}`);
  }
  assert.ok(svcSrc.includes('SELECT') && (svcSrc.includes('.all(') || svcSrc.includes('.get(')), 'reads via SELECT');
});

test('B. no numeric winner / no auto-resolution computation', () => {
  for (const bad of ['Math.abs', 'Math.max', 'Math.min', 'reduce((a, b) => a + b', 'average', 'choose_highest', 'choose_lowest']) {
    assert.ok(!svcSrc.includes(bad), `must not compute a winner: ${bad}`);
  }
});

test('C. writes no provenance/claim/audit; never rewrites requirement_key/value (SET clauses)', () => {
  for (const w of ['mk_fact_provenance', 'mk_extracted_claims', 'MobileKnowledgeAuditTrail']) {
    assert.ok(!svcSrc.includes(w), `must not touch: ${w}`);
  }
  // reading via WHERE requirement_key = ? is fine; a WRITE would be a SET clause — none may exist
  for (const w of ['SET requirement_key', 'SET requirement_value', 'SET numeric_value', 'SET lifecycle_status']) {
    assert.ok(!svcSrc.includes(w), `must not write: ${w}`);
  }
});

test('D. accessory_type is authoritative; note hint is advisory only (never re-groups)', () => {
  // the mapping is keyed on accessory_type; the hint function returns a candidate but the row keeps its type group
  assert.match(svcSrc, /groupForAccessoryType/, 'group derives from accessory_type');
  assert.match(svcSrc, /advisoryHint/, 'note hint is exposed as an advisory field');
  // the returned semanticGroup must come from groupForAccessoryType, NOT from the hint
  assert.match(svcRaw, /const semanticGroup = groupForAccessoryType\(accessoryType\)/, 'semanticGroup is set from accessory_type, not the hint');
});

test('E. no Ollama / network / embeddings; no products/inventory/POS', () => {
  assert.doesNotMatch(svcSrc, /ollama|fetch\s*\(|axios|mk_embeddings/i, 'no Ollama/network/embeddings');
  for (const w of ['INSERT INTO products', 'inventory_balances', 'cashbox', 'updatePrice', 'adjustStock']) assert.ok(!svcSrc.includes(w), `no ${w}`);
});

test('F. bridged from ONE handler, view-only', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeNumericSemanticClassification'), `only register may bridge it, found in ${h}`);
  }
  const line = handler.split('\n').find((l) => l.includes("mobileKnowledge:getNumericSemanticClassification'"));
  assert.ok(line && line.includes("withPermission('compatibility.view'"), 'the channel is view-only');
});

test('G. this phase introduces no migration; 126 (R3 baseline) highest, no 127', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('H. service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists');
});
