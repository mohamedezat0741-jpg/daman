import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16G guard: the protected-source replacement PREVIEW service is READ-ONLY. NON-EXECUTING, source-text only.
// Proves it is SELECT-only (no INSERT/UPDATE/DELETE/exec/run/BEGIN/COMMIT), never publishes/supersedes/creates
// provenance or claims, never attaches a source, never mutates a fact/request/tier, predicts proposedNextVersion
// WITHOUT executing it, keeps a closed decision vocabulary, is bridged from ONE handler view-only, and adds no
// migration 127.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-protected-source-replacement.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. SELECT-only, no write, no transaction', () => {
  for (const w of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', 'CREATE TABLE', 'ALTER ', 'DROP ', '.run(', '.exec(', 'runInTransaction', 'BEGIN', 'COMMIT']) {
    assert.ok(!svcSrc.includes(w), `must not write/transact: ${w}`);
  }
  assert.ok(svcSrc.includes('SELECT') && (svcSrc.includes('.all(') || svcSrc.includes('.get(')), 'reads via SELECT');
});

test('B. never publishes / supersedes / creates provenance or claims / attaches source', () => {
  // no writes to governed tables (reading WHERE is_current = 1 is fine; guard A already proves no INSERT/UPDATE exist)
  for (const w of ['INSERT INTO mk_fact_provenance', 'UPDATE mk_fact_provenance', 'INSERT INTO mk_extracted_claims',
    'publishReviewedClaim', 'transactionalAdopt', 'MobileKnowledgeAuditTrail',
    'UPDATE mk_evidence_requests', 'UPDATE mk_trusted_sources']) {
    assert.ok(!svcSrc.includes(w), `must not: ${w}`);
  }
  // no SET-clause writes to any protected column (these appear only inside an UPDATE, of which there are none)
  for (const w of ['SET is_current', 'SET superseded_by', 'SET source_id', 'SET trust_tier', 'SET fact_version']) {
    assert.ok(!svcSrc.includes(w), `must not write: ${w}`);
  }
});

test('C. predicts proposedNextVersion but never executes the v1->v2 transition', () => {
  assert.match(svcRaw, /proposedNextVersion/, 'predicts the next version');
  assert.match(svcRaw, /provenanceV2WouldBeCreated: false/, 'declares no v2 is created');
  assert.match(svcRaw, /previewOnly: true/, 'preview-only');
  // the version is only computed (cur.ver + 1), never written
  assert.ok(!/fact_version\s*=/.test(svcSrc), 'never assigns fact_version in SQL');
});

test('D. closed decision vocabulary; recommendation is one of the four', () => {
  assert.match(svcRaw, /REPLACEMENT_DECISIONS = Object\.freeze\(\['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim'\]/, 'closed four-decision set');
});

test('E. no network / Ollama / embeddings; no products/inventory/POS', () => {
  assert.doesNotMatch(svcSrc, /ollama|fetch\s*\(|axios|scrape|mk_embeddings|https?:\/\//i, 'no network/Ollama');
  for (const w of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'cashbox', 'adjustStock']) assert.ok(!svcSrc.includes(w), `no ${w}`);
});

test('F. bridged from ONE handler, view-only', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeProtectedSourceReplacement'), `only register may bridge it, found in ${h}`);
  }
  const line = handler.split('\n').find((l) => l.includes("mobileKnowledge:previewProtectedReplacement'"));
  assert.ok(line && line.includes("withPermission('compatibility.view'"), 'preview is view-only');
  // there must be NO manage/execute replacement channel
  assert.ok(!handler.includes('executeProtectedReplacement') && !handler.includes('applyProtectedReplacement'), 'no live-replacement channel exists');
});

test('G. no migration 127; 126 remains highest', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('H. service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists');
});
