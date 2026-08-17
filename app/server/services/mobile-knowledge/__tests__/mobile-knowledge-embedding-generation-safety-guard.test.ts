import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16M-R2 guard: the controlled embedding-generation WRITE service is operator-gated and tightly bounded. Source-
// text only. Proves: it writes ONLY mk_embeddings (INSERT) + the append-only audit trail — no UPDATE/DELETE, no
// business-table write; it is confirm-gated + actor-required; the model/digest/dimension are fixed constants asserted
// against the caller (no renderer model/vector/DB-path input); only the closed preview allowlist of governed entities
// is written (raw_document / synthetic excluded, legacy tokens refused); it is NEVER bridged to the renderer (no
// generation IPC); it creates no fact/claim; and there is no migration 127.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-embedding-generation.service.ts';
const src = stripComments(read(SERVICE));

test('A. writes ONLY mk_embeddings (INSERT) + audit; no UPDATE/DELETE, no business-table write', () => {
  for (const w of ['UPDATE ', 'DELETE FROM', 'REPLACE ', 'DROP ', 'ALTER ', 'TRUNCATE']) assert.ok(!src.toUpperCase().includes(w), `no mutating verb: ${w}`);
  const inserts = [...src.matchAll(/INSERT\s+INTO\s+(\w+)/gi)].map((m) => m[1]);
  for (const t of inserts) assert.equal(t, 'mk_embeddings', `the only direct INSERT target is mk_embeddings (found ${t})`);
  // audit is delegated to the INSERT-only audit trail helper
  assert.ok(src.includes('this.audit.record'), 'audit via the append-only trail');
  for (const t of ['products', 'inventory', 'mobile_device_profiles', 'mobile_device_accessory_requirements', 'mk_extracted_claims', 'mk_fact_provenance']) {
    assert.ok(!new RegExp(`(INSERT|UPDATE|DELETE)[^;]*${t}`, 'i').test(src), `no write to ${t}`);
  }
});

test('B. confirm-gated + actor-required; model/digest/dimension are fixed and re-verified', () => {
  assert.ok(src.includes('input.confirm !== true') && src.includes("fail('confirmation_required')"), 'confirmation required');
  assert.ok(src.includes("fail('actor_required')"), 'actor required (server/operator-stamped)');
  assert.match(src, /R2_MODEL_ID = 'nomic-embed-text'/, 'fixed model id');
  assert.match(src, /R2_DIMENSION = 768/, 'fixed dimension');
  assert.ok(src.includes('BLOCKED_MKI16M_R2_MODEL_IDENTITY_CHANGED'), 'model identity re-verified');
});

test('C. no raw vector / DB-path input; the embedder is injected (model/digest/dim are re-verified constants)', () => {
  // a caller may pass the LIVE-probed model/digest/dimension for RE-VERIFICATION (asserted against fixed constants),
  // but never a raw vector, an embedding, or a DB path — and the service is not renderer-callable at all (guard F).
  assert.ok(!/input\.(vector|embedding|rawVector|dbPath|path)\b/.test(src), 'no renderer-supplied vector/DB-path');
  assert.ok(src.includes('embedFn: EmbedFn') && src.includes('this.embedFn'), 'the embedding function is injected, not a raw vector');
  assert.ok(src.includes('!== R2_MODEL_ID') && src.includes('!== R2_MODEL_DIGEST') && src.includes('!== R2_DIMENSION'), 'caller-supplied identity is asserted against fixed constants');
});

test('D. only the closed governed allowlist is written; raw_document/synthetic/legacy excluded', () => {
  assert.match(src, /R2_ENTITY_KINDS = new Set\(\['claim', 'device_profile'\]\)/, 'raw_document is out of scope');
  assert.ok(src.includes('BLOCKED_MKI16M_R2_ENTITY_ALLOWLIST_MISMATCH'), 'entities must equal the preview allowlist');
  assert.ok(src.includes('BLOCKED_MKI16M_R2_ELIGIBILITY_DRIFT') && src.includes('preview.entities.length !== 3'), 'exactly 3 governed entities');
  assert.ok(src.includes('FORBIDDEN_TOKENS') && src.includes('assertNoLeak'), 'legacy tokens are refused');
  assert.ok(/'min_wattage'/.test(src) && /'lightning'/.test(src) && /'-20'/.test(src), 'forbidden tokens include legacy/wattage/lightning');
});

test('E. idempotent + never overwrites; a differing stored row is a stale block', () => {
  assert.ok(src.includes('noop_all_exact_duplicates'), 'a full duplicate run is an audit-free no-op');
  assert.ok(src.includes('BLOCKED_MKI16M_R2_STALE_EXISTING_ROW'), 'a differing row is never overwritten');
  assert.ok(src.includes("this.db.exec('BEGIN')") && src.includes("this.db.exec('ROLLBACK')") && src.includes("this.db.exec('COMMIT')"), 'all-or-nothing transaction');
});

test('F. NEVER bridged to the renderer (no generation IPC); the operator CLI is not renderer-wired', () => {
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts')) continue;
    const s = read(`app/electron/ipc/handlers/${h}`);
    assert.ok(!s.includes('MobileKnowledgeEmbeddingGenerationService') && !s.includes('generateApprovedKnowledgeEmbeddings') && !s.includes('mki16m-r2-generate'), `no generation wiring in handler ${h}`);
  }
});

test('G. creates no fact/claim/provenance; no migration 127', () => {
  for (const w of ['publishReviewedClaim', 'insertProvenance', 'createClaim', 'mk_fact_provenance', 'INSERT INTO mk_extracted_claims']) {
    assert.ok(!src.includes(w), `no fact/claim creation: ${w}`);
  }
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('H. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
