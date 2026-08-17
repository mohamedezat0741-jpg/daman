import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16L guard: the evidence-aware assistant is strictly READ-ONLY and answers ONLY from governed facts. NON-
// EXECUTING, source-text only. Proves: no direct SQL / no write execution, no Fact/Claim/Provenance/Lifecycle/
// Evidence-Request mutation, no import/network/Ollama, NO legacy/candidate/historical/first-row/max-min-average
// fallback, governed facts require is_current + approved claim, min_wattage is never answered as a fact, citations
// require provenance+source+document+evidence, field keys are registry-only, IPC is view-only, no migration 127.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-assistant.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const src = stripComments(read(SERVICE));

test('A. no direct SQL and no write execution — the assistant only composes reader services', () => {
  for (const w of ['INSERT ', 'UPDATE ', 'DELETE FROM', 'REPLACE ', 'CREATE ', 'ALTER ', 'DROP ', 'TRUNCATE']) {
    assert.ok(!src.toUpperCase().includes(w), `no mutating SQL: ${w}`);
  }
  for (const w of ['.prepare(', '.run(', '.exec(', 'withTransaction', 'db.transaction', 'BEGIN', 'COMMIT']) {
    assert.ok(!src.includes(w), `no direct SQL / write execution: ${w}`);
  }
});

test('B. calls NO writer of any governed service (no fact/claim/provenance/lifecycle/evidence mutation)', () => {
  for (const w of [
    'createEvidenceRequest', 'transitionEvidenceRequest', 'attachTrustedSource', 'attachRawDocument', 'linkClaim',
    'deferEvidenceRequest', 'cancelEvidenceRequest', 'invalidateNumericLegacyRow', 'resolveLegacyDestinationConflict',
    'publishReviewedClaim', 'publishReviewedClaimsBatch', 'submitClaimReviewDecision', 'resolveClaimConflict',
    'resolveClaimDevice', 'previewProtectedReplacement',
  ]) assert.ok(!src.includes(w), `no writer/decision call: ${w}`);
  // it only ever uses SELECT-only reader methods
  for (const r of ['getDeviceKnowledge360', 'getFactProvenanceChain', 'getClaimEvidenceTrace', 'listEvidenceRequests', 'getNumericSemanticClassification']) {
    assert.ok(src.includes(r), `uses governed reader: ${r}`);
  }
});

test('C. no network, no scraping, no Ollama, no import execution', () => {
  assert.doesNotMatch(src, /ollama|fetch\s*\(|axios|XMLHttpRequest|WebSocket|scrape|https?:\/\//i, 'no network/Ollama');
  // acquisition readiness is consulted read-only via preview/list — never an import/capture/ingest VERB (the
  // read-only status literal 'document_ingested' is fine; an ingest ACTION is not).
  for (const w of ['captureAcquisitionDocument', 'ingestRawDocument', 'ingestDocument', 'runImport', 'executeImport', 'startDocumentExtraction']) assert.ok(!src.includes(w), `no import/ingest action: ${w}`);
});

test('D. NO legacy / candidate / historical / first-row / winner fallback', () => {
  // never surfaces a value as a fact from the physical accessory table or a non-approved / non-current source
  assert.ok(src.includes('legacyValuesExposedAsFacts: false'), 'contract asserts legacy values are never facts');
  assert.ok(src.includes("String(current.claimStatus) !== 'approved'") && src.includes('return null'), 'a non-approved claim yields NO fact');
  assert.ok(src.includes('Number(r.isCurrent) === 1'), 'facts come only from the is_current=1 version');
  // no statistical/positional winner selection over values
  for (const w of ['Math.max', 'Math.min', '.reduce(', 'average', 'Math.round(', '.sort(']) assert.ok(!src.includes(w), `no winner/statistic selection: ${w}`);
});

test('E. min_wattage is never answered as a governed fact', () => {
  assert.ok(!/answerGovernedField\([^)]*['"]min_wattage['"]/.test(src), 'min_wattage never routed as a governed field fact');
  assert.ok(src.includes('legacy_numeric_values_require_governance'), 'ungoverned wattage is surfaced with a governance warning, not a number');
});

test('F. citations require provenance + source + document + evidence', () => {
  for (const field of ['provenanceId', 'sourceId', 'sourceName', 'rawDocumentId', 'evidenceQuote', 'approvedAt', 'isCurrent']) {
    assert.ok(new RegExp(`${field}\\s*:`).test(src), `Citation carries ${field}`);
  }
});

test('G. field keys are registry-only (never guessed)', () => {
  assert.ok(src.includes('resolveCanonicalKey') && src.includes('FIELD_CATALOG.has'), 'unknown/ambiguous fields resolve to null and are rejected');
});

test('H. nine channels are VIEW-only, bridged from ONE handler', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeAssistantService'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['answerDeviceKnowledgeQuestion', 'answerKnowledgeFieldQuestion', 'explainKnowledgeFactSource', 'explainKnowledgeFactGovernance', 'listMissingDeviceKnowledge', 'summarizeDeviceKnowledgeConflicts', 'getKnowledgeFactHistoryAnswer', 'assessKnowledgeAccessoryCompatibility', 'explainKnowledgeAcquisitionBlocker']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'"), `${ch} view-only`);
    assert.ok(line && !line.includes('compatibility.manage'), `${ch} is not manage-gated`);
  }
});

test('I. readOnly is always true; no migration 127; 126 remains highest', () => {
  assert.ok(src.includes('readOnly: true') && !/readOnly:\s*false/.test(src), 'answers are always readOnly:true');
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('J. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
