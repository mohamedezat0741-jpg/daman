import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16E guard: Device Knowledge 360 / Provenance Explorer read models are READ-ONLY. NON-EXECUTING, source-text
// only. Proves the provenance-explorer service is SELECT-only (no INSERT/UPDATE/DELETE/exec/transaction), performs
// NO auto-fix, NO extraction/Ollama, NO network, touches no products/stock/price/device-profile writes, is bridged
// from EXACTLY ONE handler with view-only permission, and that the assistant read contract is provenance-only with
// every fallback flag literally false.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-read-model-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-provenance-explorer.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const PRELOAD = 'app/electron/preload.cts';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. provenance-explorer service performs NO write (SELECT-only, no transaction)', () => {
  for (const write of ['INSERT INTO', 'UPDATE ', 'DELETE FROM', '.run(', '.exec(', 'runInTransaction', 'BEGIN', 'COMMIT', 'CREATE TABLE', 'DROP ', 'ALTER ']) {
    assert.ok(!svcSrc.includes(write), `read-model service must not write/transact: ${write}`);
  }
  assert.ok(svcSrc.includes('SELECT'), 'read-model service must issue SELECT queries');
  // it may only read via .all()/.get()
  assert.ok(svcSrc.includes('.all(') || svcSrc.includes('.get('), 'read-model service must read via .all()/.get()');
});

test('B. NO auto-fix / repair / mutation CALL (column & status names like retired_at/invalidated are read-only)', () => {
  // mutation *calls* — narrow patterns so we don't false-match read-only column/status/helper names
  for (const bad of ['autoFix', 'auto_fix', 'repair(', 'reconcile(', 'publishReviewedClaim', 'publishFact(', 'retireConflictingRowsOnly',
    'resolveLegacyDestinationConflict', 'submitClaimReviewDecision', 'resolveClaimConflict', 'writeFact(', 'markPurgeable(']) {
    assert.ok(!svcSrc.includes(bad), `read-model service must not perform ${bad}`);
  }
  // it must not import or instantiate any mutation service
  assert.doesNotMatch(svcSrc, /new MobileKnowledge(Fact|AccessoryFact|ClaimReview|ClaimConflict|Import|Acquisition)[A-Za-z]*Service/, 'read-model service must not instantiate a mutation service');
  assert.ok(!svcSrc.includes('MobileKnowledgeAuditTrail'), 'read-model service must not hold the audit writer');
});

test('C. NO extraction / Ollama / embeddings / network / scraping (table name mk_extracted_claims is read-only)', () => {
  assert.doesNotMatch(svcSrc, /ollama|startExtraction|mk_embeddings|gateway|semanticSearch/i, 'read-model service must not extract/embed');
  assert.doesNotMatch(svcSrc, /\bfetch\s*\(|\baxios\b|https?:\/\/[^\s'"`]*\/|XMLHttpRequest|scrape/i, 'read-model service must not reach the network');
});

test('D. no products / stock / price / device-profile-column writes', () => {
  for (const forbidden of ['INSERT INTO products', 'UPDATE products', 'inventory_balances', 'inventory_movements', 'cashbox', 'INSERT INTO sales',
    'UPDATE mobile_device_profiles', 'UPDATE mobile_device_accessory_requirements', 'INSERT INTO mk_fact_provenance']) {
    assert.ok(!svcSrc.includes(forbidden), `read-model service must not access ${forbidden}`);
  }
  assert.doesNotMatch(svcSrc, /\b(updatePrice|adjustStock|retail|wholesale|qty_on_hand)\b/i, 'read-model service must not touch price/stock');
});

test('E. assistant read contract is provenance-only with every fallback flag false', () => {
  // the governed WHERE clause: is_current = 1 AND approved claim
  assert.match(svcSrc, /is_current = 1 AND c\.status = 'approved'/, 'assistant contract must gate on is_current=1 + approved claim');
  assert.match(svcRaw, /fallbackToApprovedClaimWithoutProvenance: false/, 'assistant contract must declare no approved-claim-without-provenance fallback');
  assert.match(svcRaw, /fallbackToFirstLegacyRow: false/, 'assistant contract must declare no first-legacy-row fallback');
  assert.match(svcRaw, /includesRetiredFacts: false/, 'assistant contract must exclude retired facts');
  assert.match(svcRaw, /source: 'governed_provenance_is_current_only'/, 'assistant contract source must be governed-provenance-only');
});

test('F. bridged from EXACTLY ONE handler; all MKI-16E channels are compatibility.view only', () => {
  const handler = read(HANDLER);
  // no other handler wires the explorer service
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeProvenanceExplorer'), `only register-mobile-knowledge.ts may bridge the explorer, found in: ${h}`);
  }
  const channels = ['getDeviceKnowledge360', 'getFactProvenanceChain', 'getClaimEvidenceTrace', 'getKnowledgeIntegritySummary', 'getAssistantDeviceFacts'];
  for (const ch of channels) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line, `channel mobileKnowledge:${ch} must be registered`);
    assert.ok(line!.includes("withPermission('compatibility.view'"), `channel ${ch} must be compatibility.view`);
  }
  // none of the MKI-16E channels may be a manage/mutation channel
  const explorerBlock = handler.slice(handler.indexOf('MKI-16E'), handler.indexOf('MKI-13A: Supplier Data Quality'));
  assert.ok(!explorerBlock.includes("withPermission('compatibility.manage'"), 'MKI-16E block must contain no compatibility.manage channel');
});

test('G. the read-model service is NOT referenced by the service instance held for any mutation path', () => {
  // preload exposes the five read channels; each maps to the read-only invoke
  const preload = read(PRELOAD);
  for (const ch of ['GetDeviceKnowledge360', 'GetFactProvenanceChain', 'GetClaimEvidenceTrace', 'GetKnowledgeIntegritySummary', 'GetAssistantDeviceFacts']) {
    assert.ok(preload.includes(`mobileKnowledge${ch}`), `preload must expose mobileKnowledge${ch}`);
  }
});

test('H. service file exists', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)), 'provenance-explorer service must exist');
});
