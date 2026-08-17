import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16M_PREVIEW UI guard: the semantic-readiness panel is PREVIEW-ONLY and has NO execution control. Source-text
// only. Proves it renders the readiness/model/corpus/generation/simulation sections + the PREVIEW ONLY banner,
// exposes NO Download / Pull Model / Generate / Rebuild / Delete / Start Batch / Approve Model / Execute affordance,
// calls only read-only preview bridges (inside mutationFn, never useEffect), and is mounted in Device 360.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/SemanticReadinessPanel.tsx';
const src = read(PANEL);
const code = stripComments(src);
const ALLOWED_BRIDGES = new Set([
  'mobileKnowledgeGetSemanticSearchReadiness', 'mobileKnowledgeGetEmbeddingModelReadiness', 'mobileKnowledgeListEmbeddableKnowledgeEntities',
  'mobileKnowledgePreviewEmbeddableText', 'mobileKnowledgePreviewKnowledgeChunks', 'mobileKnowledgePreviewEmbeddingGeneration',
  'mobileKnowledgeSimulateSemanticKnowledgeSearch', 'mobileKnowledgeGetEmbeddingIntegrityPreview',
]);

test('A. panel exists and is mounted in Device 360', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists');
  const d360 = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');
  assert.ok(d360.includes('SemanticReadinessPanel') && d360.includes('data-section="device360-semantic-readiness"'), 'mounted');
});

test('B. the PREVIEW ONLY banner is present with all four clauses', () => {
  for (const clause of ['PREVIEW ONLY', 'NO EMBEDDINGS GENERATED', 'NO MODEL DOWNLOAD', 'NO DATABASE WRITE']) {
    assert.ok(src.includes(clause), `banner clause: ${clause}`);
  }
});

test('C. required readiness sections render', () => {
  for (const s of ['semantic-readiness-model', 'semantic-readiness-corpus', 'semantic-readiness-entities', 'semantic-readiness-generation', 'semantic-readiness-simulation']) {
    assert.ok(src.includes(`data-section="${s}"`), `section: ${s}`);
  }
});

test('D. NO execution / generation / download control anywhere', () => {
  for (const bad of ['Download', 'Pull Model', 'Generate', 'Rebuild', 'Start Batch', 'Approve Model', 'Execute', 'ollama', 'pull(']) {
    assert.ok(!code.includes(bad), `must not reference control: ${bad}`);
  }
  for (const bad of ['تنزيل', 'توليد', 'إعادة بناء', 'حذف', 'بدء الدفعة', 'اعتماد النموذج', 'تنفيذ البحث']) {
    assert.ok(!code.includes(`>${bad}<`), `no action button labelled: ${bad}`);
  }
});

test('E. only read-only preview bridges are used, inside mutationFn (never useEffect)', () => {
  const calls = [...code.matchAll(/daman\(\)\.([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  for (const c of calls) assert.ok(ALLOWED_BRIDGES.has(c), `unexpected bridge: ${c}`);
  for (const idx of [...code.matchAll(/daman\(\)\./g)].map((m) => m.index ?? 0)) {
    const before = code.lastIndexOf('mutationFn', idx); const eff = code.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'bridge call inside a mutationFn');
  }
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|WebSocket/i, 'no network');
});

test('F. the governance boundary + final stop are surfaced to the user', () => {
  assert.ok(src.includes('MKI-16L') || src.includes('التحقق المحكوم'), 'governance boundary shown');
  assert.ok(src.includes('READY_FOR_MKI16M_R2_DEV_DB_EMBEDDING_GENERATION_APPROVAL'), 'final stop shown');
});
