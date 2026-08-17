import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16O UI guard: the corpus-governance panel is READ-ONLY preview with no admission/generation action. Source-text
// only. Proves it renders the summary + candidate tabs + sources + readiness + risk sections + the PREVIEW-ONLY
// banner, calls only the read-only governance bridges (inside mutationFn, never useEffect), exposes NO Admit /
// Generate / Rebuild / Delete / Approve Source / Promote Tier / Start Batch / Add Document / Publish control, RTL.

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
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/CorpusGovernancePanel.tsx';
const src = read(PANEL);
const code = stripComments(src);
const ALLOWED = new Set([
  'mobileKnowledgeGetSemanticCorpusSummary', 'mobileKnowledgeListSemanticCorpusCandidates', 'mobileKnowledgePreviewSemanticCorpusExpansion',
  'mobileKnowledgeGetSemanticCorpusCapacity', 'mobileKnowledgeGetSemanticChunkingReadiness', 'mobileKnowledgeGetSemanticIndexReadiness', 'mobileKnowledgeGetSemanticCorpusRiskMatrix',
]);

test('A. panel exists and is mounted in Device 360', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists');
  const d360 = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');
  assert.ok(d360.includes('CorpusGovernancePanel') && d360.includes('data-section="device360-corpus-governance"'), 'mounted');
});

test('B. the PREVIEW-ONLY banner with all three clauses is present', () => {
  for (const c of ['CORPUS EXPANSION PREVIEW ONLY', 'NO EMBEDDINGS WILL BE GENERATED', 'NO SOURCE OR ENTITY IS AUTO-APPROVED']) assert.ok(src.includes(c), `banner clause: ${c}`);
});

test('C. required governance sections render', () => {
  for (const s of ['corpus-governance-summary', 'corpus-governance-tabs', 'corpus-governance-candidates', 'corpus-governance-sources', 'corpus-governance-readiness', 'corpus-governance-risks']) {
    assert.ok(src.includes(`data-section="${s}"`), `section: ${s}`);
  }
});

test('D. NO admission / generation / business action control anywhere', () => {
  for (const bad of ['Admit', 'Generate', 'Rebuild', 'Delete', 'Approve Source', 'Promote Tier', 'Start Batch', 'Add Document', 'Publish', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
  for (const bad of ['قبول', 'توليد', 'إعادة بناء', 'حذف', 'اعتماد المصدر', 'ترقية', 'بدء الدفعة', 'نشر']) assert.ok(!code.includes(`>${bad}<`), `no action button: ${bad}`);
});

test('E. only read-only governance bridges are used, inside a mutationFn (never useEffect)', () => {
  const calls = [...code.matchAll(/daman\(\)\.([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge: ${c}`);
  for (const idx of [...code.matchAll(/daman\(\)\./g)].map((m) => m.index ?? 0)) {
    const before = code.lastIndexOf('mutationFn', idx); const eff = code.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'bridge call inside a mutationFn');
  }
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|WebSocket/i, 'no network');
});

test('F. RTL + empty/loading/error states', () => {
  assert.ok(src.includes('لم تُفحص الحوكمة'), 'empty state');
  assert.ok(src.includes('isPending'), 'loading state');
  assert.ok(src.includes('error ?') || src.includes('{error'), 'error state');
});
