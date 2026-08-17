import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16P guard: the trusted-source & evidence-intake readiness service is strictly READ-ONLY assessment/preview.
// Source-text only. Proves: only SELECT (no INSERT/UPDATE/DELETE, no write execution); no source / acquisition /
// raw-document / claim / provenance writer and no evidence-request transition; no embedding generation; no network /
// scraping / URL / renderer path; authority is never a name/domain alone; a supplier is never tier-promoted; the
// synthetic document stays excluded and circular evidence is blocked; nothing is auto-admitted; intake and
// publishing are never coupled; IPC is view-only; no migration 127; MKI-16L stays the answer authority.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-evidence-intake-readiness.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const src = stripComments(read(SERVICE));

test('A. read-only: only SELECT — no INSERT/UPDATE/DELETE, no write execution, no network', () => {
  for (const w of ['INSERT ', 'UPDATE ', 'DELETE FROM', 'REPLACE ', 'CREATE ', 'ALTER ', 'DROP ']) assert.ok(!src.toUpperCase().includes(w), `no mutating SQL: ${w}`);
  for (const w of ['.run(', '.exec(', 'withTransaction', 'BEGIN', 'COMMIT', 'audit.record']) assert.ok(!src.includes(w), `no write/audit: ${w}`);
  assert.doesNotMatch(src, /\bfetch\s*\(|https?:\/\/|\/api\/|127\.0\.0\.1|11434|axios|scrape|puppeteer|playwright/i, 'no network/scraping');
  const prepared = [...src.matchAll(/prepare\(\s*`([\s\S]*?)`\s*\)/g)].map((m) => m[1].trim());
  for (const q of prepared) assert.match(q.toUpperCase(), /^SELECT\b/, `only SELECT: ${q.slice(0, 40)}`);
});

test('B. invokes NO source / acquisition / raw-document / claim / provenance writer, no evidence transition, no embedding', () => {
  for (const w of ['createTrustedSource', 'updateTrustedSource', 'setTrustedSourceActive', 'createAcquisitionJob', 'captureAcquisitionDocument', 'publishReviewedClaim', 'submitClaimReviewDecision', 'createClaim', 'insertProvenance', 'createEvidenceRequest', 'transitionEvidenceRequest', 'attachTrustedSource', 'attachRawDocument', 'generateApprovedKnowledgeEmbeddings', 'serializeVectorFloat32LE']) {
    assert.ok(!src.includes(w), `no writer/transition/embedding: ${w}`);
  }
});

test('C. authority is never a name/domain alone; no AI inference; no user-entered tier trust', () => {
  assert.ok(src.includes('name_and_domain_are_not_authority') && src.includes('nameAloneIsAuthority: false'), 'a name/domain is never authority');
  assert.ok(src.includes('aiInferenceUsed: false'), 'no AI inference for authority');
  assert.ok(src.includes('verified_from_existing_governed_record') && src.includes('external_authority_verification_pending'), 'authority is record-verified with an explicit external gap');
});

test('D. no supplier tier promotion; nothing auto-admitted; production requires authority AND scope', () => {
  assert.ok(src.includes("(tier === 'T0' || tier === 'T1') && active && !supplier && authorityVerified && scopeVerified"), 'production needs tier + active + authority + scope + not-supplier');
  assert.ok(src.includes('supplier_review_only'), 'a supplier is review-only');
  assert.ok(!/promoteTier|autoAdmit|autoApprove|\.admit\w*\s*\(/i.test(src), 'no admit/promote execution');
  assert.ok(src.includes('approvalRequired: true') && src.includes('writesPerformed: false'), 'approval-gated preview, writes never performed');
});

test('E. synthetic excluded (from content lineage, not filename); circular evidence blocked', () => {
  assert.ok(src.includes('blocked_synthetic'), 'synthetic documents are blocked');
  assert.ok(src.includes('synthetic|test') && src.includes('content_text') || src.includes('String(d.ct'), 'synthetic detected from document CONTENT, not the filename');
  assert.ok(src.includes('blocked_circular') && src.includes('circularEvidence'), 'circular evidence blocked');
});

test('F. intake and publishing are never coupled; the expected-write plan keeps them separate', () => {
  assert.ok(src.includes('expectedWritePlan') && src.includes('publish_separately') && src.includes('embed_only_after_governed_provenance'), 'plan separates intake, publish and embedding');
  assert.ok(src.includes('expectedClaimWrites: 0'), 'the preview never plans a claim write in this phase');
});

test('G. no arbitrary path / URL / SQL / renderer entity list', () => {
  assert.ok(!/input\.(path|url|sql|table|column|dbPath|sourceName|tier)\b/.test(src), 'no renderer-supplied path/url/sql/name/tier');
  assert.ok(src.includes('MobileKnowledgeAcquisitionReadinessService'), 'local files come via the allowlisted MKI-16K reader');
});

test('H. ten channels are VIEW-only, bridged from ONE handler; no migration 127; MKI-16L authority', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeEvidenceIntakeReadinessService'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['listTrustedSourceCandidates', 'getTrustedSourceCandidateAssessment', 'getSourceAuthorityAssessment', 'getSourceScopeAssessment', 'listEvidenceDocumentCandidates', 'getEvidenceDocumentAssessment', 'matchDocumentsToEvidenceRequests', 'previewGovernedEvidenceIntake', 'getEvidenceIntakeReadiness', 'getEvidenceIntakeRiskSummary']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'") && !line.includes('compatibility.manage'), `${ch} view-only`);
  }
  assert.ok(src.includes('mki16l_remains_final_answer_authority'), 'MKI-16L remains the answer authority');
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('I. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
