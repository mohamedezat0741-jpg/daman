import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16M_PREVIEW guard: the semantic-search / embeddings readiness service is strictly PREVIEW & READ-ONLY. NON-
// EXECUTING, source-text only. Proves: no model download / ollama pull / embedding endpoint / network, only SELECT
// (no INSERT/UPDATE/DELETE, no write into mk_embeddings, no transaction), no migration 127, preview-only + writes-
// never, no arbitrary vector/model input, the governed device-profile text never reads the legacy accessory table
// nor evidence-request values, circular/candidate/historical are excluded, a semantic hit is never a direct answer
// (MKI-16L verification stays mandatory), IPC is view-only, and identity is deterministic (no time/random).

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-semantic-readiness.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const src = stripComments(read(SERVICE));

test('A. no model download / ollama pull / embedding endpoint / network', () => {
  // no network transport or Ollama HTTP endpoint (the provider TAG 'ollama_local' is a declarative label, not a call)
  assert.doesNotMatch(src, /fetch\s*\(|axios|XMLHttpRequest|WebSocket|https?:\/\/|\/api\/(pull|embed|tags|generate)|127\.0\.0\.1|11434/i, 'no network / ollama endpoint');
  assert.ok(!/ollama\.(generate|embeddings|chat|pull|show)|new Ollama|OllamaGatewayService/i.test(src), 'no Ollama client/execution');
  // download/pull are named in DECLARATIVE governance labels (e.g. model_download_not_approved); forbid the ACTIONS
  for (const w of ['pullModel', 'downloadModel', 'fetchModel', 'generateText', 'callOllama', 'createEmbedding', 'requestEmbedding']) {
    assert.ok(!src.includes(w), `no generation/download action: ${w}`);
  }
});

test('B. SELECT-only — no INSERT/UPDATE/DELETE, no write into mk_embeddings, no transaction', () => {
  for (const w of ['INSERT ', 'UPDATE ', 'DELETE FROM', 'REPLACE ', 'CREATE ', 'ALTER ', 'DROP ']) {
    assert.ok(!src.toUpperCase().includes(w), `no mutating SQL: ${w}`);
  }
  for (const w of ['.run(', '.exec(', 'withTransaction', 'BEGIN', 'COMMIT']) assert.ok(!src.includes(w), `no write execution: ${w}`);
  const prepared = [...src.matchAll(/prepare\(\s*`([\s\S]*?)`\s*\)/g)].map((m) => m[1].trim());
  assert.ok(prepared.length > 0, 'the service does query');
  for (const q of prepared) assert.match(q.toUpperCase(), /^SELECT\b/, `only SELECT: ${q.slice(0, 40)}`);
  // mk_embeddings is only ever read (COUNT / SELECT), never written
  assert.ok(!/INTO\s+mk_embeddings|mk_embeddings\s+SET/i.test(src), 'mk_embeddings is read-only');
});

test('C. preview-only, writes never performed, approval always required', () => {
  assert.ok(src.includes('previewOnly: true'), 'previews are marked preview-only');
  assert.ok(src.includes('writesPerformed: false') && !/writesPerformed:\s*true/.test(src), 'writes are never performed');
  assert.ok(src.includes('approvalRequired: true'), 'generation requires approval');
  // production generation is never auto-approved (the disposable-pilot approval does NOT imply production)
  assert.ok(src.includes('approvedForProduction: false') && !/approvedForProduction:\s*true/.test(src), 'production is never auto-approved');
  assert.ok(src.includes('productionGenerationApproved: false'), 'production generation stays gated');
});

test('D. no arbitrary vector or model INPUT is accepted (fixed model contract; synthetic vectors are internal)', () => {
  assert.ok(!/input\.(vector|embedding|model|modelId|dim|path)/.test(src), 'no renderer-supplied vector/model/path');
  assert.ok(src.includes('CANDIDATE_MODEL'), 'a single declared model contract is used');
});

test('E. governed device-profile text never reads the legacy accessory table nor evidence-request values', () => {
  assert.ok(!src.includes('mobile_device_accessory_requirements'), 'no legacy accessory table access');
  assert.ok(!src.includes('mk_evidence_requests'), 'evidence-request values are never embedded as knowledge');
  assert.ok(src.includes('getAssistantDeviceFacts'), 'device-profile text comes from the governed facts path');
});

test('F. circular / candidate / historical are excluded from governed answerability', () => {
  assert.ok(src.includes('circularEvidence'), 'circular evidence is modelled and excluded');
  assert.ok(src.includes('candidateOnly') && src.includes('historical'), 'candidate/historical are modelled');
  // a semantic hit is answer-eligible ONLY when governed_current and not candidate/historical
  assert.ok(src.includes("!e.candidateOnly && !e.historical && String(e.governanceState) === 'governed_current'"), 'answerEligible requires a governed current fact');
});

test('G. a semantic result is never a direct answer — MKI-16L verification stays mandatory', () => {
  assert.ok(src.includes('governanceBoundary') && src.includes('requires_governed_fact_verification'), 'governance boundary enforced');
  assert.ok(src.includes('mki16l') || src.includes('governed_fact_verification'), 'answers must pass governed-fact verification');
});

test('H. deterministic identity — no time / no randomness', () => {
  assert.doesNotMatch(src, /Date\.now|Math\.random|new Date\(|crypto\.randomUUID|randomBytes/, 'no time/random');
  assert.ok(src.includes("crypto.createHash('sha256')") || src.includes('sha256('), 'ids derive from content sha256');
});

test('I. bounds are enforced (chunk size / overlap / max chunks)', () => {
  assert.match(src, /CHUNK_MAX_CHARS = \d+/, 'chunk size bound'); assert.match(src, /CHUNK_OVERLAP_CHARS = \d+/, 'overlap bound');
  assert.match(src, /MAX_CHUNKS_PER_ENTITY = \d+/, 'max chunks bound');
});

test('J. eight channels are VIEW-only, bridged from ONE handler; no migration 127', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeSemanticReadinessService'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['getSemanticSearchReadiness', 'getEmbeddingModelReadiness', 'listEmbeddableKnowledgeEntities', 'previewEmbeddableText', 'previewKnowledgeChunks', 'previewEmbeddingGeneration', 'simulateSemanticKnowledgeSearch', 'getEmbeddingIntegrityPreview']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'") && !line.includes('compatibility.manage'), `${ch} view-only`);
  }
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('L. NO renderer generation/pull/batch channel — real generation lives only in the test harness', () => {
  const handler = read(HANDLER);
  // every semantic channel handled by the readiness service is a read-only preview/simulation verb
  const semanticChannels = [...handler.matchAll(/mobileKnowledge:([a-zA-Z]+)'/g)].map((m) => m[1])
    .filter((c) => /Semantic|Embed|Embeddable|KnowledgeChunks/.test(c));
  for (const c of semanticChannels) {
    assert.ok(!/^(generate|pull|download|rebuild|start|write|delete|createEmbedding|approveProduction)/i.test(c), `no execution channel: ${c}`);
  }
  // the network-touching pilot harness is a *.test.ts and is never imported by an IPC handler
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts')) continue;
    const s = read(`app/electron/ipc/handlers/${h}`);
    assert.ok(!s.includes('mki16m-pilot') && !/127\.0\.0\.1|11434|\/api\/embeddings/.test(s), `no runtime/pilot wiring in handler ${h}`);
  }
});

test('M. real generation is confined to a *.test.ts harness (never shipped in a service or handler)', () => {
  // the ONLY files allowed to reach the ollama endpoint are test harnesses under __tests__
  assert.ok(!/127\.0\.0\.1|11434|\/api\/embeddings|\/api\/tags/.test(src), 'the readiness service never touches the runtime endpoint');
});

test('K. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
