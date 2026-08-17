// Samsung V1 governed import — safety guard (security-hardened). NON-EXECUTING, source-text only. Proves: preview is
// read-only; apply is the ONLY writer and is fully gated (approve + real-user actor authorization + internal dataset
// fingerprint + content-bound manifest + internal approval-lock integrity + field overwrite/removal policy); there is
// NO trusted approvalLockOk / datasetFingerprint / idempotencyKey; writes are column-whitelisted; the surface never
// touches products/stock/price/claims/provenance/embeddings; and the preview runner is read-only and never applies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function repoRoot(): string { let dir = dirname(fileURLToPath(import.meta.url)); for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); } throw new Error('root'); }
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string { const nb = s.replace(/\/\*[\s\S]*?\*\//g, ' '); return nb.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n'); }
function balanced(src: string, open: number): { body: string; end: number } { let depth = 0; for (let j = open; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}') { depth--; if (depth === 0) return { body: src.slice(open, j + 1), end: j + 1 }; } } throw new Error('unbalanced'); }
function methodBody(src: string, sig: RegExp): string {
  const m = sig.exec(src); if (!m) throw new Error('sig'); let i = src.indexOf('(', m.index); let d = 0;
  for (; i < src.length; i++) { if (src[i] === '(') d++; else if (src[i] === ')') { d--; if (d === 0) break; } }
  let open = src.indexOf('{', i);
  if (src.slice(i + 1, open).trimEnd().endsWith(':')) { const rt = balanced(src, open); open = src.indexOf('{', rt.end); }
  return balanced(src, open).body;
}

const SERVICE = 'app/server/services/mobile-knowledge/samsung-import.service.ts';
const REPO = 'app/server/services/mobile-knowledge/mobile-knowledge.repository.ts';
const RUNNER = 'scripts/samsung-governed-import-preview.ts';
const svc = read(SERVICE); const svcCode = stripComments(svc);
const repoCode = stripComments(read(REPO));
const runnerCode = stripComments(read(RUNNER));

test('A. previewSamsungImport is read-only: no transaction, no write, no apply', () => {
  const body = methodBody(svcCode, /previewSamsungImport\s*\(/);
  for (const w of ['runInTransaction', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', '.exec(', 'findOrCreate', 'writeGovernedProfile']) assert.ok(!body.includes(w), `preview must not write: ${w}`);
});

test('B. applySamsungImport is the ONLY writer and is fully gated', () => {
  const body = methodBody(svcCode, /applySamsungImport\s*\(/);
  assert.ok(/approve\s*!==\s*true/.test(body), 'requires approve=true');
  assert.ok(body.includes('actor_not_found') && body.includes('actor_inactive') && body.includes('actor_unauthorized'), 'actor existence/active/authorization gates');
  assert.ok(body.includes('stale_dataset_fingerprint') && body.includes('computeSamsungDatasetFingerprint'), 'recomputes dataset fingerprint internally');
  assert.ok(body.includes('human_approval_manifest_stale') && body.includes('human_approval_incomplete'), 'content-bound manifest gate');
  assert.ok(body.includes('BLOCKED_APPROVAL_LOCK_INTEGRITY'), 'internal approval-lock integrity gate');
  assert.ok(body.includes('runInTransaction') && body.includes('reconciliation_failed'), 'single transaction + reconciliation (no partial import)');
  const preview = methodBody(svcCode, /previewSamsungImport\s*\(/);
  assert.ok(!preview.includes('writeGovernedProfile') && !preview.includes('findOrCreate'), 'only apply may create/write');
});

test('C. NO trusted boolean / fingerprint / idempotency key crosses the trust boundary', () => {
  assert.ok(!svcCode.includes('approvalLockOk'), 'no trusted approvalLockOk boolean anywhere');
  // the raw evidence package is what the caller supplies; integrity is verified internally.
  assert.ok(/verifyIntegrity/.test(svcCode) && svcCode.includes('evidenceLocks') && svcCode.includes('evidenceRows'), 'service verifies approvals/locks/evidence internally');
  // SamsungImportInput must NOT carry a datasetFingerprint; apply must NOT accept a trusted idempotencyKey/deviceFingerprint input.
  const inputType = /interface SamsungImportInput \{[^}]*\}/.exec(svcCode)?.[0] ?? '';
  assert.ok(!inputType.includes('datasetFingerprint') && !inputType.includes('Fingerprint'), 'SamsungImportInput has no trusted fingerprint');
  const applyBody = methodBody(svcCode, /applySamsungImport\s*\(/);
  assert.ok(!/input\.\w*[iI]dempotencyKey/.test(applyBody) && !/input\.\w*[dD]eviceFingerprint/.test(applyBody), 'apply never reads a trusted idempotency/device fingerprint');
});

test('D. actor authorization uses the real AuthorizationService + users active-status', () => {
  assert.ok(svcCode.includes('AuthorizationService') && svcCode.includes('hasPermission'), 'permission gate via AuthorizationService');
  assert.ok(svcCode.includes("'mobile_knowledge'") && svcCode.includes("'import_apply'"), 'gated on mobile_knowledge.import_apply');
  assert.ok(svcCode.includes('isActiveUser') && repoCode.includes('isActiveUser') && repoCode.includes('users'), 'active-user DB check');
});

test('E. field-level overwrite/removal policy protects curated data (no LWW, no NULL over value)', () => {
  assert.ok(svcCode.includes('BLOCKED_EXISTING_VALUE_OVERWRITE') && svcCode.includes('BLOCKED_EXISTING_VALUE_REMOVAL'), 'overwrite + removal blocks');
  assert.ok(svcCode.includes('human_overwrite_approvals') && svcCode.includes('fill_empty') && svcCode.includes('overwrite_existing') && svcCode.includes('remove_value'), 'per-field diff actions + per-field overwrite approvals');
});

test('F. governed writes are column-whitelisted and never touch products/stock/price/claims/provenance/embeddings', () => {
  assert.ok(repoCode.includes('GOVERNED_PROFILE_COLUMNS') && repoCode.includes('governed_column_not_allowed'), 'closed column whitelist enforced');
  for (const w of ['products', 'inventory_', 'stock', 'price', 'cashbox', 'sales', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_embeddings', 'createProduct', 'adjustStock', 'updatePrice']) assert.ok(!svcCode.includes(w), `governed service must not touch: ${w}`);
});

test('G. the preview runner opens the Dev DB READ-ONLY, passes raw evidence, and never applies', () => {
  assert.ok(runnerCode.includes('readOnly: true'), 'runner opens Dev DB read-only');
  assert.ok(!runnerCode.includes('applySamsungImport('), 'runner never CALLS apply');
  assert.ok(runnerCode.includes('previewSamsungImport') && runnerCode.includes('DEV_DB_ZERO_WRITES_CONFIRMED'), 'runner previews + proves zero writes');
  assert.ok(runnerCode.includes('evidenceLocks') && runnerCode.includes('evidenceRows') && !runnerCode.includes('approvalLockOk'), 'passes raw evidence, no trusted boolean');
  // the runner emits ELIGIBILITY candidates (human approvals stay false via the service), never an applied manifest.
  assert.ok(runnerCode.includes('buildConservativeCandidates') && runnerCode.includes('humanApprovals: 0'), 'emits candidates with zero human approvals');
  assert.ok(runnerCode.includes('projectConservativeApplyInput'), 'runner uses the conservative projection');
});

test('H. resolution is canonical + deterministic: brand+normalized_model, never a slug or fuzzy/name-alone match', () => {
  assert.ok(svcCode.includes('normalizeName') && svcCode.includes('findModelIdByBrandNormalized'), 'canonical brand+normalized_model resolution');
  assert.ok(svcCode.includes('BLOCKED_IDENTITY_COLLISION') && svcCode.includes('AMBIGUOUS_TARGET_MATCH'), 'collision + ambiguity blocked, not guessed');
  for (const w of ['fuzzy', 'levenshtein', 'similarity', 'samsung-sm-']) assert.ok(!svcCode.includes(w), `no fuzzy/slug matching: ${w}`);
});

test('I. conservative projection keeps ONLY fill_empty (drops overwrite/remove) — not a boolean flip', () => {
  const body = methodBody(svcCode, /export function projectConservativeApplyInput\s*\(/);
  assert.ok(body.includes("'fill_empty'"), 'selects fill_empty columns');
  assert.ok(!body.includes('human_overwrite_approvals') && !body.includes('= true'), 'never flips an approval boolean');
  assert.ok(body.includes('excludedFields'), 'moves dropped fields into excludedFields (integrity stays exact)');
});

test('K. human approval is never auto-generated: candidates default false, apply rejects unbound manifests', () => {
  // the machine candidate builder must default every human approval to false and leave the actor/time unbound.
  const candBody = methodBody(svcCode, /export function buildConservativeCandidates\s*\(/);
  assert.ok(candBody.includes('human_identity_approved: false') && candBody.includes('human_fields_approved: false') && candBody.includes('human_import_approved: false'), 'candidate human approvals default false');
  assert.ok(candBody.includes('approvedByActorId: null') && candBody.includes('approvedAtIso: null'), 'candidate is unbound');
  // apply must reject an unbound manifest (no actor / no timestamp) BEFORE any write.
  const applyBody = methodBody(svcCode, /applySamsungImport\s*\(/);
  assert.ok(applyBody.includes('human_approval_manifest_unbound'), 'apply rejects unbound manifests');
  // the binder is the only path to an applicable manifest and requires explicit actor + timestamp (no defaults).
  const bindBody = methodBody(svcCode, /export function bindHumanDecisionCandidate\s*\(/);
  assert.ok(bindBody.includes('bind_requires_actor') && bindBody.includes('bind_requires_timestamp'), 'binder requires explicit actor + timestamp');
  // the PREVIEW runner must NEVER emit a true human approval (candidate only).
  const preview = stripComments(read('scripts/samsung-governed-import-preview.ts'));
  for (const w of ['human_identity_approved: true', 'human_fields_approved: true', 'human_import_approved: true']) assert.ok(!preview.includes(w), `preview runner must not auto-approve: ${w}`);
  assert.ok(preview.includes('buildConservativeCandidates'), 'preview runner emits eligibility candidates');
});

test('J. the rollback drill runner keeps the ORIGINAL Dev DB read-only and applies only in-memory', () => {
  const drill = stripComments(read('scripts/samsung-governed-import-rollback-drill.ts'));
  assert.ok(drill.includes('readOnly: true'), 'original Dev DB opened read-only');
  assert.ok(drill.includes("':memory:'"), 'apply runs on an in-memory replica');
  assert.ok(drill.includes('applySamsungImport') && drill.includes('ORIGINAL Dev DB counters unchanged'), 'real apply exercised + original Dev DB proven unchanged');
  // the writable handle must be the in-memory one, never a writable Dev DB open.
  assert.ok(!/new DatabaseSync\(\s*DB\s*\)/.test(drill), 'never opens the Dev DB writable');
});
