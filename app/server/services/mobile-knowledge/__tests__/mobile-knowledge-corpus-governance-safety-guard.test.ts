import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16O guard: the corpus-expansion governance service is strictly READ-ONLY preview/classification — it expands
// nothing and admits nothing. Source-text only. Proves: only SELECT (no INSERT/UPDATE/DELETE, no write execution);
// no generation-service / operator-harness invocation; no network / model download; no source/claim/provenance
// creation or raw-document ingestion; no automatic admission or supplier tier promotion; synthetic / legacy /
// evidence-request contents stay excluded; no silent truncation or multi-chunk ambiguity; no renderer arbitrary
// entity list / SQL; IPC view-only; no migration 127; and MKI-16L remains the final answer authority.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-corpus-governance.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const src = stripComments(read(SERVICE));

test('A. read-only: only SELECT — no INSERT/UPDATE/DELETE, no write execution, no network', () => {
  for (const w of ['INSERT ', 'UPDATE ', 'DELETE FROM', 'REPLACE ', 'CREATE ', 'ALTER ', 'DROP ']) assert.ok(!src.toUpperCase().includes(w), `no mutating SQL: ${w}`);
  for (const w of ['.run(', '.exec(', 'withTransaction', 'BEGIN', 'COMMIT', 'audit.record']) assert.ok(!src.includes(w), `no write/audit: ${w}`);
  assert.doesNotMatch(src, /\bfetch\s*\(|https?:\/\/|\/api\/|127\.0\.0\.1|11434|axios/i, 'no network');
  const prepared = [...src.matchAll(/prepare\(\s*`([\s\S]*?)`\s*\)/g)].map((m) => m[1].trim());
  for (const q of prepared) assert.match(q.toUpperCase(), /^(SELECT|PRAGMA)\b/, `only SELECT/PRAGMA: ${q.slice(0, 40)}`);
});

test('B. never invokes generation, the operator harness, or model download', () => {
  for (const w of ['MobileKnowledgeEmbeddingGenerationService', 'generateApprovedKnowledgeEmbeddings', 'mki16m-r2-generate', 'ollama pull', 'pullModel', 'downloadModel', 'serializeVectorFloat32LE']) {
    assert.ok(!src.includes(w), `no generation/download: ${w}`);
  }
});

test('C. creates no source / claim / provenance / raw document', () => {
  for (const w of ['createTrustedSource', 'publishReviewedClaim', 'insertProvenance', 'createClaim', 'captureAcquisitionDocument', 'INSERT INTO mk_trusted_sources', 'INSERT INTO mk_extracted_claims', 'INSERT INTO mk_fact_provenance', 'INSERT INTO mk_raw_documents']) {
    assert.ok(!src.includes(w), `no creation: ${w}`);
  }
});

test('D. nothing is auto-admitted or tier-promoted; admit_* is a RECOMMENDATION, not an action', () => {
  assert.ok(src.includes('previewOnly: true') && src.includes('writesPerformed: false'), 'preview-only, writes never performed');
  assert.ok(src.includes('approvalRequired: true'), 'admission requires approval');
  // 'admit_production' etc. only ever appear as recommendation string literals, never as an executed call
  assert.ok(!/\.admit\w*\s*\(|promoteTier|autoAdmit|autoApprove/i.test(src), 'no admit/promote execution');
  // a T2 supplier source is never production-eligible on its own
  assert.ok(src.includes("(tier === 'T0' || tier === 'T1') && active && !supplier"), 'no auto tier promotion for suppliers');
});

test('E. synthetic / legacy / evidence-request contents stay excluded', () => {
  assert.ok(src.includes("'test_only'") && src.includes('self_labeled_synthetic_test'), 'synthetic is test_only');
  assert.ok(src.includes('legacy accessory rows are never production corpus') || src.includes("entityKind: 'legacy_row'"), 'legacy rows never production');
  assert.ok(src.includes("entityKind: 'evidence_request'") && src.includes("'unsupported'"), 'evidence requests are non-fact / unsupported');
  assert.ok(src.includes('raw numeric never embedded') || src.includes('never production'), 'no raw numeric leakage');
});

test('F. no silent truncation / no multi-chunk ambiguity', () => {
  assert.ok(src.includes('chunkText') && src.includes('single_chunk_supported') && src.includes('multi_chunk_requires_schema'), 'chunk decisions surfaced');
  assert.ok(src.includes('chunk_identity_migration_required') || src.includes('migrationRequired'), 'multi-chunk needs migration, never silent storage');
  assert.ok(!/slice\([^)]*\)\s*;\s*\/\/\s*truncate/i.test(src) && !src.includes('truncateSilently'), 'no silent truncation');
});

test('G. no renderer arbitrary entity list / SQL; admission input is a single {kind,id}', () => {
  assert.match(src, /getCorpusAdmissionDecision\(input: \{ entityKind\?: string; entityId\?: string \}\)/, 'admission takes only kind+id');
  assert.ok(!/input\.(sql|table|column|entities|entityIds|query|path|model|vector)\b/.test(src), 'no arbitrary SQL/table/entity-list/path input');
});

test('H. MKI-16L remains the final answer authority; boundary is explicit', () => {
  assert.ok(src.includes('mki16l_remains_final_answer_authority') || src.includes('final answer authority'), 'governance never answers facts itself');
});

test('I. ten channels are VIEW-only, bridged from ONE handler; no migration 127', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeCorpusGovernanceService'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['getSemanticCorpusSummary', 'listSemanticCorpusEntities', 'listSemanticCorpusCandidates', 'getCorpusAdmissionDecision', 'previewSemanticCorpusExpansion', 'getSemanticCorpusCapacity', 'getSemanticChunkingReadiness', 'getSemanticIndexReadiness', 'getSemanticCorpusVersion', 'getSemanticCorpusRiskMatrix']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'") && !line.includes('compatibility.manage'), `${ch} view-only`);
  }
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('J. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
