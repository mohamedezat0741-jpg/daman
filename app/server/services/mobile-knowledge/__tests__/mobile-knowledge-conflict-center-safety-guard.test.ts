import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16I guard: the conflict-center aggregator is READ-ONLY. NON-EXECUTING, source-text only. Proves SELECT-only
// (no INSERT/UPDATE/DELETE/exec/run/BEGIN/COMMIT), owns NO generic writer, executes NO resolution (executionEligible
// always false, no execute/resolve method), routes previews to the ORIGINAL channels, has a bounded sort allowlist,
// is bridged from ONE handler view-only, and adds no migration 127.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-conflict-center.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. SELECT-only, no write, no transaction', () => {
  for (const w of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'CREATE TABLE', 'ALTER ', 'DROP ', '.run(', '.exec(', 'BEGIN', 'COMMIT']) {
    assert.ok(!svcSrc.includes(w), `must not write/transact: ${w}`);
  }
  assert.ok(svcSrc.includes('SELECT') && (svcSrc.includes('.all(') || svcSrc.includes('.get(')), 'reads via SELECT');
});

test('B. owns no writer / executes no resolution', () => {
  for (const w of ['MobileKnowledgeAuditTrail', 'publishReviewedClaim', 'transactionalAdopt', 'resolveLegacyDestinationConflict',
    'invalidateNumericLegacyRow', 'submitClaimReviewDecision', 'executeConflict', 'resolveConflict(', 'applyConflict']) {
    assert.ok(!svcSrc.includes(w), `must not: ${w}`);
  }
  assert.match(svcRaw, /executionEligible: false/, 'execution is never eligible');
});

test('C. bounded sort allowlist; no generic orderBy', () => {
  assert.match(svcRaw, /CONFLICT_SORTS = Object\.freeze\(\['severity', 'newest', 'oldest', 'field', 'conflictType'\]/, 'closed sort set');
  assert.match(svcSrc, /invalid sort/, 'invalid sort is rejected');
  assert.ok(!/order by \$\{/i.test(svcSrc) && !svcSrc.includes('orderBy'), 'no dynamic orderBy interpolation');
});

test('D. preview routes point to compatibility.view channels only (no execution endpoint)', () => {
  const routes = [...svcRaw.matchAll(/'mobileKnowledge:([a-zA-Z]+)'/g)].map((m) => m[1]);
  for (const r of routes) {
    assert.ok(/^(get|list|preview|detect|simulate)/.test(r), `preview route ${r} must be a read channel`);
  }
});

test('E. no network / Ollama / embeddings; no products/inventory/POS', () => {
  assert.doesNotMatch(svcSrc, /ollama|fetch\s*\(|axios|scrape|mk_embeddings|https?:\/\//i, 'no network/Ollama');
  for (const w of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'cashbox', 'adjustStock']) assert.ok(!svcSrc.includes(w), `no ${w}`);
});

test('F. all six channels view-only, bridged from ONE handler; no manage/execute', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeConflictCenter'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['listKnowledgeConflicts', 'getKnowledgeConflict', 'getKnowledgeConflictSummary', 'getKnowledgeConflictCounts', 'getKnowledgeConflictTimeline', 'getKnowledgeConflictPreviewRoute']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'"), `${ch} view-only`);
  }
});

test('G. no migration 127; 126 remains highest', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('H. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
