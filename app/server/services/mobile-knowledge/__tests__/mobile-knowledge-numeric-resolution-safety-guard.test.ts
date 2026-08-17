import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16F-R1 guard: the numeric invalidation executor is SINGLE-ROW and NON-DESTRUCTIVE. NON-EXECUTING, source-text
// only. Proves it issues exactly ONE UPDATE (a lifecycle transition that touches NEITHER requirement_value NOR
// numeric_value), never DELETEs, never bulk-invalidates (no IN(...) / row-list), never auto-corrects (no Math.abs),
// inserts no provenance/claim/destination row directly, never publishes, requires confirm + five fingerprints + the
// session actor, guarantees selectedRowId===invalidatedRowId, is bridged from ONE handler (preview=view,
// invalidate=manage), and introduces no migration 126.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-numeric-legacy-resolution.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. exactly ONE UPDATE, a lifecycle transition that changes NEITHER requirement_value NOR numeric_value', () => {
  const updates = svcSrc.match(/UPDATE\s+mobile_device_accessory_requirements/g) ?? [];
  assert.equal(updates.length, 1, 'exactly one UPDATE to the accessory table');
  // extract the single UPDATE statement text and check its SET clause
  const m = svcSrc.match(/UPDATE\s+mobile_device_accessory_requirements[\s\S]*?WHERE[\s\S]*?`/);
  assert.ok(m, 'the UPDATE statement is present');
  const stmt = m![0];
  assert.ok(!/requirement_value\s*=/.test(stmt), 'the UPDATE must not set requirement_value');
  assert.ok(!/numeric_value\s*=/.test(stmt), 'the UPDATE must not set numeric_value');
  assert.match(stmt, /lifecycle_status\s*=\s*'invalidated'/, 'the UPDATE sets lifecycle_status=invalidated');
  assert.match(stmt, /lifecycle_version\s*=\s*lifecycle_version\s*\+\s*1/, 'the UPDATE increments lifecycle_version');
});

test('B. single-row only: WHERE id = ?, no IN(...) / bulk row list', () => {
  assert.match(svcSrc, /WHERE id = \?/, 'the write targets a single id');
  assert.ok(!/\bIN\s*\(/.test(svcSrc), 'no IN(...) bulk clause anywhere');
  assert.ok(!svcSrc.includes('selectedRowIds') && !svcSrc.includes('rowIds'), 'no row-list parameter — a single selectedRowId only');
});

test('C. no DELETE; no direct INSERT of provenance/claim/destination row', () => {
  assert.ok(!svcSrc.includes('DELETE'), 'no DELETE');
  assert.ok(!svcSrc.includes('INSERT INTO'), 'no direct INSERT (audit goes through the append-only audit trail helper)');
  for (const w of ['insertGovernedRow', 'insertProvenance', 'INSERT INTO mk_fact_provenance', 'INSERT INTO mk_extracted_claims', 'INSERT INTO mobile_device_accessory_requirements']) {
    assert.ok(!svcSrc.includes(w), `no ${w}`);
  }
});

test('D. no auto-correction / no publish / no adopt', () => {
  for (const bad of ['Math.abs', 'Math.max', 'Math.min', 'absolute_value_fix', 'auto_correct', 'publishReviewedClaim', 'transactionalAdopt', 'publishFact(']) {
    assert.ok(!svcSrc.includes(bad), `executor must not ${bad}`);
  }
});

test('E. requires actor (session) + confirm + all five fingerprints', () => {
  assert.match(svcSrc, /if \(!actorId\) throw/, 'actorId is mandatory (server-stamped)');
  assert.match(svcSrc, /input\.confirm !== true/, 'confirm===true is required');
  for (const f of ['destinationFingerprint', 'activeRowsFingerprint', 'numericAssessmentFingerprint', 'sourcePolicyFingerprint', 'profileFingerprint']) {
    assert.ok(svcSrc.includes(f), `fingerprint ${f} is consulted`);
  }
  assert.ok(svcSrc.includes('fingerprint_required') && svcSrc.includes('stale_preview'), 'missing + stale fingerprints are both blocked');
});

test('F. response-contract invariant selectedRowId === invalidatedRowId is asserted', () => {
  assert.ok(svcSrc.includes('invalidatedRowId') && svcSrc.includes('NUMERIC_SELECTED_ROW_MISMATCH'), 'the selected===invalidated invariant is enforced');
});

test('G. one transaction with rollback; no products/inventory/POS', () => {
  assert.ok(svcSrc.includes("this.db.exec('BEGIN')") && svcSrc.includes("this.db.exec('COMMIT')") && svcSrc.includes("this.db.exec('ROLLBACK')"), 'single transaction with rollback');
  for (const w of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'cashbox', 'INSERT INTO sales']) {
    assert.ok(!svcSrc.includes(w), `no ${w}`);
  }
  assert.doesNotMatch(svcSrc, /ollama|fetch\s*\(|axios/i, 'no Ollama / network');
});

test('H. bridged from ONE handler: preview=view, invalidate=manage', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeNumericLegacyResolution'), `only register-mobile-knowledge.ts may bridge it, found in: ${h}`);
  }
  const prev = handler.split('\n').find((l) => l.includes("mobileKnowledge:previewNumericInvalidation'"));
  const inv = handler.split('\n').find((l) => l.includes("mobileKnowledge:invalidateNumericLegacyRow'"));
  assert.ok(prev && prev.includes("withPermission('compatibility.view'"), 'preview is view-only');
  assert.ok(inv && inv.includes("withPermission('compatibility.manage'"), 'invalidate is manage-gated');
  // the renderer never supplies the actor — the handler stamps it from the session
  const invStart = handler.indexOf("mobileKnowledge:invalidateNumericLegacyRow'");
  const invBlock = handler.slice(invStart, invStart + 1600);
  assert.ok(invBlock.includes('actorId: session.user.id'), 'actor is stamped from the session');
  assert.ok(!/selectedRowIds|rowIds/.test(invBlock), 'the invalidate handler binds a single selectedRowId, never a row list');
});

test('I. this phase introduces no migration; 126 (R3 baseline) is highest, no 127', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_'), 'highest migration is 126');
  assert.ok(!migs.some((m) => m.startsWith('127')), 'no migration 127');
});

test('J. service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'executor service must exist');
});
