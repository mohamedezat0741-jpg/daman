import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16N guard: the governed semantic-retrieval service is strictly READ-ONLY and routes only — the final answer is
// always MKI-16L-governed. Source-text only. Proves: no INSERT/UPDATE/DELETE (no query-vector / search-history
// persistence), only SELECT over the EXISTING corpus; the local runtime is used only for the in-memory query
// embedding (localhost, no /api/pull, no download); it never invokes the generation service; the model + hybrid
// weights are fixed server-side constants (no renderer model/vector/weight/DB-path input); a snippet is never the
// answerText, a score is never confidence, and an embedding row is never a citation (answers + citations come from
// the assistant); IPC is view-only; no migration 127.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-semantic-retrieval.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const src = stripComments(read(SERVICE));

test('A. read-only: no INSERT/UPDATE/DELETE, no persistence, only SELECT over the existing corpus', () => {
  for (const w of ['INSERT ', 'UPDATE ', 'DELETE FROM', 'REPLACE ', 'CREATE ', 'ALTER ', 'DROP ']) assert.ok(!src.toUpperCase().includes(w), `no mutating SQL: ${w}`);
  for (const w of ['.run(', '.exec(', 'withTransaction', 'BEGIN', 'COMMIT', 'audit.record']) assert.ok(!src.includes(w), `no write execution / audit: ${w}`);
  const prepared = [...src.matchAll(/prepare\(\s*`([\s\S]*?)`\s*\)/g)].map((m) => m[1].trim());
  assert.ok(prepared.length > 0, 'the service queries');
  for (const q of prepared) assert.match(q.toUpperCase(), /^SELECT\b/, `only SELECT: ${q.slice(0, 40)}`);
});

test('B. the SERVICE never reaches the network (module invariant); the localhost runtime is INJECTED', () => {
  // the mobile-knowledge module must not touch the network — the query-embedding runtime is injected from outside
  assert.doesNotMatch(src, /\bfetch\s*\(|https?:\/\/|\/api\/|127\.0\.0\.1|11434|axios|XMLHttpRequest/i, 'the service is network-free');
  assert.ok(src.includes('embedFn: EmbedFn') && src.includes('runtimeCheck: RuntimeCheck'), 'the runtime is injected');
  // the electron-side adapter (outside the module) is localhost-only and never pulls/downloads a model
  const ADAPTER = 'app/electron/ipc/mobile-knowledge-embedding-runtime.ts';
  const adapter = read(ADAPTER);
  const urls = [...adapter.matchAll(/https?:\/\/[^'"`\s]+/g)].map((m) => m[0]);
  for (const u of urls) assert.ok(/127\.0\.0\.1|localhost/.test(u), `adapter is localhost-only: ${u}`);
  assert.ok(!/\/api\/pull|ollama\s+pull|pullModel|downloadModel/i.test(adapter), 'adapter never downloads/pulls');
  for (const ep of [...adapter.matchAll(/\/api\/(\w+)/g)].map((m) => m[1])) assert.ok(['tags', 'embeddings'].includes(ep), `adapter uses only tags/embeddings (found ${ep})`);
});

test('C. never invokes the generation service or operator harness', () => {
  for (const w of ['MobileKnowledgeEmbeddingGenerationService', 'generateApprovedKnowledgeEmbeddings', 'mki16m-r2-generate', 'buildExecutionPreview']) {
    assert.ok(!src.includes(w), `no generation invocation: ${w}`);
  }
});

test('D. fixed model + closed hybrid weights; no renderer model/vector/weight/DB-path input', () => {
  assert.match(src, /RETRIEVAL_MODEL = 'nomic-embed-text'/, 'fixed model');
  assert.match(src, /RETRIEVAL_DIMENSION = 768/, 'fixed dimension');
  assert.match(src, /configVersion: 'closed_hybrid_config_v1'/, 'closed hybrid config');
  assert.ok(src.includes('CLOSED_HYBRID_CONFIG.lexicalWeight') && src.includes('CLOSED_HYBRID_CONFIG.semanticWeight'), 'weights come from the closed config');
  assert.ok(!/input\.(model|modelId|vector|embedding|rawVector|lexicalWeight|semanticWeight|weight|weights|dbPath|path|dimension|digest)\b/.test(src), 'no renderer-supplied model/vector/weight/path');
});

test('E. a snippet is never the answer, a score never confidence, an embedding never a citation', () => {
  // the FINAL answer + citations come from the MKI-16L assistant, not from retrieval
  assert.ok(src.includes('this.assistant.answerDeviceKnowledgeQuestion'), 'the final answer is composed by the MKI-16L assistant');
  assert.ok(!/answerText\s*[:=]\s*[^;]*snippet/i.test(src), 'a snippet is never assigned as answerText');
  assert.ok(!/confidence\s*[:=]\s*[^;]*(semanticScore|hybridScore|lexicalScore)/i.test(src), 'a similarity score is never used as confidence');
  assert.ok(!/citation.*(vector|mk_embeddings|embeddingId)/i.test(src), 'a citation is never built from an embedding row');
  assert.ok(src.includes('final_answer_requires_governed_provenance') || src.includes('requires_governed_provenance'), 'the governance boundary is explicit');
});

test('F. governance post-filter excludes candidate / historical / stale / orphan; answerEligible is governed-only', () => {
  assert.ok(src.includes('answerEligible') && src.includes("governanceState === 'governed_current'"), 'answerEligible requires a governed current entity');
  for (const b of ['candidate_only', 'historical', 'stale_embedding', 'orphan_embedding', 'not_governed', 'synthetic_production_ineligible']) assert.ok(src.includes(b), `governance blocker: ${b}`);
});

test('G. six channels are VIEW-only, bridged from ONE handler; no migration 127', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeSemanticRetrievalService'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['searchGovernedKnowledge', 'searchGovernedKnowledgeLexical', 'searchGovernedKnowledgeSemantic', 'searchGovernedKnowledgeHybrid', 'getSemanticSearchHealth', 'answerKnowledgeQuestionWithRetrieval']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'") && !line.includes('compatibility.manage'), `${ch} view-only`);
  }
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('H. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
