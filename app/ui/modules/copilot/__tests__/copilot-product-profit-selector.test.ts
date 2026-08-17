import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 124 guard: the product-profit SELECTOR is UI-only, read-only, click-gated, and works from
// ALREADY-loaded profit rows (no second bridge call on selection). It is product_profit_check ONLY — the
// inventory path stays isolated. No mutation, no execution, no audio/STT/TTS, no network/LLM, no useEffect.
// Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-product-profit-selector guard');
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
const contractsCode = stripTsComments(contracts);
const hookCode = stripTsComments(hook);
const cardCode = stripTsComments(card);
const allCode = `${contractsCode}\n${hookCode}\n${cardCode}`;

test('candidate type + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotProductProfitCandidate\b/, 'candidate type missing');
  assert.match(contracts, /export function buildProductProfitCandidates\(/, 'candidate mapper missing');
});

test('selector labels present in the card', () => {
  for (const s of ['اختر المنتج', 'أفضل النتائج', 'عرض الربح', 'سعر البيع', 'التكلفة', 'هامش الربح', 'درجة الثقة']) {
    assert.ok(card.includes(s), `selector label missing: ${s}`);
  }
});

test('selector is product_profit_check ONLY — candidates are built only in the profit loader', () => {
  const invStart = hookCode.indexOf('const loadInventorySnapshot');
  const profStart = hookCode.indexOf('const loadProfitSnapshot');
  const routeStart = hookCode.indexOf('const loadSnapshot');
  assert.ok(invStart > -1 && profStart > invStart && routeStart > profStart, 'loaders must be split and ordered');
  const invBody = hookCode.slice(invStart, profStart);
  const profBody = hookCode.slice(profStart, routeStart);

  assert.ok(profBody.includes('buildProductProfitCandidates'), 'profit loader must build candidates');
  assert.equal(invBody.includes('buildProductProfitCandidates'), false, 'inventory loader must NOT build candidates');

  // profit loader uses only the two allowed profit reads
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

test('selection reuses already-loaded rows — no extra bridge call in selectProduct', () => {
  const selStart = hookCode.indexOf('const selectProduct');
  assert.ok(selStart > -1, 'selectProduct missing');
  const selBody = hookCode.slice(selStart, hookCode.indexOf('const reset', selStart));
  assert.equal(selBody.includes('window.daman'), false, 'selectProduct must not call the bridge again');
  assert.ok(selBody.includes('buildProductProfitSnapshot'), 'selectProduct must rebuild from loaded rows');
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

test('no auto-load: no useEffect / timers in the new UI', () => {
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

test('local fallback + read-only labels retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
  for (const s of ['قراءة فقط', 'لا يوجد تعديل على البيانات']) {
    assert.ok(card.includes(s), `read-only label missing: ${s}`);
  }
});
