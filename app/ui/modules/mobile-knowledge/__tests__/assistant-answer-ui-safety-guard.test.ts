import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16L UI guard: the assistant answer panel is READ-ONLY and answers from governed facts only. Source-text only.
// Proves it renders answer/evidence/warning cards + confidence/governance badges + quick prompts + the read-only
// banner, calls ONLY the read-only dispatcher bridge (inside a mutationFn, never a useEffect), exposes NO business
// action (Apply/Publish/Fix/Resolve/Import/Attach/Create Claim/Update Product/Add to Sale), and is RTL/Arabic.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/AssistantAnswerPanel.tsx';
const DEVICE360 = 'app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx';
const src = read(PANEL);
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const code = stripComments(src);   // the top banner-comment names the forbidden actions; check the CODE, not comments

test('48. the assistant panel renders and is mounted in Device 360', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'panel exists');
  const d360 = read(DEVICE360);
  assert.ok(d360.includes('AssistantAnswerPanel') && d360.includes('data-section="device360-assistant-answers"'), 'mounted in Device 360');
});

test('49. quick prompts cover the governed question set', () => {
  for (const label of ['سعة البطارية', 'نوع الموصل', 'قدرة الشحن', 'مصدر المعلومة', 'البيانات الناقصة', 'التعارضات', 'تاريخ الحقيقة', 'توافق الشاحن']) {
    assert.ok(src.includes(label), `quick prompt: ${label}`);
  }
});

test('50-53. answer / evidence / warning cards and badges exist', () => {
  for (const s of ['assistant-answer-card', 'assistant-answer-evidence', 'assistant-answer-warnings', 'assistant-answer-facts']) {
    assert.ok(src.includes(`data-section="${s}"`), `section: ${s}`);
  }
  assert.ok(src.includes('الثقة:') && src.includes('الحوكمة:'), 'confidence + governance badges');
  assert.ok(src.includes('المصدر والدليل') && src.includes('الدليل:'), 'source + evidence rendered');
});

test('54. the READ-ONLY banner is present', () => {
  assert.ok(src.includes('READ-ONLY KNOWLEDGE ASSISTANT') && src.includes('ANSWERS FROM GOVERNED FACTS ONLY'), 'read-only banner');
});

test('55-58. NO business action affordance anywhere', () => {
  for (const bad of ['Apply', 'Publish', 'إضافة للفاتورة', 'Add to Sale', 'createSale', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'queueWhatsApp', 'sendWhatsApp']) {
    assert.ok(!code.includes(bad), `must not reference: ${bad}`);
  }
  // no mutating verbs in Arabic button text either
  for (const bad of ['اعتماد', 'نشر', 'استيراد', 'تنفيذ', 'إصلاح', 'حلّ التعارض', 'إرفاق']) {
    assert.ok(!code.includes(`>${bad}<`), `no action button labelled: ${bad}`);
  }
});

test('59. RTL + Arabic; the only bridge is the read-only dispatcher, inside a mutationFn (never useEffect)', () => {
  assert.ok(src.includes('dir="rtl"'), 'RTL preserved');
  const calls = [...src.matchAll(/daman\(\)\.([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(calls)], ['mobileKnowledgeAnswerDeviceKnowledgeQuestion'], 'only the read-only dispatcher bridge is used');
  for (const idx of [...src.matchAll(/daman\(\)\./g)].map((m) => m.index ?? 0)) {
    const before = src.lastIndexOf('mutationFn', idx); const eff = src.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'bridge call sits inside a mutationFn, not a useEffect');
  }
  assert.doesNotMatch(src, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|WebSocket/i, 'no network');
});

test('60. empty / error / loading states are handled', () => {
  assert.ok(src.includes('لا إجابة بعد'), 'empty state');
  assert.ok(src.includes('ask.isPending'), 'loading state');
  assert.ok(src.includes('error ?') || src.includes('{error'), 'error state');
});
