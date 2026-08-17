import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 130 guard: read-only ADVISORY pricing suggestions are UI-only, computed from already-loaded product
// profit candidates, product_profit_check only, click-gated, copy-only. No price/product update, no bridge
// call, no mutation, no execution, no audio/STT/TTS, no network/LLM, no useEffect. Source-content checks.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-pricing-suggestions-readonly guard');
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

test('pricing suggestion type + pure mapper exist in contracts', () => {
  assert.match(contracts, /export interface CopilotPricingSuggestion\b/, 'pricing suggestion type missing');
  assert.match(contracts, /export function buildPricingSuggestionForCandidate\(/, 'pricing suggestion mapper missing');
});

test('pricing labels present in the card', () => {
  for (const s of ['اقتراحات التسعير', 'السعر الحالي', 'التكلفة', 'الهامش الحالي', 'أقل سعر آمن', 'السعر المقترح', 'السعر المستهدف', 'الهامش المتوقع', 'سبب الاقتراح', 'مخاطر التسعير', 'نسخ الاقتراح']) {
    assert.ok(card.includes(s), `pricing label missing: ${s}`);
  }
});

test('read-only / no-execution pricing labels present in the card', () => {
  for (const s of ['قراءة فقط', 'لا يوجد تعديل على السعر', 'لا يوجد حفظ أو تنفيذ']) {
    assert.ok(card.includes(s), `read-only/no-exec label missing: ${s}`);
  }
});

test('no save/apply/update-price wording in the card', () => {
  for (const s of ['حفظ', 'تطبيق', 'تعديل السعر']) {
    assert.equal(card.includes(`>${s}<`), false, `execution wording present as label: ${s}`);
  }
});

test('pricing suggestion is built in the profit loader ONLY; inventory path isolated', () => {
  const invStart = hookCode.indexOf('const loadInventorySnapshot');
  const profStart = hookCode.indexOf('const loadProfitSnapshot');
  const routeStart = hookCode.indexOf('const loadSnapshot');
  assert.ok(invStart > -1 && profStart > invStart && routeStart > profStart, 'loaders must be split and ordered');
  const invBody = hookCode.slice(invStart, profStart);
  const profBody = hookCode.slice(profStart, routeStart);

  assert.ok(profBody.includes('buildPricingSuggestionForCandidate'), 'profit loader must build pricing suggestion');
  assert.equal(invBody.includes('buildPricingSuggestionForCandidate'), false, 'inventory loader must NOT build pricing suggestion');

  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.ok(profBody.includes(`window.daman.${m}`), `profit loader must call ${m}`);
  }
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.equal(profBody.includes(m), false, `profit loader must NOT call inventory read ${m}`);
  }
  for (const m of ['listProducts', 'getReportsOverview', 'getDashboardSummary']) {
    assert.ok(invBody.includes(`window.daman.${m}`), `inventory loader must call ${m}`);
  }
  for (const m of ['getFeasibilityProductProfitability', 'getFinanceOverview']) {
    assert.equal(invBody.includes(m), false, `inventory loader must NOT call profit read ${m}`);
  }
});

test('contracts stay pure — pricing suggestion built locally, no bridge call', () => {
  assert.equal(stripTsComments(contracts).includes('window.daman'), false, 'contracts must remain pure');
});

test('inventory + profit intelligence labels still present (not regressed)', () => {
  for (const s of ['ذكاء المخزون', 'أخطر المنتجات', 'نفد المخزون', 'ذكاء ربح المنتجات', 'أعلى المنتجات ربحًا', 'منتجات تحتاج مراجعة سعر']) {
    assert.ok(card.includes(s), `intelligence label missing: ${s}`);
  }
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

test('no mutation / product-update / execution / inventory-mutation strings in the new UI', () => {
  assert.doesNotMatch(allCode, /\b(insert|update|delete|upsert)\b/i, 'no SQL mutation words');
  assert.doesNotMatch(allCode, /updateProduct|product:update|updatePrice|price:update|setProductPrice|changePrice/, 'no product/price update calls');
  assert.doesNotMatch(allCode, /createSale|checkout|sales:create|queueMessage|sendMessage|whatsapp:(queue|send)|addCustomerPayment|adjustLoyalty|cashboxService|createFollowupTask|followup:create|createPurchaseOrder|purchase:create/, 'no business execution calls');
  assert.doesNotMatch(allCode, /adjustStock|updateStock|inventory:update|stock:adjust/, 'no inventory mutation calls');
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|addProductMedia|pickProductMedia/, 'no import/image-attach execution');
});

test('local fallback retained in the card', () => {
  assert.ok(card.includes('CopilotReadOnlyActionResultCard'), 'local fallback card missing');
  assert.ok(card.includes('pilot.resultPreview'), 'local fallback preview missing');
  assert.ok(card.includes('تعذر قراءة البيانات الآن'), 'error/empty label missing');
});
