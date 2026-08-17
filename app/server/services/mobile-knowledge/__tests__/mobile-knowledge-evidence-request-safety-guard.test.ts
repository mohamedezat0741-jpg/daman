import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16F-R3 guard: the evidence-request service writes ONLY its own table (mk_evidence_requests) + the append-only
// audit trail. NON-EXECUTING, source-text only. Proves it creates NO fact/provenance/claim, changes NO accessory
// lifecycle, never DELETEs, reaches no network/Ollama, enforces a CLOSED legal-transition contract, and is bridged
// from ONE handler with view/manage separation. Also proves migration 126 is additive-only (no ALTER/DROP/DELETE).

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-evidence-request.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const MIGRATION = 'app/server/db/migrations/126_mobile_evidence_requests.sql';
const svcRaw = read(SERVICE);
const svcSrc = stripComments(svcRaw);

test('A. the ONLY write targets are mk_evidence_requests + the append-only audit helper', () => {
  // every INSERT/UPDATE in the service must target mk_evidence_requests
  for (const m of svcSrc.match(/INSERT INTO\s+(\w+)/g) ?? []) assert.ok(m.includes('mk_evidence_requests'), `unexpected INSERT: ${m}`);
  for (const m of svcSrc.match(/UPDATE\s+(\w+)/g) ?? []) assert.ok(m.includes('mk_evidence_requests'), `unexpected UPDATE: ${m}`);
  assert.ok(svcSrc.includes('this.audit.record'), 'audit is via the append-only helper');
});

test('B. creates NO fact/provenance/claim; changes NO accessory lifecycle; never DELETEs', () => {
  for (const w of ['INSERT INTO mk_fact_provenance', 'UPDATE mk_fact_provenance', 'INSERT INTO mk_extracted_claims',
    'UPDATE mk_extracted_claims', 'INSERT INTO mobile_device_accessory_requirements', 'UPDATE mobile_device_accessory_requirements',
    'DELETE FROM', 'lifecycle_status =', 'is_current', 'publishReviewedClaim', 'transactionalAdopt']) {
    assert.ok(!svcSrc.includes(w), `evidence-request service must not: ${w}`);
  }
});

test('C. no network / Ollama / scraping / embeddings', () => {
  assert.doesNotMatch(svcSrc, /ollama|fetch\s*\(|axios|scrape|mk_embeddings|https?:\/\//i, 'no network/Ollama/scraping');
});

test('D. closed legal-transition contract + optimistic concurrency + session actor', () => {
  assert.match(svcRaw, /LEGAL_TRANSITIONS/, 'the legal-transition graph is declared');
  assert.match(svcSrc, /illegal_transition/, 'illegal transitions are blocked');
  assert.match(svcSrc, /stale_status_version/, 'optimistic status_version concurrency is enforced');
  assert.match(svcSrc, /status_version = \?/, 'the UPDATE guards on the prior status_version');
  assert.match(svcSrc, /if \(!actorId\) throw/, 'actor is mandatory (server-stamped)');
  // the renderer never supplies status directly as a raw column write — only a closed toStatus is validated
  assert.match(svcSrc, /EVIDENCE_STATUSES as readonly string\[\]\)\.includes\(toStatus\)/, 'toStatus is validated against the closed set');
});

test('E. bridged from ONE handler: preview/list/get view, create/transition manage', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeEvidenceRequest'), `only register may bridge it, found in ${h}`);
  }
  const view = ['previewEvidenceRequests', 'listEvidenceRequests', 'getEvidenceRequest'];
  const manage = ['createEvidenceRequest', 'transitionEvidenceRequest'];
  for (const ch of view) { const l = handler.split('\n').find((x) => x.includes(`mobileKnowledge:${ch}'`)); assert.ok(l && l.includes("withPermission('compatibility.view'"), `${ch} view-only`); }
  for (const ch of manage) { const l = handler.split('\n').find((x) => x.includes(`mobileKnowledge:${ch}'`)); assert.ok(l && l.includes("withPermission('compatibility.manage'"), `${ch} manage-gated`); }
  // create/transition stamp the actor from the session
  assert.ok(handler.includes('mobileKnowledge:createEvidenceRequest') && handler.slice(handler.indexOf("mobileKnowledge:createEvidenceRequest'")).includes('actorId: session.user.id'), 'create stamps session actor');
});

test('F. migration 126 is additive-only (no ALTER/DROP/DELETE of existing objects); 126 highest', () => {
  const mig = read(MIGRATION);
  assert.ok(!/\bALTER\s+TABLE\b/i.test(mig), 'no ALTER TABLE');
  assert.ok(!/\bDROP\b/i.test(mig), 'no DROP');
  assert.ok(!/\bDELETE\s+FROM\b/i.test(mig), 'no DELETE FROM statement');   // ON DELETE RESTRICT (FK clause) is fine
  assert.match(mig, /CREATE TABLE IF NOT EXISTS mk_evidence_requests/, 'creates the new table');
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('G. service + migration files exist', () => {
  assert.ok(existsSync(resolve(ROOT, SERVICE)) && existsSync(resolve(ROOT, MIGRATION)), 'files exist');
});
