import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16F guard: the legacy numeric governance service is a READ-ONLY PREVIEW. NON-EXECUTING, source-text only.
// Proves it is SELECT-only (no INSERT/UPDATE/DELETE/exec/run/BEGIN/COMMIT), writes no provenance/claim/audit,
// never auto-corrects (no absolute-value / highest / lowest / average), never publishes/adopts, never runs Ollama
// or the network, touches no products/inventory/POS, is bridged from EXACTLY ONE handler with view-only
// permission, and that NO migration 126 was introduced by this phase.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-numeric-legacy-governance.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. service performs NO write (SELECT-only, no transaction)', () => {
  for (const w of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'CREATE TABLE', 'ALTER ', 'DROP ', '.run(', '.exec(', 'runInTransaction', 'BEGIN', 'COMMIT']) {
    assert.ok(!svcSrc.includes(w), `numeric governance service must not write/transact: ${w}`);
  }
  assert.ok(svcSrc.includes('SELECT'), 'service must issue SELECT queries');
  assert.ok(svcSrc.includes('.all(') || svcSrc.includes('.get('), 'service must read via .all()/.get()');
});

test('B. writes no provenance / claim / audit', () => {
  for (const w of ['INSERT INTO mk_fact_provenance', 'INSERT INTO mk_extracted_claims', 'INSERT INTO mk_knowledge_audit_events',
    'UPDATE mk_fact_provenance', 'UPDATE mobile_device_accessory_requirements', 'MobileKnowledgeAuditTrail']) {
    assert.ok(!svcSrc.includes(w), `numeric governance service must not write: ${w}`);
  }
});

test('C. NO auto-correction COMPUTATION / publish / adopt; forbidden vocab is only DECLARED (not executed)', () => {
  // the FORBIDDEN vocabulary must be declared so it can be asserted-against; declaring it is correct, not a violation
  assert.match(svcRaw, /FORBIDDEN_NUMERIC_DECISIONS/, 'service declares the forbidden-decision vocabulary');
  // no auto-resolution COMPUTATION (abs to "fix" a negative, max/min to pick a winner, sum to average)
  for (const bad of ['Math.abs(', 'Math.max(', 'Math.min(', 'reduce((a, b) => a + b', 'autoCorrect(']) {
    assert.ok(!svcSrc.includes(bad), `numeric governance service must not compute an auto-resolution: ${bad}`);
  }
  // the forbidden decision names must appear ONLY inside the FORBIDDEN_NUMERIC_DECISIONS declaration, never elsewhere
  for (const bad of ['average_values', 'choose_highest', 'choose_lowest', 'absolute_value_fix', 'auto_publish', 'force_resolve']) {
    assert.equal((svcSrc.match(new RegExp(bad, 'g')) ?? []).length, 1, `forbidden name ${bad} must appear exactly once (its declaration)`);
  }
  // never publishes or adopts from here
  for (const bad of ['publishReviewedClaim', 'transactionalAdopt', 'resolveLegacyDestinationConflict', 'publishFact(']) {
    assert.ok(!svcSrc.includes(bad), `numeric governance service must not publish/adopt: ${bad}`);
  }
});

test('D. NO Ollama / network / embeddings / scraping', () => {
  assert.doesNotMatch(svcSrc, /ollama|gateway|startExtraction|mk_embeddings/i, 'must not extract/embed');
  assert.doesNotMatch(svcSrc, /\bfetch\s*\(|\baxios\b|https?:\/\/[^\s'"`]*\/|XMLHttpRequest|scrape/i, 'must not reach the network');
});

test('E. no products / inventory / price / POS mutation', () => {
  for (const w of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'inventory_movements', 'cashbox', 'INSERT INTO sales']) {
    assert.ok(!svcSrc.includes(w), `must not access ${w}`);
  }
  assert.doesNotMatch(svcSrc, /\b(updatePrice|adjustStock|retail|wholesale|qty_on_hand)\b/i, 'must not touch price/stock');
});

test('F. bridged from EXACTLY ONE handler; all five MKI-16F channels are compatibility.view', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeNumericLegacyGovernance'), `only register-mobile-knowledge.ts may bridge it, found in: ${h}`);
  }
  const channels = ['getNumericLegacyFieldPreview', 'assessNumericLegacyRow', 'getNumericConflictGroups', 'simulateNumericLifecycleDecision', 'getNumericGovernanceIntegrity'];
  for (const ch of channels) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line, `channel ${ch} must be registered`);
    assert.ok(line!.includes("withPermission('compatibility.view'"), `channel ${ch} must be compatibility.view`);
  }
});

test('G. this phase introduces no migration; 126 (16F-R3 approved baseline) is the highest, no 127', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  const highest = migs[migs.length - 1];
  assert.ok(highest.startsWith('126_'), `highest migration must be 126 (R3 baseline), found: ${highest}`);
  assert.ok(!migs.some((m) => m.startsWith('127')), 'no migration 127 may exist');
});

test('H. service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'numeric governance service must exist');
});
