import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 126 guard: read-only product-profit INTELLIGENCE is UI-only, computed from already-loaded profit
// rows, product_profit_check only, click-gated. No second bridge call, no mutation, no execution, no
// audio/STT/TTS, no network/LLM, no useEffect. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-product-profit-intelligence guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const CONTRACTS = `${BASE}/copilotReadOnlyDataContracts.ts`;
const HOOK = `${BASE}/useCopilotReadOnlyDataSnapshot.ts`;
const CARD = `${BASE}/CopilotReadOnlyActionPreviewCard.tsx`;

const contracts = read(CONTRACTS);
const hook = read(HOOK);
const card = read(CARD);
const hookCode = stripTsComments(hook);
const allCode = [CONTRACTS, HOOK, CARD].map((f) => stripTsComments(read(f))).join('\n');

test('intelligence type + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotProductProfitIntelligence\b/, 'intelligence type missing');
  assert.match(contracts, /export function buildProductProfitIntelligence\(/, 'intelligence mapper missing');
  // the four analysis lists must be declared
  for (const k of ['topProfitable', 'weakMargin', 'priceReviewCandidates', 'lowConfidence']) {
    assert.ok(contracts.includes(k), `intelligence list missing: ${k}`);
  }
});

test('intelligence labels present in the card', () => {
  for (const s of ['ذكاء ربح المنتجات', 'أعلى المنتجات ربحًا', 'منتجات هامشها ضعيف', 'منتجات تحتاج مراجعة سعر', 'تكلفة غير مؤكدة', 'درجة الثقة']) {
    assert.ok(card.includes(s), `intelligence label missing: ${s}`);
  }
});

test('selector labels retained in the card', () => {
  for (const s of ['اختر المنتج', 'أفضل النتائج', 'عرض الربح']) {
    assert.ok(card.includes(s), `selector label missing: ${s}`);
  }
});

test('read-only labels retained in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد تعديل على البيانات']) {
    assert.ok(card.includes(s), `read-only label missing: ${s}`);
  }
});

test('intelligence is built from candidates in the profit loader ONLY (no inventory reads)', () => {
  const invStart = hookCode.indexOf('const loadInventorySnapshot');
  const profStart = hookCode.indexOf('const loadProfitSnapshot');
  const routeStart = hookCode.indexOf('const loadSnapshot');
  assert.ok(invStart > -1 && profStart > invStart && routeStart > profStart, 'loaders must be split and ordered');
  const invBody = hookCode.slice(invStart, profStart);
  const profBody = hookCode.slice(profStart, routeStart);

  assert.ok(profBody.includes('buildProductProfitIntelligence'), 'profit loader must build intelligence');
  assert.equal(invBody.includes('buildProductProfitIntelligence'), false, 'inventory loader must NOT build intelligence');

  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.ok(profBody.includes(`window.daman.${m}`), `profit loader must call ${m}`);
  }
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.equal(profBody.includes(m), false, `profit loader must NOT call inventory read ${m}`);
  }
  // inventory loader stays isolated
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invBody.includes(`window.daman.${m}`), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.equal(invBody.includes(m), false, `inventory loader must NOT call profit read ${m}`);
  }
});

test('no second bridge call to compute intelligence (built from loaded candidates)', () => {
  // buildProductProfitIntelligence is a pure contract function; it must not touch the bridge in any file.
  const contractsCode = stripTsComments(contracts);
  assert.equal(contractsCode.includes('window.daman'), false, 'contracts must remain pure');
});

test('forbidden UNREGISTERED bridge methods are absent', () => {
  for (const m of ['getInventoryIntelligence', 'getProductHealthScores', 'getInsights', 'getFeasibilityInventoryIntelligence']) {
    assert.equal(allCode.includes(m), false, `forbidden unregistered method present: ${m}`);
  }
});

test('no network / LLM / audio / STT / TTS anywhere in the new UI', () => {
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM');
  for (const api of ['getUserMedia', 'navigator.mediaDevices', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(', 'transcribeLocalAudio']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('no auto-load: no useEffect / timers', () => {
  assert.doesNotMatch(allCode, /useEffect/, 'no useEffect (fetch must be click-gated)');
  assert.doesNotMatch(allCode, /setInterval|setTimeout|requestAnimationFrame/, 'no timers');
});

test('no backend/electron/shared imports; no IPC/preload usage', () => {
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared imports');
  assert.doesNotMatch(allCode, /ipcRenderer|contextBridge|exposeInMainWorld/, 'no direct IPC/preload usage');
});

test('no mutation / execution strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create|queueMessage|sendMessage|whatsapp:(queue|send)|addCustomerPayment|adjustLoyalty|cashboxService|createFollowupTask|followup:create/, 'no business execution calls');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});
