import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16N UI guard: the governed semantic-search panel is READ-ONLY and carries no business/generation action. Source-
// text only. Proves it renders the search input + quick queries + retrieval + governed-answer sections + the
// "not a fact source" banner, calls only the two read-only bridges (inside mutationFn, never useEffect), exposes NO
// Generate / Rebuild / Download / Delete / Approve / Publish / Apply / Add-Product control, and is RTL/Arabic.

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
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/SemanticSearchPanel.tsx';
const src = read(PANEL);
const code = stripComments(src);
const ALLOWED = new Set(['mobileKnowledgeAnswerKnowledgeQuestionWithRetrieval', 'mobileKnowledgeGetSemanticSearchHealth']);

test('A. panel exists and is mounted in Device 360', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists');
  const d360 = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');
  assert.ok(d360.includes('SemanticSearchPanel') && d360.includes('data-section="device360-semantic-search"'), 'mounted');
});

test('B. the "not a fact source" banner is present', () => {
  assert.ok(src.includes('SEMANTIC RETRIEVAL IS NOT A FACT SOURCE') && src.includes('FINAL ANSWERS REQUIRE GOVERNED PROVENANCE'), 'banner');
});

test('C. search input, quick queries, retrieval + governed answer sections render', () => {
  for (const s of ['semantic-search-root', 'semantic-search-quick', 'semantic-search-retrieval', 'semantic-search-answer', 'semantic-search-answer-text']) {
    assert.ok(src.includes(`data-section="${s}"`), `section: ${s}`);
  }
  for (const q of ['سعة البطارية', 'نوع الموصل', 'قدرة الشحن', 'المواصفات المؤكدة', 'مصدر البطارية']) assert.ok(src.includes(q), `quick query: ${q}`);
});

test('D. NO generation / business action control anywhere', () => {
  for (const bad of ['Generate', 'Rebuild', 'Download', 'Pull', 'Delete', 'Approve', 'Publish', 'Apply', 'Add Product', 'createSale', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
  for (const bad of ['توليد', 'إعادة بناء', 'تنزيل', 'حذف', 'اعتماد', 'نشر', 'تطبيق', 'إضافة منتج']) assert.ok(!code.includes(`>${bad}<`), `no action button: ${bad}`);
});

test('E. only the two read-only bridges are used, inside a mutationFn (never useEffect)', () => {
  const calls = [...code.matchAll(/daman\(\)\.([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge: ${c}`);
  for (const idx of [...code.matchAll(/daman\(\)\./g)].map((m) => m.index ?? 0)) {
    const before = code.lastIndexOf('mutationFn', idx); const eff = code.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'bridge call inside a mutationFn');
  }
  assert.doesNotMatch(code, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|WebSocket/i, 'no network');
});

test('F. RTL + Arabic; empty/loading/error states handled', () => {
  assert.ok(src.includes('dir="rtl"'), 'RTL');
  assert.ok(src.includes('لا نتائج بعد'), 'empty state');
  assert.ok(src.includes('isPending'), 'loading state');
  assert.ok(src.includes('error ?') || src.includes('{error'), 'error state');
});
